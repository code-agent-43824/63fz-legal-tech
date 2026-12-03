import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

// Like the other tests, this runs from the repository root (pnpm test).
const projectRoot = process.cwd();
const deployPath = path.join(projectRoot, "scripts", "deploy-production.sh");
const storagePath = path.join(projectRoot, "scripts", "manage-deploy-storage.sh");
const assemblePath = path.join(projectRoot, "scripts", "assemble-release.sh");

test("production deployment keeps its safety gates", () => {
  const workflow = readFileSync(path.join(projectRoot, ".github", "workflows", "ci.yml"), "utf8");
  const deploy = readFileSync(deployPath, "utf8");
  const assemble = readFileSync(assemblePath, "utf8");

  for (const script of [deployPath, storagePath, assemblePath]) {
    execFileSync("bash", ["-n", script]);
  }

  // Deploys only a push to master that passed every check, through the protected environment.
  assert.match(workflow, /needs: checks/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /\[skip deploy\]/);
  assert.match(
    workflow,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/master'/,
  );
  // The weekly and manual check runs must never deploy or cancel a pending push run.
  assert.match(workflow, /^ {2}schedule:\n(?: {4}#.*\n)* {4}- cron: '[^']+'$/m);
  assert.match(workflow, /^ {2}workflow_dispatch:$/m);
  assert.match(
    workflow,
    /group: 63fz-\$\{\{ \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\) && github\.event_name \|\| github\.ref \}\}/,
  );
  assert.match(workflow, /PRODUCTION_KNOWN_HOSTS/);
  assert.match(workflow, /BatchMode=yes/);
  // No Node or pnpm pin: CI follows the newest releases.
  assert.doesNotMatch(workflow, /^ {10}version: (?!latest$)/m);
  assert.match(workflow, /check-latest: true/);
  assert.doesNotMatch(readFileSync(path.join(projectRoot, "package.json"), "utf8"), /packageManager/);

  assert.match(assemble, /refusing to package environment files/);
  assert.match(assemble, /check-database-operations\.ts/);

  assert.match(deploy, /flock -n/);
  // The Node that will run the release is logged before anything on the server changes.
  assert.match(deploy, /log "node \$\{node_version\}[\s\S]*manage-deploy-storage\.sh" preflight/);
  // Migrations stay manual: a release whose migrations are not applied never reaches the switch.
  assert.match(deploy, /check-database-operations\.ts[\s\S]*starting a canary[\s\S]*mv -Tf/);
  assert.match(deploy, /DEMO DATA/);
  assert.match(deploy, /admin\/export\/markdown/);
  assert.match(deploy, /rolling back/);
  assert.match(deploy, /manage-deploy-storage\.sh" \\\n\s+prune/);
  assert.match(deploy, /9>&- &/);
});

function makeServiceRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "63fz-deploy-storage-"));
  mkdirSync(path.join(root, "releases"));
  mkdirSync(path.join(root, "incoming"));
  return root;
}

function makeRelease(root: string, name: string, marker = name) {
  const release = path.join(root, "releases", name);
  mkdirSync(release);
  writeFileSync(path.join(release, ".release-revision"), `${marker}\n`);
  return release;
}

test("deploy storage preflight cleans stale transients and enforces headroom", () => {
  const root = makeServiceRoot();
  const outsideRoot = mkdtempSync(path.join(tmpdir(), "63fz-deploy-outside-"));
  try {
    const current = makeRelease(root, "4fb7e74");
    writeFileSync(path.join(current, "payload"), Buffer.alloc(4096));
    symlinkSync(current, path.join(root, "current"));

    const activeStaging = path.join(root, "releases", `.${"b".repeat(40)}.staging`);
    const staleStaging = path.join(root, "releases", `.${"c".repeat(40)}.staging`);
    mkdirSync(activeStaging);
    mkdirSync(staleStaging);
    const outsideStaging = path.join(outsideRoot, `.${"f".repeat(40)}.staging`);
    mkdirSync(outsideStaging);
    symlinkSync(outsideStaging, path.join(root, "releases", `.${"9".repeat(40)}.staging`));
    const oldArchive = path.join(root, "incoming", `release-${"d".repeat(40)}.tar.gz`);
    const freshArchive = path.join(root, "incoming", `release-${"e".repeat(40)}.tar.gz`);
    writeFileSync(oldArchive, "old");
    writeFileSync(freshArchive, "fresh");
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(oldArchive, oldTime, oldTime);

    const env = {
      ...process.env,
      DEPLOY_DISK_RESERVE_BYTES: "0",
      STALE_DEPLOY_ARTIFACT_AGE_SECONDS: "3600",
    };
    execFileSync(storagePath, ["preflight", root, activeStaging], {
      env: { ...env, RETENTION_DRY_RUN: "1" },
    });
    assert.equal(existsSync(staleStaging), true);
    assert.equal(existsSync(oldArchive), true);

    execFileSync(storagePath, ["preflight", root, activeStaging], { env });
    assert.equal(existsSync(activeStaging), true);
    assert.equal(existsSync(staleStaging), false);
    assert.equal(existsSync(outsideStaging), true);
    assert.equal(existsSync(oldArchive), false);
    assert.equal(existsSync(freshArchive), true);

    const failed = spawnSync(storagePath, ["preflight", root, activeStaging], {
      encoding: "utf8",
      env: { ...process.env, DEPLOY_DISK_RESERVE_BYTES: "999999999999999" },
    });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /insufficient disk for deployment/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test("deploy retention keeps the rollback release and manual releases", () => {
  const root = makeServiceRoot();
  const outsideRoot = mkdtempSync(path.join(tmpdir(), "63fz-retention-outside-"));
  try {
    const current = makeRelease(root, "a".repeat(40));
    const previous = makeRelease(root, "b".repeat(40));
    const old = makeRelease(root, "c".repeat(40));
    const wrongMarker = makeRelease(root, "d".repeat(40), "e".repeat(40));
    const manual = makeRelease(root, "4fb7e74");
    const preCicd = path.join(root, "releases", "pre-cicd-20261203T120000Z");
    mkdirSync(preCicd);
    const outsideRelease = path.join(outsideRoot, "f".repeat(40));
    mkdirSync(outsideRelease);
    writeFileSync(path.join(outsideRelease, ".release-revision"), `${"f".repeat(40)}\n`);
    symlinkSync(outsideRelease, path.join(root, "releases", "f".repeat(40)));
    symlinkSync(current, path.join(root, "current"));

    const dryRun = execFileSync(storagePath, ["prune", root, current, previous], {
      encoding: "utf8",
      env: { ...process.env, RETENTION_DRY_RUN: "1" },
    });
    assert.match(dryRun, /would remove/);
    assert.equal(existsSync(old), true);

    execFileSync(storagePath, ["prune", root, current, previous]);
    assert.equal(existsSync(current), true);
    assert.equal(existsSync(previous), true);
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(preCicd), false);
    assert.equal(existsSync(wrongMarker), true);
    assert.equal(existsSync(manual), true);
    assert.equal(existsSync(outsideRelease), true);

    const mismatch = spawnSync(storagePath, ["prune", root, previous, current], {
      encoding: "utf8",
    });
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stderr, /current symlink does not point to the retained release/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test("deploy scripts reject a revision that is not a full Git SHA", () => {
  for (const [script, args] of [
    [deployPath, ["abc123", "/tmp"]],
    [assemblePath, ["abc123", "/tmp"]],
  ] as const) {
    const result = spawnSync(script, args, { encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /40-character lowercase Git SHA/);
  }
});
