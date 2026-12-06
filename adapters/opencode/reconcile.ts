#!/usr/bin/env bun
/**
 * Idempotent reconcile-and-prune for the OpenCode adapter (#77). Ecko owns three
 * symlinks: `plugins/ecko-voice.ts` -> `plugin.ts` (voice), `commands/ecko-mute.md`
 * (mute), and `commands/ecko-mode.md` (mode). OpenCode also loads every `"plugin"` entry in
 * its global config, so an Ecko `plugin.ts` entry there is a duplicate
 * registration (every line spoken twice) and is pruned. Foreign occupants are
 * fatal; dead Ecko-spelled links are healed. `--check`: exit 3 = pending,
 * 0 = current, 2 = fatal.
 */

import { copyFileSync, existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSON5 } from "bun";
import {
  applyLegacySymlinkPrune,
  applyOwnedSymlink,
  legacyLinkLog,
  ownedLinkLog,
  planLegacySymlinkPrune,
  planOwnedSymlink,
} from "@ecko/shared/owned-symlink.ts";
import { openCodeGlobalConfigPaths, resolveOpenCodePluginsDir } from "./config-path.ts";

const CHECK_ONLY = process.argv.includes("--check");
const ADAPTER_DIR = dirname(fileURLToPath(import.meta.url));
const ECKO_PLUGIN_RE = /(^|\/)adapters\/opencode\/plugin\.ts$/;

function fatal(message: string): never {
  console.error(`FATAL: ${message}`);
  process.exit(2);
}

function commandsDir(): string {
  if (process.env.ECKO_OPENCODE_COMMANDS_DIR?.trim()) return process.env.ECKO_OPENCODE_COMMANDS_DIR.trim();
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return xdg ? join(xdg, "opencode", "commands") : join(homedir(), ".config", "opencode", "commands");
}

function sourceOf(relative: string): string {
  try {
    return realpathSync(join(ADAPTER_DIR, relative));
  } catch {
    fatal(`the OpenCode adapter file is missing at ${join(ADAPTER_DIR, relative)}`);
  }
}

function commandLink(filename: "ecko-mute.md" | "ecko-mode.md") {
  const rel = `adapters/opencode/commands/${filename}`;
  return {
    filename,
    plan: planOwnedSymlink({
      destination: join(commandsDir(), filename),
      source: sourceOf(`commands/${filename}`),
      isEckoSpelling: (target: string) => target === rel || target.endsWith(`/${rel}`),
      fatal,
    }),
  };
}

const links = [
  {
    filename: "ecko-voice.ts",
    plan: planOwnedSymlink({
      destination: join(resolveOpenCodePluginsDir(), "ecko-voice.ts"),
      source: sourceOf("plugin.ts"),
      isEckoSpelling: (target) => ECKO_PLUGIN_RE.test(target),
      fatal,
    }),
  },
  commandLink("ecko-mute.md"),
  commandLink("ecko-mode.md"),
];

// Pre-rename links: a leftover plugins/echo-voice.ts would load the plugin a second time.
const legacyLinks = [
  planLegacySymlinkPrune(join(resolveOpenCodePluginsDir(), "echo-voice.ts"), (target) => ECKO_PLUGIN_RE.test(target)),
  ...(["echo-mute.md", "echo-mode.md"] as const).map((filename) => {
    const rel = `adapters/opencode/commands/${filename}`;
    return planLegacySymlinkPrune(join(commandsDir(), filename), (target) => target === rel || target.endsWith(`/${rel}`));
  }),
].filter((plan) => plan !== null);

// Config `"plugin"` entries that load Ecko's plugin.ts: any clone, `file://` or bare
// path, and OpenCode's tuple form `[spec, options]`.
function eckoPluginSpec(entry: unknown): string | null {
  const spec = Array.isArray(entry) ? entry[0] : entry;
  return typeof spec === "string" && ECKO_PLUGIN_RE.test(spec.replace(/^file:\/\//, "")) ? spec : null;
}

// OpenCode merges config.json < opencode.json < opencode.jsonc and a later array
// replaces an earlier one, so the global plugin list is the highest-priority
// file's `plugin` key. Only that file can load Ecko twice; a shadowed entry is inert.
let configPath = "";
let configText: string | null = null;
let config: Record<string, unknown> | null = null;
let staleSpecs: string[] = [];
const configLog: string[] = [];
for (const candidate of openCodeGlobalConfigPaths().toReversed()) {
  if (!existsSync(candidate)) continue;
  const text = readFileSync(candidate, "utf8");
  // OpenCode treats an empty file as `{}`.
  if (!text.trim()) continue;
  let parsed: unknown;
  try {
    parsed = JSON5.parse(text);
  } catch (error) {
    // Not Ecko's file to repair: report it and keep going rather than block install.
    configLog.push(
      `! ${candidate} does not parse (${error instanceof Error ? error.message : String(error)}); duplicate-plugin check skipped for it`,
    );
    continue;
  }
  if (typeof parsed !== "object" || parsed === null || !("plugin" in parsed)) continue;
  configPath = candidate;
  configText = text;
  config = parsed as Record<string, unknown>;
  const plugins = Array.isArray(config.plugin) ? (config.plugin as unknown[]) : [];
  staleSpecs = plugins.map(eckoPluginSpec).filter((spec): spec is string => spec !== null);
  break;
}
if (staleSpecs.length > 0) {
  try {
    JSON.parse(configText!);
  } catch {
    // Rewriting JSONC would drop the operator's comments.
    fatal(
      `${configPath} lists Ecko's plugin (${staleSpecs.join(", ")}), which loads it twice next to `
        + `plugins/ecko-voice.ts. Remove that "plugin" entry by hand; Ecko will not rewrite a JSONC file.`,
    );
  }
}

const changed = links.some(({ plan }) => plan.kind !== "current") || staleSpecs.length > 0 || legacyLinks.length > 0;
const log = [
  ...links.map(({ plan, filename }) => ownedLinkLog(plan, filename)),
  ...legacyLinks.map((plan) => legacyLinkLog(plan)),
  ...configLog,
];
for (const spec of staleSpecs) log.push(`- ${configPath} "plugin" -= ${spec} (duplicate of ecko-voice.ts)`);

if (CHECK_ONLY) {
  log.push(
    changed
      ? "preflight passed - OpenCode registration would be updated"
      : "preflight passed - OpenCode registration already current",
  );
  console.log(log.join("\n"));
  process.exit(changed ? 3 : 0);
}

if (staleSpecs.length > 0) {
  // Write through a symlinked config (dotfiles) and keep a backup, as the Pi reconciler does.
  const realPath = realpathSync(configPath);
  const backup = `${realPath}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const temp = `${realPath}.tmp-${process.pid}`;
  copyFileSync(realPath, backup);
  config!.plugin = (config!.plugin as unknown[]).filter((entry) => eckoPluginSpec(entry) === null);
  writeFileSync(temp, JSON.stringify(config, null, 2) + "\n");
  renameSync(temp, realPath);
  log.push(`OpenCode config pruned (backup: ${backup})`);
}
// Prune first: if the config write fails, no new symlink sits beside the old entry.
for (const plan of legacyLinks) applyLegacySymlinkPrune(plan);
for (const { plan } of links) applyOwnedSymlink(plan);
log.push(`OpenCode registration ${changed ? "updated" : "already current"}`);
console.log(log.join("\n"));
