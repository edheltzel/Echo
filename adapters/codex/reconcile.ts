#!/usr/bin/env bun

/**
 * Idempotent reconcile for the Codex host adapter.
 *
 * Ecko owns bun '<repo>/adapters/codex/hook.ts' in the Codex hooks document
 * and ~/.codex/skills/ecko-mute/ (bash cli/ecko mute; not the bun hook).
 * Other hooks are preserved. --check: exit 0 current, 3 pending, 2 fatal.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyLegacySymlinkPrune,
  applyOwnedSymlink,
  legacyLinkLog,
  ownedLinkLog,
  planLegacySkillPrunes,
  planOwnedSymlink,
} from "@ecko/shared/owned-symlink.ts";

const CHECK_ONLY = process.argv.includes("--check");
const ADAPTER_DIR = dirname(fileURLToPath(import.meta.url));
const HOOK_ENTRY = join(ADAPTER_DIR, "hook.ts");
const MARKER = "adapters/codex/hook.ts";

function fatal(message: string): never {
  console.error(`FATAL: ${message}`);
  process.exit(2);
}

function shellQuote(path: string): string {
  return `'${path.replaceAll("'", `'\\''`)}'`;
}

function skillsDir(): string {
  const override = process.env.ECKO_CODEX_SKILLS_DIR?.trim();
  if (override) return override;
  if (process.env.ECKO_CODEX_HOOKS_FILE?.trim()) {
    return join(dirname(process.env.ECKO_CODEX_HOOKS_FILE.trim()), "skills");
  }
  return join(process.env.CODEX_HOME?.trim() || join(homedir(), ".codex"), "skills");
}

function resolveHooksFile(): string {
  if (process.env.ECKO_CODEX_HOOKS_FILE?.trim()) {
    return process.env.ECKO_CODEX_HOOKS_FILE.trim();
  }
  // Prefer project hooks when running from a repo that already has them.
  const project = join(process.cwd(), ".codex", "hooks.json");
  if (existsSync(project)) return project;
  const home = process.env.CODEX_HOME?.trim() || join(homedir(), ".codex");
  return join(home, "hooks.json");
}

function canonicalHookPath(): string {
  try {
    return realpathSync(HOOK_ENTRY);
  } catch {
    fatal(`the Codex hook entry is missing at ${HOOK_ENTRY}`);
  }
}

function isEckoCommand(command: unknown): boolean {
  return typeof command === "string" && command.includes(MARKER);
}

function eckoHook(command: string, timeout: number) {
  return {
    type: "command",
    command,
    timeout,
  };
}

function ensureEvent(
  hooksRoot: Record<string, any>,
  event: string,
  command: string,
  timeout: number,
): boolean {
  if (!Array.isArray(hooksRoot[event])) hooksRoot[event] = [];
  const groups = hooksRoot[event] as any[];
  // Find an existing Ecko command anywhere under this event.
  for (const group of groups) {
    const list = group?.hooks;
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      if (isEckoCommand(list[i]?.command)) {
        const desired = eckoHook(command, timeout);
        const same =
          list[i].type === desired.type
          && list[i].command === desired.command
          && list[i].timeout === desired.timeout;
        if (same) return false;
        list[i] = desired;
        return true;
      }
    }
  }
  // Append a new group with only the Ecko hook.
  groups.push({ hooks: [eckoHook(command, timeout)] });
  return true;
}

function pruneStaleEcko(hooksRoot: Record<string, any>, command: string): boolean {
  let changed = false;
  for (const event of Object.keys(hooksRoot)) {
    const groups = hooksRoot[event];
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (!Array.isArray(group?.hooks)) continue;
      const before = group.hooks.length;
      group.hooks = group.hooks.filter((h: any) => {
        if (!isEckoCommand(h?.command)) return true;
        return h.command === command;
      });
      if (group.hooks.length !== before) changed = true;
    }
    const filtered = groups.filter((g: any) => Array.isArray(g?.hooks) && g.hooks.length > 0);
    if (filtered.length !== groups.length) {
      hooksRoot[event] = filtered;
      changed = true;
    }
  }
  return changed;
}

const hooksFile = resolveHooksFile();
const canonical = canonicalHookPath();
const command = `bun ${shellQuote(canonical)}`;
const log: string[] = [];

let doc: { hooks?: Record<string, any> } = { hooks: {} };
if (existsSync(hooksFile)) {
  try {
    doc = JSON.parse(readFileSync(hooksFile, "utf8"));
  } catch {
    fatal(`${hooksFile} is not valid JSON`);
  }
}
if (!doc.hooks || typeof doc.hooks !== "object") doc.hooks = {};

const hooksRoot = doc.hooks as Record<string, any>;
let hooksChanged = false;
hooksChanged = ensureEvent(hooksRoot, "SessionStart", command, 10) || hooksChanged;
hooksChanged = ensureEvent(hooksRoot, "Stop", command, 30) || hooksChanged;
hooksChanged = pruneStaleEcko(hooksRoot, command) || hooksChanged;

const skillNames = ["ecko-mute", "ecko-mode"] as const;
const skills = skillNames.map((name) => {
  const sourceDir = join(ADAPTER_DIR, "skills", name);
  let source: string;
  try {
    source = realpathSync(sourceDir);
  } catch {
    fatal(`the Codex ${name} skill is missing at ${sourceDir}`);
  }
  const plan = planOwnedSymlink({
    destination: join(skillsDir(), name),
    source,
    isEckoSpelling: (target) => new RegExp(`(^|/)adapters/codex/skills/${name}/?$`).test(target),
    fatal,
  });
  log.push(ownedLinkLog(plan, `skills/${name}`));
  return plan;
});
const legacySkills = planLegacySkillPrunes(skillsDir(), "codex", skillNames);
for (const plan of legacySkills) log.push(legacyLinkLog(plan, `skills/${plan.destination.split("/").pop()}`));
const changed = hooksChanged || skills.some((plan) => plan.kind !== "current") || legacySkills.length > 0;

if (CHECK_ONLY) {
  if (changed) {
    console.log("pending: Codex Ecko hook/mute/mode registration needs update");
    process.exit(3);
  }
  console.log("✓ preflight passed - Codex hooks, mute skill, and mode skill already current");
  process.exit(0);
}

if (hooksChanged) {
  mkdirSync(dirname(hooksFile), { recursive: true });
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const tmp = `${hooksFile}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { mode: 0o644 });
  renameSync(tmp, hooksFile);
  console.log(`✓ Codex hooks updated → ${hooksFile}`);
} else {
  console.log("= Codex Ecko hooks already current");
}

for (const plan of skills) applyOwnedSymlink(plan);
for (const plan of legacySkills) applyLegacySymlinkPrune(plan);
for (const line of log) console.log(line);
