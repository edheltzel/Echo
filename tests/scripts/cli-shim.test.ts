import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../..");
const SCRIPT = join(REPO, "scripts/cli-shim.sh");
const CLI = join(REPO, "cli/ecko");
const VERSION = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version as string;

let root = "";

afterEach(() => {
  if (root) {
    for (const dir of ["system", "prefix"]) {
      if (existsSync(join(root, dir))) chmodSync(join(root, dir), 0o755);
    }
    rmSync(root, { recursive: true, force: true });
  }
});

function setup() {
  root = mkdtempSync(join(tmpdir(), "ecko-cli-shim-"));
  const home = join(root, "home");
  const prefix = join(root, "prefix");
  const system = join(root, "system");
  mkdirSync(home, { recursive: true });
  mkdirSync(system, { recursive: true });
  const env: Record<string, string> = {
    HOME: home,
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    ECKO_SHIM_SYSTEM_PREFIX: system,
    ECKO_SKIP_WORKSPACE_LINK: "1",
  };
  return { home, prefix, system, env };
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

function isLink(path: string) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

describe("scripts/cli-shim.sh", () => {
  test("install links the command into the prefix, pointing at the repo's agent-echo", async () => {
    const { prefix, env } = setup();
    const result = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("OK");
    const link = join(prefix, "ecko");
    expect(isLink(link)).toBe(true);
    expect(readlinkSync(link)).toBe(join(REPO, "cli/agent-echo"));
    const version = Bun.spawnSync([link, "--version"], { env });
    expect(version.stdout.toString().trim()).toBe(VERSION);
  });

  test("install twice is a no-op that still exits 0", async () => {
    const { prefix, env } = setup();
    expect((await run(SCRIPT, ["install", "--prefix", prefix], env)).exitCode).toBe(0);
    const again = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(again.exitCode).toBe(0);
    expect(readlinkSync(join(prefix, "ecko"))).toBe(join(REPO, "cli/agent-echo"));
  });

  test("install honours --target and ECKO_SHIM_NAME", async () => {
    const { prefix, env } = setup();
    const target = join(root, "Ecko.app/Contents/Resources/bin/eckoctl");
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, "#!/bin/bash\n", { mode: 0o755 });
    const result = await run(SCRIPT, ["install", "--prefix", prefix, "--target", target], { ...env, ECKO_SHIM_NAME: "eckoctl" });
    expect(result.exitCode).toBe(0);
    expect(readlinkSync(join(prefix, "eckoctl"))).toBe(target);
  });

  test("install replaces a stale Ecko link", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    symlinkSync("/nowhere/old-clone/cli/agent-echo", join(prefix, "ecko"));
    const result = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(result.exitCode).toBe(0);
    expect(readlinkSync(join(prefix, "ecko"))).toBe(join(REPO, "cli/agent-echo"));
  });

  test("install leaves an npm global link to npm", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    symlinkSync("../lib/node_modules/agent-echo/cli/agent-echo", join(prefix, "ecko"));
    const result = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(result.exitCode).toBe(3);
    expect(readlinkSync(join(prefix, "ecko"))).toBe("../lib/node_modules/agent-echo/cli/agent-echo");
  });

  test("install refuses to replace a file or a link that is not Ecko's", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    writeFileSync(join(prefix, "ecko"), "someone else");
    const file = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(file.exitCode).toBe(3);
    expect(file.stderr).toContain(join(prefix, "ecko"));
    expect(readFileSync(join(prefix, "ecko"), "utf8")).toBe("someone else");
    rmSync(join(prefix, "ecko"));
    symlinkSync("/bin/ls", join(prefix, "ecko"));
    const link = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(link.exitCode).toBe(3);
    expect(readlinkSync(join(prefix, "ecko"))).toBe("/bin/ls");
  });

  test("install into a prefix it cannot write exits 77 and writes nothing", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    chmodSync(prefix, 0o555);
    const result = await run(SCRIPT, ["install", "--prefix", prefix], env);
    expect(result.exitCode).toBe(77);
    expect(result.stderr).toContain("administrator");
    expect(existsSync(join(prefix, "ecko"))).toBe(false);
  });

  test("install creates a missing prefix directory", async () => {
    const { env } = setup();
    const prefix = join(root, "deep/new/bin");
    expect((await run(SCRIPT, ["install", "--prefix", prefix], env)).exitCode).toBe(0);
    expect(isLink(join(prefix, "ecko"))).toBe(true);
  });

  test("the default prefix is the system bin when writable", async () => {
    const { system, env } = setup();
    expect((await run(SCRIPT, ["install"], env)).exitCode).toBe(0);
    expect(isLink(join(system, "ecko"))).toBe(true);
  });

  test("the default prefix falls back to ~/.local/bin when it is on PATH", async () => {
    const { home, system, env } = setup();
    chmodSync(system, 0o555);
    const local = join(home, ".local/bin");
    const result = await run(SCRIPT, ["install"], { ...env, PATH: `${local}:${env.PATH}` });
    expect(result.exitCode).toBe(0);
    expect(isLink(join(local, "ecko"))).toBe(true);
    expect(existsSync(join(system, "ecko"))).toBe(false);
  });

  test("the default prefix asks for admin rights when neither is usable", async () => {
    const { system, env } = setup();
    chmodSync(system, 0o555);
    const result = await run(SCRIPT, ["install"], env);
    expect(result.exitCode).toBe(77);
  });

  test("ECKO_SHIM_PREFIX overrides the default prefix", async () => {
    const { prefix, system, env } = setup();
    expect((await run(SCRIPT, ["install"], { ...env, ECKO_SHIM_PREFIX: prefix })).exitCode).toBe(0);
    expect(isLink(join(prefix, "ecko"))).toBe(true);
    expect(existsSync(join(system, "ecko"))).toBe(false);
  });

  test("status reports installed, not installed, and conflict", async () => {
    const { prefix, env } = setup();
    const before = await run(SCRIPT, ["status", "--prefix", prefix], env);
    expect(before.exitCode).toBe(0);
    expect(before.stdout.trim()).toBe("not installed");
    await run(SCRIPT, ["install", "--prefix", prefix], env);
    const after = await run(SCRIPT, ["status", "--prefix", prefix], env);
    expect(after.stdout.trim()).toBe(`installed ${join(prefix, "ecko")} -> ${join(REPO, "cli/agent-echo")}`);
    rmSync(join(prefix, "ecko"));
    writeFileSync(join(prefix, "ecko"), "x");
    const conflict = await run(SCRIPT, ["status", "--prefix", prefix], env);
    expect(conflict.exitCode).toBe(0);
    expect(conflict.stdout.trim()).toBe(`conflict ${join(prefix, "ecko")}`);
  });

  test("status without a prefix finds the link in either default location", async () => {
    const { home, system, env } = setup();
    chmodSync(system, 0o555);
    const local = join(home, ".local/bin");
    const pathEnv = { ...env, PATH: `${local}:${env.PATH}` };
    await run(SCRIPT, ["install"], pathEnv);
    const result = await run(SCRIPT, ["status"], pathEnv);
    expect(result.stdout.trim()).toStartWith(`installed ${join(local, "ecko")}`);
  });

  test("uninstall removes only Ecko's link", async () => {
    const { prefix, env } = setup();
    await run(SCRIPT, ["install", "--prefix", prefix], env);
    writeFileSync(join(prefix, "other"), "keep");
    const result = await run(SCRIPT, ["uninstall", "--prefix", prefix], env);
    expect(result.exitCode).toBe(0);
    expect(existsSync(join(prefix, "ecko"))).toBe(false);
    expect(readFileSync(join(prefix, "other"), "utf8")).toBe("keep");
    const again = await run(SCRIPT, ["uninstall", "--prefix", prefix], env);
    expect(again.exitCode).toBe(0);
  });

  test("uninstall leaves a foreign file alone and says so", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    writeFileSync(join(prefix, "ecko"), "someone else");
    const result = await run(SCRIPT, ["uninstall", "--prefix", prefix], env);
    expect(result.exitCode).toBe(3);
    expect(readFileSync(join(prefix, "ecko"), "utf8")).toBe("someone else");
  });

  test("uninstall without a prefix removes the link from both default locations", async () => {
    const { home, system, env } = setup();
    const local = join(home, ".local/bin");
    mkdirSync(local, { recursive: true });
    symlinkSync(join(REPO, "cli/agent-echo"), join(local, "ecko"));
    symlinkSync(join(REPO, "cli/agent-echo"), join(system, "ecko"));
    const result = await run(SCRIPT, ["uninstall"], env);
    expect(result.exitCode).toBe(0);
    expect(isLink(join(local, "ecko"))).toBe(false);
    expect(isLink(join(system, "ecko"))).toBe(false);
  });

  test("uninstall from a prefix it cannot write exits 77 and keeps the link", async () => {
    const { prefix, env } = setup();
    await run(SCRIPT, ["install", "--prefix", prefix], env);
    chmodSync(prefix, 0o555);
    const result = await run(SCRIPT, ["uninstall", "--prefix", prefix], env);
    expect(result.exitCode).toBe(77);
    expect(isLink(join(prefix, "ecko"))).toBe(true);
  });

  test("prune removes only dangling Ecko links", async () => {
    const { prefix, env } = setup();
    mkdirSync(prefix, { recursive: true });
    symlinkSync(join(root, "gone/Ecko.app/Contents/Resources/bin/ecko"), join(prefix, "ecko"));
    const result = await run(SCRIPT, ["prune", "--prefix", prefix], env);
    expect(result.exitCode).toBe(0);
    expect(isLink(join(prefix, "ecko"))).toBe(false);
    await run(SCRIPT, ["install", "--prefix", prefix], env);
    await run(SCRIPT, ["prune", "--prefix", prefix], env);
    expect(isLink(join(prefix, "ecko"))).toBe(true);
  });

  test("name prints the command name, overridable for a rename", async () => {
    const { env } = setup();
    expect((await run(SCRIPT, ["name"], env)).stdout.trim()).toBe("ecko");
    expect((await run(SCRIPT, ["name"], { ...env, ECKO_SHIM_NAME: "eckoctl" })).stdout.trim()).toBe("eckoctl");
  });

  test("an unknown command or flag prints usage and exits 2", async () => {
    const { env } = setup();
    expect((await run(SCRIPT, ["banana"], env)).exitCode).toBe(2);
    expect((await run(SCRIPT, ["install", "--bogus"], env)).exitCode).toBe(2);
  });

  test("ecko uninstall removes the command line tool link and --check reports it first", async () => {
    const { prefix, env } = setup();
    const bin = join(root, "stubs");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "launchctl"), "#!/bin/bash\nexit 0\n", { mode: 0o755 });
    const uninstallEnv = { ...env, PATH: `${bin}:${env.PATH}`, PORT: "8992", ECKO_SHIM_PREFIX: prefix };
    await run(SCRIPT, ["install"], uninstallEnv);
    const check = await run(CLI, ["uninstall", "--check"], uninstallEnv);
    expect(check.exitCode).toBe(0);
    expect(check.stdout).toContain("would remove command line tool: " + join(prefix, "ecko"));
    expect(isLink(join(prefix, "ecko"))).toBe(true);
    const result = await run(CLI, ["uninstall"], uninstallEnv);
    expect(result.exitCode).toBe(0);
    expect(isLink(join(prefix, "ecko"))).toBe(false);
  });

  test("cli/ecko cli delegates to the script", async () => {
    const { prefix, env } = setup();
    const result = await run(CLI, ["cli", "status", "--prefix", prefix], env);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe("not installed");
  });
});
