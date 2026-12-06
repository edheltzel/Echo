// scripts/menubar.sh with stubbed swift, codesign, and launchctl in a scratch
// HOME. Never builds the real app and never touches a real LaunchAgent.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/menubar.sh");
const CLI = join(import.meta.dir, "../../cli/ecko");
const REPO = join(import.meta.dir, "../..");
const VERSION = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version as string;

let root = "";

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

function setup(loaded = false) {
  root = mkdtempSync(join(tmpdir(), "ecko-menubar-"));
  const home = join(root, "home");
  const bin = join(root, "bin");
  const built = join(root, "built");
  const log = join(root, "calls.log");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(built, { recursive: true });
  writeFileSync(join(built, "EckoMenu"), "#!/bin/bash\n", { mode: 0o755 });
  writeFileSync(join(bin, "swift"), `#!/bin/bash
echo "swift $*" >> ${JSON.stringify(log)}
case "$*" in *--show-bin-path*) echo ${JSON.stringify(built)} ;; esac
`, { mode: 0o755 });
  writeFileSync(join(bin, "codesign"), `#!/bin/bash
echo "codesign $*" >> ${JSON.stringify(log)}
`, { mode: 0o755 });
  writeFileSync(join(bin, "launchctl"), `#!/bin/bash
echo "launchctl $*" >> ${JSON.stringify(log)}
if [ "$1" = print ]; then exit ${loaded ? 0 : 113}; fi
`, { mode: 0o755 });
  const system = join(root, "system");
  mkdirSync(system, { recursive: true });
  const env = { HOME: home, PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, ECKO_SHIM_SYSTEM_PREFIX: system };
  return { home, env, log };
}

async function run(bin: string, args: string[], env: Record<string, string>) {
  const proc = Bun.spawn(["/bin/bash", bin, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

describe("scripts/menubar.sh", () => {
  test("install builds, assembles an LSUIElement app, signs it, and bootstraps com.ecko.menu only", async () => {
    const { home, env, log } = setup();
    const result = await run(SCRIPT, ["install"], env);
    expect(result.exitCode).toBe(0);
    const app = join(home, "Library/Application Support/ecko/Ecko.app");
    expect(existsSync(join(app, "Contents/MacOS/EckoMenu"))).toBe(true);
    const info = readFileSync(join(app, "Contents/Info.plist"), "utf8");
    expect(info).toContain("<key>LSUIElement</key><true/>");
    expect(info).toContain("<string>com.ecko.menu</string>");
    const plist = readFileSync(join(home, "Library/LaunchAgents/com.ecko.menu.plist"), "utf8");
    expect(plist).toContain("<key>RunAtLoad</key><true/>");
    expect(plist).toContain("<key>KeepAlive</key><false/>");
    const calls = readFileSync(log, "utf8");
    expect(calls).toContain("swift build -c release");
    expect(calls).toContain("codesign --force --sign -");
    expect(calls).toMatch(/launchctl bootstrap gui\/\d+ .*com\.ecko\.menu\.plist/);
    expect(calls).not.toMatch(/com\.ecko\.plist/);
    expect(calls).not.toMatch(/com\.ecko(\s|$)/m);
  });

  test("install bundles the command line tool launcher and the shim installer", async () => {
    const { home, env } = setup();
    expect((await run(SCRIPT, ["install"], env)).exitCode).toBe(0);
    const resources = join(home, "Library/Application Support/ecko/Ecko.app/Contents/Resources");
    expect(readFileSync(join(resources, "cli-name"), "utf8").trim()).toBe("ecko");
    expect(readFileSync(join(resources, "ecko-source"), "utf8").trim()).toBe(REPO);
    expect(existsSync(join(resources, "cli-shim.sh"))).toBe(true);
    const launcher = join(resources, "bin/ecko");
    const version = Bun.spawnSync([launcher, "--version"], { env });
    expect(version.stdout.toString().trim()).toBe(VERSION);
    const prefix = join(root, "prefix");
    const shim = await run(join(resources, "cli-shim.sh"), ["install", "--prefix", prefix], env);
    expect(shim.exitCode).toBe(0);
    expect(readlinkSync(join(prefix, "ecko"))).toBe(launcher);
    const viaLink = Bun.spawnSync([join(prefix, "ecko"), "--version"], { env });
    expect(viaLink.stdout.toString().trim()).toBe(VERSION);
  });

  test("uninstall prunes a command line tool link left pointing into the removed app", async () => {
    const { home, env } = setup();
    await run(SCRIPT, ["install"], env);
    const resources = join(home, "Library/Application Support/ecko/Ecko.app/Contents/Resources");
    const prefix = join(root, "prefix");
    const withPrefix = { ...env, ECKO_SHIM_PREFIX: prefix };
    expect((await run(join(resources, "cli-shim.sh"), ["install"], withPrefix)).exitCode).toBe(0);
    expect((await run(SCRIPT, ["uninstall"], withPrefix)).exitCode).toBe(0);
    expect(() => lstatSync(join(prefix, "ecko"))).toThrow();
  });

  test("install again replaces the running copy", async () => {
    const { env, log } = setup(true);
    expect((await run(SCRIPT, ["install"], env)).exitCode).toBe(0);
    expect(readFileSync(log, "utf8")).toMatch(/launchctl bootout gui\/\d+\/com\.ecko\.menu/);
  });

  test("uninstall removes the app and its LaunchAgent, nothing else", async () => {
    const { home, env } = setup();
    await run(SCRIPT, ["install"], env);
    const daemonPlist = join(home, "Library/LaunchAgents/com.ecko.plist");
    writeFileSync(daemonPlist, "daemon");
    const result = await run(SCRIPT, ["uninstall"], env);
    expect(result.exitCode).toBe(0);
    expect(existsSync(join(home, "Library/Application Support/ecko/Ecko.app"))).toBe(false);
    expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.menu.plist"))).toBe(false);
    expect(readFileSync(daemonPlist, "utf8")).toBe("daemon");
  });

  test("status reports not installed with the recovery command", async () => {
    const { env } = setup();
    const result = await run(SCRIPT, ["status"], env);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("not installed");
    expect(result.stdout).toContain("cli/ecko menubar install");
  });

  test("install without a Swift toolchain fails with the fix", async () => {
    const { env } = setup();
    rmSync(join(root, "bin/swift"));
    const result = await run(SCRIPT, ["install"], { ...env, PATH: `${join(root, "bin")}:/bin` });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("xcode-select --install");
  });

  test("an unknown argument prints usage", async () => {
    const { env } = setup();
    expect((await run(SCRIPT, ["banana"], env)).exitCode).toBe(2);
  });

  test("cli/ecko menubar delegates to the script", async () => {
    const { env } = setup();
    const result = await run(CLI, ["menubar", "status"], env);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Menu bar app:");
  });
});
