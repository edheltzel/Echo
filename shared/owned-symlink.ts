import { lstatSync, mkdirSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export type OwnedLinkKind = "current" | "create" | "replace";
export type OwnedLinkPlan = {
  destination: string;
  source: string;
  kind: OwnedLinkKind;
  target?: string;
};

/** Plan an Ecko-owned symlink. Foreign occupants are fatal; dead Ecko-spelled links are replaced. */
export function planOwnedSymlink(opts: {
  destination: string;
  source: string;
  isEckoSpelling: (target: string) => boolean;
  fatal: (message: string) => never;
}): OwnedLinkPlan {
  const { destination, source, isEckoSpelling, fatal } = opts;
  let stat: ReturnType<typeof lstatSync> | null = null;
  try {
    stat = lstatSync(destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      fatal(`could not inspect ${destination}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (stat === null) return { destination, source, kind: "create" };
  if (!stat.isSymbolicLink()) {
    fatal(`${destination} exists but is not an Ecko-owned symlink. Ecko will not overwrite it.`);
  }

  const target = readlinkSync(destination);
  let real: string | null = null;
  try {
    real = realpathSync(resolve(dirname(destination), target));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      fatal(`could not resolve ${destination}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (real === source) return { destination, source, kind: "current", target };
  if (isEckoSpelling(target)) return { destination, source, kind: "replace", target };
  return fatal(`${destination} points to ${target}, which is not an Ecko registration. Ecko will not overwrite it.`);
}

export function applyOwnedSymlink(plan: OwnedLinkPlan): void {
  if (plan.kind === "current") return;
  mkdirSync(dirname(plan.destination), { recursive: true });
  if (plan.kind === "replace") rmSync(plan.destination);
  symlinkSync(plan.source, plan.destination);
}

export function ownedLinkLog(plan: OwnedLinkPlan, filename: string): string {
  if (plan.kind === "current") return `= ${filename} already current -> ${plan.source}`;
  if (plan.kind === "replace") return `~ ${filename} ${plan.target} -> ${plan.source}`;
  return `+ ${filename} -> ${plan.source}`;
}

export type LegacyLinkPlan = { destination: string; target: string };

/** Plan removal of a pre-rename Echo symlink. Only a symlink whose target has the legacy spelling is ours to remove. */
export function planLegacySymlinkPrune(
  destination: string,
  isLegacySpelling: (target: string) => boolean,
): LegacyLinkPlan | null {
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(destination);
  } catch {
    return null;
  }
  if (!stat.isSymbolicLink()) return null;
  const target = readlinkSync(destination);
  return isLegacySpelling(target) ? { destination, target } : null;
}

export function applyLegacySymlinkPrune(plan: LegacyLinkPlan | null): void {
  if (plan !== null) rmSync(plan.destination);
}

export function legacyLinkLog(plan: LegacyLinkPlan, label: string = basename(plan.destination)): string {
  return `- ${label} -> ${plan.target} (pre-rename Echo registration)`;
}

/** Pre-rename echo-* skill links for each ecko-* skill a host reconciler owns. */
export function planLegacySkillPrunes(skillsDir: string, host: string, names: readonly string[]): LegacyLinkPlan[] {
  return names.flatMap((name) => {
    const legacy = name.replace(/^ecko-/, "echo-");
    const spelling = new RegExp(`(^|/)adapters/${host}/skills/${legacy}/?$`);
    const plan = planLegacySymlinkPrune(join(skillsDir, legacy), (target) => spelling.test(target));
    return plan === null ? [] : [plan];
  });
}
