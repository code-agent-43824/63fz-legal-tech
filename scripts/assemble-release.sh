#!/usr/bin/env bash
# Packs a finished `pnpm run build` into the release archive that CI uploads to the server.
#
#   scripts/assemble-release.sh REVISION OUTPUT_DIR
#
# The archive holds the Next.js standalone server, its static assets, the deploy scripts that run
# on the server, and the migration check (scripts/check-database-operations.ts with
# prisma/migrations), which the server runs on its own Node before switching. No .env file may
# end up in it.
set -euo pipefail

revision="${1:-}"
output_dir="${2:-}"
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ ! "${revision}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "revision must be a 40-character lowercase Git SHA" >&2
  exit 2
fi
if [[ -z "${output_dir}" ]]; then
  echo "usage: $0 REVISION OUTPUT_DIR" >&2
  exit 2
fi

cd -- "${project_dir}"
if [[ ! -f .next/standalone/server.js || ! -d .next/static ]]; then
  echo "no standalone build found; run pnpm run build first" >&2
  exit 1
fi

mkdir -p -- "${output_dir}"
output_dir="$(cd -- "${output_dir}" && pwd)"
release_dir="$(mktemp -d "${output_dir}/release-XXXXXX")"
trap 'rm -rf -- "${release_dir}"' EXIT

cp -a .next/standalone/. "${release_dir}/"
cp -a .next/static "${release_dir}/.next/static"
if [[ -d public ]]; then
  cp -a public "${release_dir}/public"
fi
mkdir -p -- "${release_dir}/scripts" "${release_dir}/prisma"
cp -a scripts/deploy-production.sh scripts/manage-deploy-storage.sh \
  scripts/check-database-operations.ts "${release_dir}/scripts/"
cp -a prisma/migrations "${release_dir}/prisma/migrations"
printf '%s\n' "${revision}" > "${release_dir}/.release-revision"

leaked="$(find "${release_dir}" -name '.env*' -not -path '*/node_modules/*' -print)"
if [[ -n "${leaked}" ]]; then
  echo "refusing to package environment files:" >&2
  printf '%s\n' "${leaked}" >&2
  exit 1
fi

archive="${output_dir}/release-${revision}.tar.gz"
tar -czf "${archive}" -C "${release_dir}" .
echo "${archive}"
