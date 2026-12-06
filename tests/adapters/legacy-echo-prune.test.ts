import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const adapters = join(import.meta.dir, "../../adapters");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "ecko-legacy-prune-"));
  dirs.push(dir);
  return dir;
}

function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function link(target: string, path: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  symlinkSync(target, path);
}

function reconcile(script: string, env: Record<string, string>, check = false) {
  return spawnSync("bun", ["run", join(adapters, script), ...(check ? ["--check"] : [])], {
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
}

describe("reconcilers prune pre-rename echo-* registrations", () => {
  test.each([
    ["codex", "codex/reconcile.ts", (dir: string) => ({ ECKO_CODEX_HOOKS_FILE: join(dir, "hooks.json") })],
    ["empryo", "empryo/reconcile.ts", (dir: string) => ({ ECKO_EMPRYO_HOOKS_FILE: join(dir, "hooks.json") })],
    ["grok", "grok/reconcile.ts", (dir: string) => ({ ECKO_GROK_HOOKS_DIR: join(dir, "hooks") })],
    ["jcode", "jcode/reconcile.ts", (dir: string) => ({ JCODE_CONFIG_PATH: join(dir, "config.toml") })],
  ])("%s replaces echo-mute/echo-mode skill links with ecko-* ones and leaves a foreign echo-* alone", (host, script, envFor) => {
    const dir = scratch();
    const skills = join(dir, "skills");
    link(`/old/Echo/adapters/${host}/skills/echo-mute`, join(skills, "echo-mute"));
    link(`/old/Echo/adapters/${host}/skills/echo-mode/`, join(skills, "echo-mode"));
    const env = envFor(dir);

    const check = reconcile(script, env, true);
    expect(check.status).toBe(3);
    expect(present(join(skills, "echo-mute"))).toBe(true);

    const run = reconcile(script, env);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("pre-rename Echo registration");
    expect(present(join(skills, "echo-mute"))).toBe(false);
    expect(present(join(skills, "echo-mode"))).toBe(false);
    expect(existsSync(join(skills, "ecko-mute", "SKILL.md"))).toBe(true);
    expect(existsSync(join(skills, "ecko-mode", "SKILL.md"))).toBe(true);
    expect(reconcile(script, env, true).status).toBe(0);

    link("/somewhere/else/echo-mute", join(skills, "echo-mute"));
    expect(reconcile(script, env).status).toBe(0);
    expect(readlinkSync(join(skills, "echo-mute"))).toBe("/somewhere/else/echo-mute");
  });

  test("Claude Code commands drop echo-* links into an adapter and keep foreign ones", () => {
    const commands = join(scratch(), "commands");
    link("/old/Echo/adapters/claudecode/commands/echo-mute.md", join(commands, "echo-mute.md"));
    link("/old/Echo/adapters/claudecode/commands/echo-voice.md", join(commands, "echo-voice.md"));
    link("/my/notes/echo-mode.md", join(commands, "echo-mode.md"));
    const env = { ECKO_CLAUDE_COMMANDS_DIR: commands };

    expect(reconcile("claudecode/reconcile-commands.ts", env, true).status).toBe(3);
    expect(reconcile("claudecode/reconcile-commands.ts", env).status).toBe(0);
    expect(present(join(commands, "echo-mute.md"))).toBe(false);
    expect(present(join(commands, "echo-voice.md"))).toBe(false);
    expect(readlinkSync(join(commands, "echo-mode.md"))).toBe("/my/notes/echo-mode.md");
    expect(existsSync(join(commands, "ecko-mute.md"))).toBe(true);
    expect(reconcile("claudecode/reconcile-commands.ts", env, true).status).toBe(0);
  });

  test("OpenCode drops the echo-voice.ts plugin link so the plugin never loads twice", () => {
    const dir = scratch();
    const plugins = join(dir, "plugins");
    const commands = join(dir, "commands");
    link("/old/Echo/adapters/opencode/plugin.ts", join(plugins, "echo-voice.ts"));
    link("/old/Echo/adapters/opencode/commands/echo-mute.md", join(commands, "echo-mute.md"));
    const env = {
      ECKO_OPENCODE_PLUGINS_DIR: plugins,
      ECKO_OPENCODE_COMMANDS_DIR: commands,
      ECKO_OPENCODE_CONFIG: join(dir, "opencode.json"),
    };

    expect(reconcile("opencode/reconcile.ts", env, true).status).toBe(3);
    expect(reconcile("opencode/reconcile.ts", env).status).toBe(0);
    expect(present(join(plugins, "echo-voice.ts"))).toBe(false);
    expect(present(join(commands, "echo-mute.md"))).toBe(false);
    expect(existsSync(join(plugins, "ecko-voice.ts"))).toBe(true);
    expect(reconcile("opencode/reconcile.ts", env, true).status).toBe(0);
  });

  test("omp drops the echo-voice extension link and keeps a foreign one", () => {
    const extensions = join(scratch(), "extensions");
    link("/old/Echo/adapters/omp", join(extensions, "echo-voice"));
    const env = { OMP_EXTENSIONS_DIR: extensions };

    expect(reconcile("omp/reconcile.ts", env, true).status).toBe(3);
    expect(reconcile("omp/reconcile.ts", env).status).toBe(0);
    expect(present(join(extensions, "echo-voice"))).toBe(false);
    expect(existsSync(join(extensions, "ecko-voice", "package.json"))).toBe(true);

    link("/elsewhere/voice", join(extensions, "echo-voice"));
    expect(reconcile("omp/reconcile.ts", env).status).toBe(0);
    expect(readlinkSync(join(extensions, "echo-voice"))).toBe("/elsewhere/voice");
  });

  test("Grok removes an echo-voice.json that registers this adapter and keeps any other", () => {
    const hooks = join(scratch(), "hooks");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, "echo-voice.json"), '{"hooks":{"Stop":[{"hooks":[{"command":"bun /old/Echo/adapters/grok/hook.ts"}]}]}}\n');
    const env = { ECKO_GROK_HOOKS_DIR: hooks };

    expect(reconcile("grok/reconcile.ts", env, true).status).toBe(3);
    expect(reconcile("grok/reconcile.ts", env).status).toBe(0);
    expect(present(join(hooks, "echo-voice.json"))).toBe(false);
    expect(existsSync(join(hooks, "ecko-voice.json"))).toBe(true);

    writeFileSync(join(hooks, "echo-voice.json"), '{"hooks":{}}\n');
    expect(reconcile("grok/reconcile.ts", env).status).toBe(0);
    expect(present(join(hooks, "echo-voice.json"))).toBe(true);
  });
});
