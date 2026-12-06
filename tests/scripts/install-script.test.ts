import { describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content, { mode: 0o755 });
}

// install.sh sleeps 2s per run waiting for launchd; a test driving three runs
// blows bun's 5s default and dies at SIGTERM rather than on an assertion.
const INSTALL_TIMEOUT_MS = 30_000;

async function runInstall(args: string[], env: Record<string, string>) {
  const proc = Bun.spawn(["/bin/bash", "scripts/install.sh", ...args], {
    // Set on the helper, not per call: every run through it is opted out of
    // managing the workspace links, so no test can relink the checkout's
    // node_modules mid-`bun test` by forgetting the flag.
    env: { ECKO_SKIP_WORKSPACE_LINK: "1", ...env, PATH: env.PATH },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

describe("install script adapter support", () => {
  test("Empryo install preflights, registers, checks and refreshes its three lifecycle events", () => {
    mkdirSync("tmp", { recursive: true });
    const root = mkdtempSync(resolve("tmp/ecko-install-empryo-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const hooksFile = join(home, ".empryo/hooks.json");
      const plistPath = join(home, "Library/LaunchAgents/com.ecko.plist");
      const launchctlLog = join(root, "launchctl.log");
      mkdirSync(dirname(hooksFile), { recursive: true });
      mkdirSync(bin);
      const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${quote(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
echo "$@" >> ${quote(launchctlLog)}
case "$1" in list) echo "111 0 com.ecko" ;; esac
exit 0
`);
      const run = (...args: string[]) => Bun.spawnSync(["/bin/bash", "cli/ecko", ...args], {
        env: {
          HOME: home,
          PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
          ECKO_SKIP_WORKSPACE_LINK: "1",
          ECKO_CONFIG_FILE: join(home, ".config/ecko/config.json"),
        },
        stdout: "pipe",
        stderr: "pipe",
      });

      const missingCli = run("install", "--adapter", "empryo");
      expect(missingCli.exitCode).toBe(1);
      expect(missingCli.stderr.toString()).toContain("Empryo CLI is required");
      expect(existsSync(plistPath)).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);
      expect(existsSync(hooksFile)).toBe(false);

      writeExecutable(join(bin, "empryo"), "#!/bin/bash\nexit 0\n");
      writeFileSync(hooksFile, "{ invalid JSON");
      const invalid = run("install", "--adapter", "empryo");
      expect(invalid.exitCode).not.toBe(0);
      expect(invalid.stderr.toString()).toContain("is not valid JSON");
      expect(readFileSync(hooksFile, "utf8")).toBe("{ invalid JSON");
      expect(existsSync(plistPath)).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);

      const foreign = { hooks: [{ type: "command", command: "echo foreign-stop" }] };
      const initial = JSON.stringify({ hooks: { Stop: [foreign] }, disableAllHooks: false });
      writeFileSync(hooksFile, initial);
      expect(run("install", "--adapter", "empryo", "--check").exitCode).toBe(3);
      expect(readFileSync(hooksFile, "utf8")).toBe(initial);
      expect(existsSync(launchctlLog)).toBe(false);

      const installed = run("install", "--adapter", "empryo");
      expect(installed.exitCode).toBe(0);
      expect(existsSync(plistPath)).toBe(true);
      const registered = readFileSync(hooksFile, "utf8");
      const hook = (timeout: number) => ({
        type: "command", command: `bun ${quote(resolve("adapters/empryo/hook.ts"))}`, timeout, async: true,
      });
      const expected = {
        hooks: {
          SessionStart: [{ hooks: [hook(10)] }],
          Stop: [foreign, { hooks: [hook(30)] }],
          Notification: [{ hooks: [hook(10)] }],
        },
        disableAllHooks: false,
      };
      expect(JSON.parse(registered)).toEqual(expected);

      const serviceLog = readFileSync(launchctlLog, "utf8");
      expect(run("install", "--adapter", "empryo", "--check").exitCode).toBe(0);
      expect(readFileSync(hooksFile, "utf8")).toBe(registered);
      expect(readFileSync(launchctlLog, "utf8")).toBe(serviceLog);

      const stale = JSON.parse(registered);
      delete stale.hooks.Notification;
      stale.hooks.Stop[1].hooks[0].command = "bun '/old/clone/adapters/empryo/hook.ts'";
      const staleText = JSON.stringify(stale);
      writeFileSync(hooksFile, staleText);
      expect(run("update", "--check").exitCode).toBe(3);
      expect(readFileSync(hooksFile, "utf8")).toBe(staleText);
      expect(readFileSync(launchctlLog, "utf8")).toBe(serviceLog);
      expect(run("update").exitCode).toBe(0);
      expect(JSON.parse(readFileSync(hooksFile, "utf8"))).toEqual(expected);
      const refreshed = readFileSync(hooksFile, "utf8");
      const refreshedServiceLog = readFileSync(launchctlLog, "utf8");
      expect(run("update", "--check").exitCode).toBe(0);
      expect(readFileSync(hooksFile, "utf8")).toBe(refreshed);
      expect(readFileSync(launchctlLog, "utf8")).toBe(refreshedServiceLog);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  // Voice-ask is optional and the daemon does not need sox at all, so a missing
  // recorder warns and the install continues. The hard error still fires at call
  // time, where converse/capture.ts refuses before spawning the recorder.
  test("warns about missing sox without failing the install", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-missing-sox-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const mcpConfig = join(root, "claude.json");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });

      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);

      const result = await runInstall(["--adapter", "mcp"], {
        // No sox/rec on this PATH, and PATH excludes the host's own bin dirs
        // beyond the system ones so a real Homebrew sox cannot rescue the case.
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
        ECKO_MCP_CONFIG_PATH: mcpConfig,
        ECKO_CONVERSE_SOX_BIN: join(bin, "absent-sox"),
        ECKO_CONVERSE_REC_BIN: join(bin, "absent-rec"),
      });

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain("Missing ecko-converse dependency: sox");
      expect(result.stderr).toContain("brew install sox");
      expect(result.stderr).toContain("the daemon is unaffected");
      // The base install still completed AND the requested adapter registered:
      // the optional capability's dependency never blocks what the operator
      // actually asked for.
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(true);
      expect(JSON.parse(readFileSync(mcpConfig, "utf8")).mcpServers["ecko-converse"].args)
        .toEqual([resolve("adapters/mcp/server.ts")]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("preflights missing Pi before mutating host state", async () => {
    const root = mkdtempSync(join(tmpdir(), "atlas-install-preflight-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      const launchctlLog = join(root, "launchctl.log");

      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "$@" >> ${JSON.stringify(launchctlLog)}\nexit 0\n`);

      const result = await runInstall(["--adapter", "pi"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Pi CLI is required");
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("Claude Code preflight preserves a foreign slash command before mutating host state", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-claude-command-fatal-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const claude = join(home, ".claude");
      const commands = join(claude, "commands");
      const launchctlLog = join(root, "launchctl.log");
      mkdirSync(commands, { recursive: true });
      mkdirSync(bin, { recursive: true });
      writeFileSync(
        join(claude, "settings.json"),
        JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [] }] } }, null, 2) + "\n",
      );
      const foreign = join(commands, "ecko-mute.md");
      writeFileSync(foreign, "third-party command\n");

      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "$@" >> ${JSON.stringify(launchctlLog)}\nexit 0\n`);

      const result = await runInstall(["--adapter", "claudecode"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("FATAL");
      expect(result.stderr).toContain("will not overwrite");
      expect(readFileSync(foreign, "utf8")).toBe("third-party command\n");
      expect(existsSync(join(commands, "ecko-voice.md"))).toBe(false);
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("preflights missing omp before mutating host state", async () => {
    const root = mkdtempSync(join(tmpdir(), "atlas-install-preflight-omp-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      const launchctlLog = join(root, "launchctl.log");

      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "$@" >> ${JSON.stringify(launchctlLog)}\nexit 0\n`);

      const result = await runInstall(["--adapter", "omp"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("omp CLI is required");
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Reviewer scenario (PR #80 finding 2): a FATAL omp registration state must
  // abort in preflight, BEFORE the LaunchAgent plist is written or launchctl runs.
  test("omp preflight surfaces a FATAL registration state before mutating host state", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-omp-fatal-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const extensions = join(root, "extensions");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      // FATAL state: a real directory occupies the ecko-voice name.
      mkdirSync(join(extensions, "ecko-voice"), { recursive: true });
      const launchctlLog = join(root, "launchctl.log");

      // Real bun (the preflight actually runs adapters/omp/reconcile.ts); stub the rest.
      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "omp"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "$@" >> ${JSON.stringify(launchctlLog)}\nexit 0\n`);

      const result = await runInstall(["--adapter", "omp"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
        OMP_EXTENSIONS_DIR: extensions,
      });

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("FATAL");
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(false);
      expect(existsSync(launchctlLog)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("omp preflight tolerates pending changes (exit 3) and the install registers the adapter", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-omp-ok-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const extensions = join(root, "extensions"); // absent → --check exits 3 (pending)
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });

      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "omp"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "sox"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "rec"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);

      const result = await runInstall(["--adapter", "omp"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
        OMP_EXTENSIONS_DIR: extensions,
      });

      expect(result.exitCode).toBe(0);
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(true);
      // install_adapter reconciled the registration.
      expect(lstatSync(join(extensions, "ecko-voice")).isSymbolicLink()).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--adapter grok registers ecko-voice.json and preserves foreign hooks", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-grok-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const grokHome = join(root, "grokhome");
      const hooksDir = join(grokHome, "hooks");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });
      mkdirSync(hooksDir, { recursive: true });
      // Firstmate-owned sibling must survive reconcile.
      const foreign = join(hooksDir, "fm-turn-end.json");
      const foreignBody = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"true"}]}]}}\n';
      writeFileSync(foreign, foreignBody);

      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "grok"), "#!/bin/bash\necho 'grok 1.0.0'\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);

      const env = {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
        GROK_HOME: grokHome,
      };

      const before = await runInstall(["--adapter", "grok", "--check"], env);
      expect(before.exitCode).toBe(3);

      const result = await runInstall(["--adapter", "grok"], env);
      expect(result.exitCode).toBe(0);
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(true);
      const owned = readFileSync(join(hooksDir, "ecko-voice.json"), "utf8");
      expect(owned).toContain("adapters/grok/hook.ts");
      expect(readFileSync(foreign, "utf8")).toBe(foreignBody);
      expect(lstatSync(join(grokHome, "skills", "ecko-mute")).isSymbolicLink()).toBe(true);

      const after = await runInstall(["--adapter", "grok", "--check"], env);
      expect(after.exitCode).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  // The MCP server is Claude Code's only route to a model-invokable ask, so its
  // registration has to survive the same install path every other adapter does.
  // ECKO_MCP_CONFIG_PATH keeps this off the operator's real ~/.claude.json.
  test("--adapter mcp registers the server and rerunning heals a stale path", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-mcp-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const mcpConfig = join(root, "claude.json");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });
      // A registration left behind by a renamed clone.
      writeFileSync(
        mcpConfig,
        JSON.stringify(
          { mcpServers: { "ecko-converse": { type: "stdio", command: "bun", args: ["/old/clone/adapters/mcp/server.ts"] } } },
          null,
          2,
        ),
      );

      writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
      writeExecutable(join(bin, "sox"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "rec"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);

      const env = {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
        ECKO_MCP_CONFIG_PATH: mcpConfig,
      };
      const result = await runInstall(["--adapter", "mcp"], env);

      expect(result.exitCode).toBe(0);
      expect(existsSync(join(home, "Library/LaunchAgents/com.ecko.plist"))).toBe(true);
      const registered = JSON.parse(readFileSync(mcpConfig, "utf8")).mcpServers["ecko-converse"];
      expect(registered.args).toEqual([resolve("adapters/mcp/server.ts")]);

      // Rerunning with no adapter requested still refreshes the installed one,
      // and changes nothing once it is current (#77).
      const before = readFileSync(mcpConfig, "utf8");
      const second = await runInstall(["--adapter", "none"], env);
      expect(second.exitCode).toBe(0);
      expect(second.stdout).toContain("Refreshing MCP server registration");
      expect(readFileSync(mcpConfig, "utf8")).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("refreshes ALL installed adapters regardless of --adapter, and rerunning is a no-op (#77)", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-refresh-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(join(home, ".claude"), { recursive: true });
      mkdirSync(join(home, ".pi/agent"), { recursive: true });
      mkdirSync(bin, { recursive: true });

      // Registrations left behind by a renamed repo directory: markers present, paths dead.
      const claudeSettings = join(home, ".claude/settings.json");
      const claudeCommands = join(home, ".claude/commands");
      const piSettings = join(home, ".pi/agent/settings.json");
      writeFileSync(
        claudeSettings,
        JSON.stringify(
          {
            hooks: {
              PreToolUse: [
                {
                  matcher: "Bash",
                  hooks: [{ type: "command", command: "/old/clone/adapters/claudecode/hooks/VoiceGate.hook.ts" }],
                },
              ],
            },
          },
          null,
          2,
        ) + "\n",
      );
      writeFileSync(piSettings, JSON.stringify({ packages: ["/old/clone/adapters/pi"] }, null, 2) + "\n");

      // Real bun (the adapter tools must actually run); stub the service plumbing -
      // `list` must report com.ecko so the post-load liveness check passes.
      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const env = { HOME: home, PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin` };

      // --adapter none: neither adapter was asked for, both must still be reconciled.
      const first = await runInstall(["--adapter", "none"], env);
      expect(first.exitCode).toBe(0);
      expect(first.stdout).toContain("Refreshing Claude Code adapter hook registrations");
      expect(first.stdout).toContain("Refreshing Pi adapter registration");

      const claudeAfterFirst = readFileSync(claudeSettings, "utf8");
      const piAfterFirst = readFileSync(piSettings, "utf8");
      expect(claudeAfterFirst).not.toContain("/old/clone/");
      expect(piAfterFirst).not.toContain("/old/clone/");
      expect(claudeAfterFirst).toContain("adapters/claudecode/hooks/VoiceGate.hook.ts");
      expect(piAfterFirst).toContain("adapters/pi");
      expect(readlinkSync(join(claudeCommands, "ecko-mute.md"))).toBe(realpathSync(resolve("adapters/claudecode/commands/ecko-mute.md")));
      expect(readlinkSync(join(claudeCommands, "ecko-voice.md"))).toBe(realpathSync(resolve("adapters/claudecode/commands/ecko-voice.md")));

      // Rerunning is a no-op: settings bytes unchanged.
      const second = await runInstall(["--adapter", "none"], env);
      expect(second.exitCode).toBe(0);
      expect(readFileSync(claudeSettings, "utf8")).toBe(claudeAfterFirst);
      expect(readFileSync(piSettings, "utf8")).toBe(piAfterFirst);

      // After healing, --check reports clean with exit 0.
      const check = await runInstall(["--check"], env);
      expect(check.exitCode).toBe(0);
      expect(check.stderr).not.toContain("Stale paths found");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  // Reviewer finding 3 on PR #80: omp must inherit #77's every-run heal and
  // --check aggregation, detected only when actually registered (ecko-voice link).
  test("refresh-all heals a stale omp registration and --check aggregates it (#18)", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-omp-refresh-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const extensions = join(root, "extensions");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(extensions, { recursive: true });
      // Registration left behind by a renamed repo directory: ecko-voice present, target dead.
      symlinkSync("/old/clone/adapters/pi", join(extensions, "ecko-voice"));

      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const env = {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
        OMP_EXTENSIONS_DIR: extensions,
      };

      // Aggregated --check sees the stale omp state: exit 3.
      const staleCheck = await runInstall(["--check"], env);
      expect(staleCheck.exitCode).toBe(3);
      expect(staleCheck.stdout).toContain("Checking oh-my-pi");
      expect(staleCheck.stdout).toContain("[\\] Adapter registration");
      expect(staleCheck.stderr).toContain("Stale paths found");

      // One install run (omp not even requested) heals via refresh-all.
      const first = await runInstall(["--adapter", "none"], env);
      expect(first.exitCode).toBe(0);
      expect(first.stdout).toContain("Refreshing oh-my-pi adapter registration");
      // #109: the dedicated omp adapter - a dead */adapters/pi link heals onto adapters/omp.
      expect(readlinkSync(join(extensions, "ecko-voice"))).toBe(realpathSync(resolve("adapters/omp")));

      // After healing, --check reports clean with exit 0.
      const check = await runInstall(["--check"], env);
      expect(check.exitCode).toBe(0);
      expect(check.stderr).not.toContain("Stale paths found");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("refresh-all never touches host configs that merely contain lookalike substrings", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-lookalike-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(join(home, ".claude"), { recursive: true });
      mkdirSync(join(home, ".pi/agent"), { recursive: true });
      mkdirSync(join(home, ".jcode"), { recursive: true });
      mkdirSync(bin, { recursive: true });

      // Substring lookalikes that the reconcilers would NOT match: detection must not
      // trip on them, or refresh would append an ecko registration to a host that
      // never had one.
      const claudeSettings = join(home, ".claude/settings.json");
      const piSettings = join(home, ".pi/agent/settings.json");
      const jcodeConfig = join(home, ".jcode/config.toml");
      const claudeOriginal =
        JSON.stringify(
          { permissions: { allow: ["Bash(ls /y/adapters/claudecode/hooks/)"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [] }] } },
          null,
          2,
        ) + "\n";
      const piOriginal =
        JSON.stringify(
          { packages: ["/x/adapters/pipeline-tools", "git:github.com/user/adapters/pi"] },
          null,
          2,
        ) + "\n";
      writeFileSync(claudeSettings, claudeOriginal);
      writeFileSync(piSettings, piOriginal);
      const jcodeOriginal = 'note = "/x/adapters/jcode/hook.ts"\n';
      writeFileSync(jcodeConfig, jcodeOriginal);

      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const result = await runInstall(["--adapter", "none"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain("Refreshing");
      expect(readFileSync(claudeSettings, "utf8")).toBe(claudeOriginal);
      expect(readFileSync(piSettings, "utf8")).toBe(piOriginal);
      expect(readFileSync(jcodeConfig, "utf8")).toBe(jcodeOriginal);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refresh-all rewrites a live Ecko clone Jcode hook onto this install tree", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-jcode-clone-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(join(home, ".jcode"), { recursive: true });
      mkdirSync(bin, { recursive: true });

      const otherHook = join(root, "Atlas", "Ecko", "adapters", "jcode", "hook.ts");
      mkdirSync(dirname(otherHook), { recursive: true });
      writeFileSync(join(dirname(otherHook), "package.json"), JSON.stringify({ name: "@ecko/jcode-adapter" }));
      writeFileSync(otherHook, "#!/usr/bin/env bun\n");
      const config = join(home, ".jcode/config.toml");
      writeFileSync(config, `[hooks]\nturn_end = ${JSON.stringify(otherHook)}\nsession_start = ${JSON.stringify(otherHook)}\n`);

      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const result = await runInstall(["--adapter", "none"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Refreshing Jcode lifecycle-hook registration");
      const hook = realpathSync(resolve("adapters/jcode/hook.ts"));
      const command = `'${hook.replaceAll("'", `'\\''`)}'`;
      const parsed = Bun.TOML.parse(readFileSync(config, "utf8")) as any;
      expect(parsed.hooks.turn_end).toBe(command);
      expect(parsed.hooks.session_start).toBe(command);
      expect(readFileSync(config, "utf8")).not.toContain(otherHook);

      const check = await runInstall(["--check"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });
      expect(check.exitCode).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("refresh-all detects the canonical shell-quoted Jcode hook command", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-jcode-refresh-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(join(home, ".jcode"), { recursive: true });
      mkdirSync(bin, { recursive: true });
      const hook = realpathSync(resolve("adapters/jcode/hook.ts"));
      const command = `'${hook.replaceAll("'", `'\\''`)}'`;
      const config = join(home, ".jcode/config.toml");
      writeFileSync(config, `[hooks]\nturn_end = ${JSON.stringify(command)}\nsession_start = ${JSON.stringify(command)}\n`);

      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const result = await runInstall(["--adapter", "none"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Refreshing Jcode lifecycle-hook registration");
      expect((Bun.TOML.parse(readFileSync(config, "utf8")) as any).hooks.turn_end).toBe(command);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("a broken secondary adapter config warns but does not abort the requested install", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-warn-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(join(home, ".claude"), { recursive: true });
      mkdirSync(bin, { recursive: true });

      // A genuine ecko hook registration (detection trips) but no PreToolUse Bash
      // matcher - restore-hooks exits 2 (FATAL). The refresh must warn and continue.
      const claudeSettings = join(home, ".claude/settings.json");
      writeFileSync(
        claudeSettings,
        JSON.stringify(
          { hooks: { Stop: [{ hooks: [{ type: "command", command: "/old/clone/adapters/claudecode/hooks/VoiceCompletion.hook.ts" }] }] } },
          null,
          2,
        ) + "\n",
      );

      writeExecutable(join(bin, "launchctl"), '#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n');
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      const bunDir = join(Bun.which("bun")!, "..");
      const result = await runInstall(["--adapter", "none"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain("WARN: Claude Code hook refresh failed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--list-installed prints each registered adapter id and changes nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-list-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      mkdirSync(bin, { recursive: true });
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "launchctl must not run" >&2\nexit 1\n`);
      const env = { HOME: home, PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`, JCODE_HOME: join(home, ".jcode") };

      mkdirSync(home, { recursive: true });
      const empty = await runInstall(["--list-installed"], env);
      expect(empty.exitCode).toBe(0);
      expect(empty.stdout).toBe("");
      expect(readdirSync(home)).toEqual([]);

      mkdirSync(join(home, ".claude"), { recursive: true });
      writeFileSync(join(home, ".claude/settings.json"), JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: "/clone/adapters/claudecode/hooks/VoiceGate.hook.ts" }] }] },
      }));
      mkdirSync(join(home, ".pi/agent"), { recursive: true });
      writeFileSync(join(home, ".pi/agent/settings.json"), JSON.stringify({ packages: ["/clone/adapters/pi"] }));
      mkdirSync(join(home, ".jcode"), { recursive: true });
      writeFileSync(join(home, ".jcode/config.toml"), `turn_end = "bun /clone/adapters/jcode/hook.ts"\n`);
      mkdirSync(join(home, ".omp/agent/extensions"), { recursive: true });
      symlinkSync("/clone/adapters/omp", join(home, ".omp/agent/extensions/ecko-voice"));
      writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { other: { command: "/x/server.ts" } } }));
      const before = readFileSync(join(home, ".claude/settings.json"), "utf8");

      const listed = await runInstall(["--list-installed"], env);
      expect(listed.exitCode).toBe(0);
      expect(listed.stdout.trim().split("\n")).toEqual(["claudecode", "jcode", "omp", "pi"]);
      expect(listed.stderr).not.toContain("launchctl must not run");
      expect(readFileSync(join(home, ".claude/settings.json"), "utf8")).toBe(before);
      expect(existsSync(join(home, "Library"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--check reports dead ecko-related paths across plist and host settings without mutating (#77)", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-check-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const launchAgents = join(home, "Library/LaunchAgents");
      const launchctlLog = join(root, "launchctl.log");
      mkdirSync(launchAgents, { recursive: true });
      mkdirSync(join(home, ".claude"), { recursive: true });
      mkdirSync(join(home, ".claude/commands"), { recursive: true });
      mkdirSync(join(home, ".pi/agent"), { recursive: true });
      mkdirSync(bin, { recursive: true });

      const plistPath = join(launchAgents, "com.ecko.plist");
      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/local/bin/bun</string>
        <string>run</string>
        <string>/dead/repo/core/server.ts</string>
    </array>
    <key>WorkingDirectory</key>
    <string>/dead/repo</string>
</dict>
</plist>
`;
      writeFileSync(plistPath, plist);
      const claudeSettings = join(home, ".claude/settings.json");
      const piSettings = join(home, ".pi/agent/settings.json");
      const claudeOriginal =
        JSON.stringify(
          {
            hooks: {
              PreToolUse: [
                {
                  matcher: "Bash",
                  hooks: [{ type: "command", command: "/old/clone/adapters/claudecode/hooks/VoiceGate.hook.ts" }],
                },
              ],
            },
          },
          null,
          2,
        ) + "\n";
      const piOriginal = JSON.stringify({ packages: ["/old/clone/adapters/pi"] }, null, 2) + "\n";
      writeFileSync(claudeSettings, claudeOriginal);
      symlinkSync("/old/clone/adapters/claudecode/commands/ecko-mute.md", join(home, ".claude/commands/ecko-mute.md"));
      symlinkSync("/old/clone/adapters/claudecode/commands/ecko-voice.md", join(home, ".claude/commands/ecko-voice.md"));
      writeFileSync(piSettings, piOriginal);

      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\necho "$@" >> ${JSON.stringify(launchctlLog)}\nexit 0\n`);
      const bunDir = join(Bun.which("bun")!, "..");
      const result = await runInstall(["--check"], {
        HOME: home,
        PATH: `${bin}:${bunDir}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      // Exit 3 = staleness detected, machine-checkable; the summary fires.
      expect(result.exitCode).toBe(3);
      expect(result.stderr).toContain("Stale paths found");
      // Dead repo paths in the plist are reported.
      expect(result.stdout).toContain("/dead/repo/core/server.ts");
      expect(result.stdout).toContain("/dead/repo");
      // BOTH host settings checks ran (a stale first check must not truncate the scan).
      expect(result.stdout).toContain("Checking Claude Code");
      expect(result.stdout).toContain("Checking Pi");
      expect(result.stdout).toContain("[\\] Adapter registration");
      expect(result.stdout).toContain("[\\] Slash commands");
      expect(result.stdout).toContain("[\\] LaunchAgent");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).toContain("would be updated");
      // Nothing was mutated and no service was touched.
      expect(readFileSync(plistPath, "utf8")).toBe(plist);
      expect(readFileSync(claudeSettings, "utf8")).toBe(claudeOriginal);
      expect(readlinkSync(join(home, ".claude/commands/ecko-mute.md"))).toContain("/old/clone/");
      expect(readlinkSync(join(home, ".claude/commands/ecko-voice.md"))).toContain("/old/clone/");
      expect(readFileSync(piSettings, "utf8")).toBe(piOriginal);
      expect(existsSync(launchctlLog)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("unloads and quarantines BOTH legacy LaunchAgents before loading com.ecko", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-migration-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const launchAgents = join(home, "Library/LaunchAgents");
      const launchctlLog = join(root, "launchctl.log");
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });
      mkdirSync(launchAgents, { recursive: true });
      // Both former labels exist on disk; the prior "Atlas" service is the one
      // actually loaded - the realistic reinstall-from-com.atlas.voicesystem case.
      writeFileSync(join(launchAgents, "com.pai.voice-server.plist"), "legacy-pai");
      writeFileSync(join(launchAgents, "com.atlas.voicesystem.plist"), "legacy-atlas");
      writeFileSync(join(state, "atlas-legacy-loaded"), "1");

      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
set -e
echo "$@" >> ${JSON.stringify(launchctlLog)}
case "$1" in
  list)
    [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko"
    [ -f ${JSON.stringify(join(state, "pai-legacy-loaded"))} ] && echo "222 0 com.pai.voice-server"
    [ -f ${JSON.stringify(join(state, "atlas-legacy-loaded"))} ] && echo "333 0 com.atlas.voicesystem"
    ;;
  unload)
    case "$2" in
      *com.pai.voice-server.plist) rm -f ${JSON.stringify(join(state, "pai-legacy-loaded"))} ;;
      *com.atlas.voicesystem.plist) rm -f ${JSON.stringify(join(state, "atlas-legacy-loaded"))} ;;
      *com.ecko.plist) rm -f ${JSON.stringify(join(state, "ecko-loaded"))} ;;
    esac
    ;;
  load)
    touch ${JSON.stringify(join(state, "ecko-loaded"))}
    ;;
esac
exit 0
`);

      const result = await runInstall(["--adapter", "none"], {
        HOME: home,
        PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin`,
      });

      expect(result.exitCode).toBe(0);
      // Both legacy plists are quarantined (renamed with a .migrated-<stamp> suffix).
      expect(existsSync(join(launchAgents, "com.pai.voice-server.plist"))).toBe(false);
      expect(readdirSync(launchAgents).some((name) => name.startsWith("com.pai.voice-server.plist.migrated-"))).toBe(true);
      expect(existsSync(join(launchAgents, "com.atlas.voicesystem.plist"))).toBe(false);
      expect(readdirSync(launchAgents).some((name) => name.startsWith("com.atlas.voicesystem.plist.migrated-"))).toBe(true);
      // The new neutral service plist is written and loaded.
      expect(existsSync(join(launchAgents, "com.ecko.plist"))).toBe(true);

      const log = readFileSync(launchctlLog, "utf8");
      // The loaded legacy (com.atlas.voicesystem) is unloaded before com.ecko loads.
      expect(log.indexOf("unload")).toBeGreaterThan(-1);
      expect(log.indexOf("load")).toBeGreaterThan(log.indexOf("unload"));

      // A closing summary names what moved, where it went, and that legacy services stay retired (#12).
      expect(result.stdout).toContain("Migrated com.pai.voice-server com.atlas.voicesystem onto com.ecko");
      expect(result.stdout).toContain(join(home, "Library/Logs/ecko.log"));
      expect(result.stdout).toMatch(/kept: +.*com\.atlas\.voicesystem\.plist\.migrated-/);
      expect(result.stdout).toContain("never reload a legacy service");
      expect(result.stdout).not.toMatch(/launchctl load|rollback:/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("migrates an Echo install: com.echo and com.echo.menu quarantined, config copied, state carried, old dir removed", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-echo-migration-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      const launchAgents = join(home, "Library/LaunchAgents");
      const oldSupport = join(home, "Library/Application Support/echo");
      const newSupport = join(home, "Library/Application Support/ecko");
      const launchctlLog = join(root, "launchctl.log");
      for (const dir of [bin, state, launchAgents, join(oldSupport, "payload/current/core"), join(oldSupport, "EchoMenu.app/Contents/MacOS"), join(home, ".config/echo")]) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(join(launchAgents, "com.echo.plist"), "legacy-echo");
      writeFileSync(join(launchAgents, "com.echo.menu.plist"), "legacy-echo-menu");
      writeFileSync(join(oldSupport, "mute.json"), '{"muted":true}');
      writeFileSync(join(oldSupport, "mode.json"), '{"mode":"sounds"}');
      writeFileSync(join(home, ".config/echo/config.json"), '{"ECHO_VOICE_TITLE":"Kept"}');
      writeFileSync(join(state, "echo-loaded"), "1");
      writeFileSync(join(state, "echo-menu-loaded"), "1");
      const built = join(root, "built");
      mkdirSync(built, { recursive: true });
      writeExecutable(join(built, "EckoMenu"), "#!/bin/bash\nexit 0\n");

      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "codesign"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "swift"), `#!/bin/bash\ncase "$*" in *--show-bin-path*) echo ${JSON.stringify(built)} ;; esac\nexit 0\n`);
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
echo "$@" >> ${JSON.stringify(launchctlLog)}
case "$1" in
  list)
    [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko"
    [ -f ${JSON.stringify(join(state, "echo-loaded"))} ] && echo "222 0 com.echo"
    [ -f ${JSON.stringify(join(state, "echo-menu-loaded"))} ] && echo "333 0 com.echo.menu"
    ;;
  unload)
    case "$2" in
      *com.echo.plist) rm -f ${JSON.stringify(join(state, "echo-loaded"))} ;;
      *com.echo.menu.plist) rm -f ${JSON.stringify(join(state, "echo-menu-loaded"))} ;;
    esac
    ;;
  bootout)
    case "$2" in */com.echo.menu) rm -f ${JSON.stringify(join(state, "echo-menu-loaded"))} ;; esac
    ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);

      const result = await runInstall(["--adapter", "none"], { HOME: home, PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin` });
      expect(result.exitCode).toBe(0);

      const agents = readdirSync(launchAgents);
      expect(agents).toContain("com.ecko.plist");
      expect(agents).toContain("com.ecko.menu.plist");
      expect(agents).not.toContain("com.echo.plist");
      expect(agents).not.toContain("com.echo.menu.plist");
      expect(agents.some((name) => name.startsWith("com.echo.plist.migrated-"))).toBe(true);
      expect(agents.some((name) => name.startsWith("com.echo.menu.plist.migrated-"))).toBe(true);

      expect(readFileSync(join(home, ".config/ecko/config.json"), "utf8")).toBe('{"ECHO_VOICE_TITLE":"Kept"}');
      expect(existsSync(join(home, ".config/echo/config.json"))).toBe(true);

      expect(readFileSync(join(newSupport, "mute.json"), "utf8")).toBe('{"muted":true}');
      expect(readFileSync(join(newSupport, "mode.json"), "utf8")).toBe('{"mode":"sounds"}');
      expect(existsSync(join(newSupport, "payload/current"))).toBe(true);
      expect(existsSync(join(newSupport, "Ecko.app/Contents/MacOS/EckoMenu"))).toBe(true);
      expect(existsSync(oldSupport)).toBe(false);

      const log = readFileSync(launchctlLog, "utf8");
      expect(log.indexOf("unload")).toBeLessThan(log.lastIndexOf("load "));
      expect(result.stdout).toContain("Migrated com.echo com.echo.menu onto com.ecko");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("a failed reload keeps the old Echo dir so nothing is lost", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-echo-unhealthy-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const oldSupport = join(home, "Library/Application Support/echo");
      mkdirSync(join(oldSupport, "payload"), { recursive: true });
      mkdirSync(bin, { recursive: true });
      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 7\n");
      writeExecutable(join(bin, "lsof"), "#!/bin/bash\nexit 1\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash\ncase "$1" in list) echo "111 0 com.ecko" ;; esac\nexit 0\n`);

      const result = await runInstall(["--adapter", "none"], { HOME: home, PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin` });
      expect(result.exitCode).toBe(1);
      expect(existsSync(join(oldSupport, "payload"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("an install with nothing to migrate succeeds and prints no migration summary", async () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-install-no-legacy-"));
    try {
      const home = join(root, "home");
      const bin = join(root, "bin");
      const state = join(root, "state");
      mkdirSync(home, { recursive: true });
      mkdirSync(bin, { recursive: true });
      mkdirSync(state, { recursive: true });
      writeExecutable(join(bin, "bun"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
      writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);
      const result = await runInstall(["--adapter", "none"], { HOME: home, PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin` });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain("Migrated");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, INSTALL_TIMEOUT_MS);

  test("--adapter pi fails when Pi does not list the adapter after install, and passes when it does", async () => {
    const piPath = realpathSync("adapters/pi");
    for (const [listed, expectedExit] of [["", 1], [`User packages:\n  ../adapters/pi\n    ${piPath}\n`, 0]] as const) {
      const root = mkdtempSync(join(tmpdir(), "ecko-install-pi-verify-"));
      try {
        const home = join(root, "home");
        const bin = join(root, "bin");
        const state = join(root, "state");
        mkdirSync(join(home, ".pi/agent"), { recursive: true });
        mkdirSync(bin, { recursive: true });
        mkdirSync(state, { recursive: true });
        writeFileSync(join(home, ".pi/agent/settings.json"), JSON.stringify({ packages: [] }));
        writeExecutable(join(bin, "bun"), `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
        writeExecutable(join(bin, "curl"), "#!/bin/bash\nexit 0\n");
        writeExecutable(join(bin, "sox"), "#!/bin/bash\nexit 0\n");
        writeExecutable(join(bin, "rec"), "#!/bin/bash\nexit 0\n");
        writeFileSync(join(root, "pi-list.txt"), listed);
        writeExecutable(join(bin, "pi"), `#!/bin/bash\n[ "$1" = list ] && cat ${JSON.stringify(join(root, "pi-list.txt"))}\nexit 0\n`);
        writeExecutable(join(bin, "launchctl"), `#!/bin/bash
case "$1" in
  list) [ -f ${JSON.stringify(join(state, "ecko-loaded"))} ] && echo "111 0 com.ecko" ;;
  load) touch ${JSON.stringify(join(state, "ecko-loaded"))} ;;
esac
exit 0
`);
        const result = await runInstall(["--adapter", "pi"], { HOME: home, PATH: `${bin}:/bin:/usr/bin:/usr/sbin:/sbin` });
        expect(result.exitCode).toBe(expectedExit);
        if (expectedExit === 1) expect(result.stderr).toContain("Pi does not list the Ecko adapter");
        else expect(result.stdout).toContain(`Pi lists the Ecko adapter: ${piPath}`);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  }, INSTALL_TIMEOUT_MS * 2);

  test("warns when run from a linked git worktree, not from a main checkout", () => {
    // A throwaway repo holding only scripts/: the warning fires before anything else.
    const root = mkdtempSync(join(tmpdir(), "ecko-install-worktree-"));
    try {
      const main = join(root, "main");
      const git = (cwd: string, ...args: string[]) =>
        Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
      mkdirSync(main);
      Bun.spawnSync(["cp", "-R", resolve("scripts"), join(main, "scripts")]);
      writeFileSync(join(main, "package.json"), '{"version":"0.0.0"}\n');
      git(main, "init", "-q");
      git(main, "add", "-A");
      git(main, "commit", "-qm", "init");
      git(main, "worktree", "add", "-q", "--detach", join(root, "wt"));

      const check = (repo: string) =>
        Bun.spawnSync(["/bin/bash", join(repo, "scripts/install.sh"), "--check"], {
          env: { HOME: join(root, "home"), PATH: "/bin:/usr/bin:/usr/sbin:/sbin", ECKO_SKIP_WORKSPACE_LINK: "1" },
          stdout: "pipe",
          stderr: "pipe",
        }).stderr.toString();
      expect(check(join(root, "wt"))).toContain("is a linked git worktree");
      expect(check(join(root, "wt"))).toContain(`Install from the main checkout: ${realpathSync(main)}`);
      expect(check(main)).not.toContain("linked git worktree");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
