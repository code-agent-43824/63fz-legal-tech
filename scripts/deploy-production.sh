#!/usr/bin/env bash
# Runs on the production host. The deploy-production job in .github/workflows/ci.yml uploads a
# release archive built by scripts/assemble-release.sh, unpacks it into
# releases/.<sha>.staging and calls this script from there:
#
#   scripts/deploy-production.sh REVISION STAGING_DIR
#
# Before anything changes it checks the Node that runs the service, the live service, the disk,
# and that every migration in the release is already applied (migrations stay manual, see
# docs/OPERATIONS.md). It then starts the release as a canary on a free loopback port, switches
# the `current` symlink atomically, restarts the service and verifies it; any failure after the
# switch restores the previous release. The systemd unit and Caddy are not managed here.
set -euo pipefail
umask 0077

revision="${1:-}"
staging_dir="${2:-$(pwd)}"
service_root="${SERVICE_ROOT:-/home/openclaw/services/63fz-legal-tech}"
service_name="${SERVICE_NAME:-63fz-legal-tech.service}"
# The shared runtime that the unit's ExecStart uses; the deploy refuses a mismatch below.
node_bin="${NODE_BIN:-/home/openclaw/runtime/node/bin/node}"
base_path="${APP_BASE_PATH:-/63fz}"
local_origin="${LOCAL_ORIGIN:-http://127.0.0.1:3011}"
public_origin="${PUBLIC_ORIGIN:-https://mescheryakov.pro}"
neighbor_urls="${NEIGHBOR_URLS:-https://mescheryakov.pro/ https://mescheryakov.pro/pdf-signing/}"
app_env_file="${APP_ENV_FILE:-${service_root}/.env.production}"
migrations_env_file="${MIGRATIONS_ENV_FILE:-${service_root}/.env.migrations}"
# Overridable only so tests can run the script without systemd.
read -r -a systemctl_cmd <<< "${SYSTEMCTL:-systemctl --user}"

if [[ ! "${revision}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "revision must be a 40-character lowercase Git SHA" >&2
  exit 2
fi

service_root="$(realpath -m -- "${service_root}")"
staging_dir="$(realpath -m -- "${staging_dir}")"
release_dir="${service_root}/releases/${revision}"
expected_staging="${service_root}/releases/.${revision}.staging"

if [[ "${staging_dir}" != "${expected_staging}" ]]; then
  echo "staging directory must be ${expected_staging}" >&2
  exit 2
fi

mkdir -p -- "${service_root}/releases"
exec 9>"${service_root}/deploy.lock"
flock -n 9 || { echo "another deployment is running" >&2; exit 1; }

previous_target=""
switched=0
canary_pid=""
canary_log=""

log() {
  printf '==> %s\n' "$*"
}

# Prints the KEY=VALUE lines of a systemd-style environment file with surrounding quotes removed.
# Values never reach the log.
read_env_file() {
  local line key value
  while IFS= read -r line || [[ -n "${line}" ]]; do
    line="${line%$'\r'}"
    [[ "${line}" =~ ^[[:space:]]*(#|$) ]] && continue
    line="${line#export }"
    [[ "${line}" == *=* ]] || continue
    key="${line%%=*}"
    value="${line#*=}"
    key="${key//[[:space:]]/}"
    [[ "${key}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    if [[ "${value}" =~ ^\"(.*)\"$ || "${value}" =~ ^\'(.*)\'$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
    printf '%s=%s\n' "${key}" "${value}"
  done < "$1"
}

wait_for_ready() {
  local url="$1"
  local attempt
  for attempt in $(seq 1 60); do
    if curl --fail --silent --max-time 5 --output /dev/null "${url}"; then
      return 0
    fi
    sleep 1
  done
  echo "${url} did not become ready" >&2
  return 1
}

# The checks from docs/OPERATIONS.md: the reader serves real data rather than DEMO DATA, the admin
# area and the export redirect to the login, and a static asset referenced by the page is served.
check_app() {
  local origin="$1"
  local base_url body path result asset
  base_url="${origin}${base_path}"
  body="$(curl --fail --silent --show-error --max-time 30 "${base_url}")"
  if grep -q 'DEMO DATA' <<< "${body}"; then
    echo "${base_url} serves DEMO DATA: its DATABASE_URL is missing or broken" >&2
    return 1
  fi
  for path in /admin /admin/export/markdown; do
    result="$(curl --silent --show-error --output /dev/null --max-time 15 \
      --write-out '%{http_code} %{redirect_url}' "${base_url}${path}")"
    if [[ ! "${result}" =~ ^30[27]\ .*"${base_path}"/admin/login$ ]]; then
      echo "${base_url}${path} does not redirect to the login: ${result}" >&2
      return 1
    fi
  done
  asset="$(grep -o -m 1 "${base_path}/_next/static/[^\"]*\.js" <<< "${body}" || true)"
  asset="${asset%%$'\n'*}"
  if [[ -z "${asset}" ]]; then
    echo "${base_url} references no static script" >&2
    return 1
  fi
  curl --fail --silent --show-error --max-time 15 --output /dev/null "${origin}${asset}"
  echo "checked ${base_url}"
}

service_property() {
  "${systemctl_cmd[@]}" show "${service_name}" -p "$1" --value
}

cleanup_canary() {
  if [[ -n "${canary_pid}" ]] && kill -0 "${canary_pid}" 2>/dev/null; then
    kill "${canary_pid}" 2>/dev/null || true
    wait "${canary_pid}" 2>/dev/null || true
  fi
  canary_pid=""
}

rollback() {
  local status=$?
  cleanup_canary
  if (( status == 0 || switched == 0 )); then
    exit "${status}"
  fi

  echo "deployment failed; rolling back to ${previous_target}" >&2
  rm -f -- "${service_root}/.current.rollback"
  ln -s -- "${previous_target}" "${service_root}/.current.rollback"
  mv -Tf -- "${service_root}/.current.rollback" "${service_root}/current"
  "${systemctl_cmd[@]}" restart "${service_name}"
  wait_for_ready "${local_origin}${base_path}" || true
  echo "rollback completed" >&2
  exit "${status}"
}
trap rollback EXIT

# No Node or pnpm pin: the log records the Node that will run the release, and the canary below
# runs the release on it before it goes live.
node_version="$("${node_bin}" --version)"
log "node ${node_version} (${node_bin})"
engine_range="$("${node_bin}" -p 'require(process.argv[1]).engines?.node ?? ""' \
  "${staging_dir}/package.json")"
if [[ "${engine_range}" =~ ^\>=([0-9]+)$ ]]; then
  required_major="${BASH_REMATCH[1]}"
  node_major="${node_version#v}"
  node_major="${node_major%%.*}"
  if (( node_major < required_major )); then
    echo "node ${node_version} is older than the required ${engine_range}" >&2
    exit 1
  fi
elif [[ -n "${engine_range}" ]]; then
  echo "unsupported engines.node range: ${engine_range}" >&2
  exit 1
fi

"${staging_dir}/scripts/manage-deploy-storage.sh" preflight "${service_root}" "${staging_dir}"

if [[ "$(cat "${staging_dir}/.release-revision" 2>/dev/null || true)" != "${revision}" ]]; then
  echo "release archive does not carry revision ${revision}" >&2
  exit 1
fi

log "checking the running service"
if [[ "$(service_property WorkingDirectory)" != "${service_root}/current" ]]; then
  echo "${service_name} does not run from ${service_root}/current" >&2
  exit 1
fi
main_pid="$(service_property MainPID)"
if [[ ! "${main_pid}" =~ ^[1-9][0-9]*$ ]]; then
  echo "${service_name} is not running" >&2
  exit 1
fi
if [[ "$(readlink -f -- "/proc/${main_pid}/exe")" != "$(readlink -f -- "${node_bin}")" ]]; then
  echo "${service_name} runs $(readlink -f -- "/proc/${main_pid}/exe"), not ${node_bin}" >&2
  exit 1
fi
check_app "${local_origin}"
live_neighbors=()
for url in ${neighbor_urls}; do
  if curl --fail --silent --max-time 15 --output /dev/null "${url}"; then
    live_neighbors+=("${url}")
  else
    echo "warning: neighbour ${url} is already down; it will not be checked" >&2
  fi
done

if [[ -e "${release_dir}" ]]; then
  if [[ "$(cat "${release_dir}/.release-revision" 2>/dev/null || true)" != "${revision}" ]]; then
    echo "existing release has an invalid revision marker" >&2
    exit 1
  fi
  rm -rf -- "${staging_dir}"
  candidate_dir="${release_dir}"
else
  candidate_dir="${staging_dir}"
fi

log "checking that the database has every migration of this release"
if [[ ! -r "${migrations_env_file}" ]]; then
  echo "cannot read ${migrations_env_file}" >&2
  exit 1
fi
migrations_url="$(read_env_file "${migrations_env_file}" | sed -n 's/^DATABASE_URL=//p' | tail -n 1)"
if [[ -z "${migrations_url}" ]]; then
  echo "${migrations_env_file} has no DATABASE_URL" >&2
  exit 1
fi
if ! (cd -- "${candidate_dir}" && DATABASE_URL="${migrations_url}" "${node_bin}" \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-database-operations.ts); then
  echo "database preflight failed; apply pending migrations by hand (docs/OPERATIONS.md)" >&2
  exit 1
fi

log "starting a canary"
if [[ ! -r "${app_env_file}" ]]; then
  echo "cannot read ${app_env_file}" >&2
  exit 1
fi
mapfile -t app_env < <(read_env_file "${app_env_file}")
canary_port="$("${node_bin}" -e 'const s = require("node:net").createServer();
s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); });')"
canary_log="${service_root}/canary-${revision:0:12}.log"
(cd -- "${candidate_dir}" && exec env "${app_env[@]}" NODE_ENV=production \
  PORT="${canary_port}" HOSTNAME=127.0.0.1 "${node_bin}" server.js) > "${canary_log}" 2>&1 9>&- &
canary_pid=$!
if ! wait_for_ready "http://127.0.0.1:${canary_port}${base_path}" \
  || ! check_app "http://127.0.0.1:${canary_port}"; then
  echo "canary failed; its log is ${canary_log} on the server" >&2
  exit 1
fi
cleanup_canary
rm -f -- "${canary_log}"

if [[ "${candidate_dir}" == "${staging_dir}" ]]; then
  mv -- "${staging_dir}" "${release_dir}"
fi

if [[ -L "${service_root}/current" ]]; then
  previous_target="$(readlink -f -- "${service_root}/current")"
elif [[ -d "${service_root}/current" ]]; then
  previous_target="${service_root}/releases/pre-cicd-$(date -u +%Y%m%dT%H%M%SZ)"
  mv -- "${service_root}/current" "${previous_target}"
  ln -s -- "${previous_target}" "${service_root}/current"
else
  echo "current release is missing" >&2
  exit 1
fi

log "switching ${previous_target} -> ${release_dir}"
rm -f -- "${service_root}/.current.${revision}"
ln -s -- "${release_dir}" "${service_root}/.current.${revision}"
mv -Tf -- "${service_root}/.current.${revision}" "${service_root}/current"
switched=1
"${systemctl_cmd[@]}" restart "${service_name}"

wait_for_ready "${local_origin}${base_path}"
check_app "${local_origin}"
check_app "${public_origin}"
for url in "${live_neighbors[@]}"; do
  curl --fail --silent --show-error --max-time 15 --output /dev/null "${url}"
  echo "checked ${url}"
done
[[ "$(readlink -f -- "${service_root}/current")" == "${release_dir}" ]]
[[ "$(service_property ActiveState)" == active ]]
[[ "$(service_property NRestarts)" == 0 ]]
main_pid="$(service_property MainPID)"
[[ "$(readlink -f -- "/proc/${main_pid}/exe")" == "$(readlink -f -- "${node_bin}")" ]]

switched=0
if [[ "${previous_target}" == "${release_dir}" ]]; then
  # A re-run for the release that was already current: the real rollback target is unknown
  # here, so nothing is pruned.
  echo "release was already current; nothing pruned"
else
  "${release_dir}/scripts/manage-deploy-storage.sh" \
    prune "${service_root}" "${release_dir}" "${previous_target}"
fi
echo "deployed ${revision}"
echo "release=${release_dir}"
echo "previous=${previous_target}"
