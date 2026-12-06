import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EckoVoiceCommand, ScaffoldContext } from "./persona-scaffold.ts";

// Host-neutral `/ecko-mute` and `/ecko-mode`. Both stay in `cli/ecko` → scripts.
// Harnesses spawn bash on that CLI via node:child_process (Pi has no Bun global).
// No second TS path. No POST from the harness.

export const DEFAULT_ECKO_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "cli", "ecko");

export type MuteRunResult = { exitCode: number; stdout: string; stderr: string };
export type MuteRunner = (cliPath: string, muteArgs: string[]) => Promise<MuteRunResult>;
export type EckoCliRunner = (cliPath: string, subcommand: string, args: string[]) => Promise<MuteRunResult>;

function tokenize(args: string): string[] {
  return args.trim().split(/\s+/).filter((t) => t.length > 0);
}

export function parseMuteArgs(args: string): string[] {
  const tokens = tokenize(args);
  return tokens.length === 0 ? ["toggle"] : tokens;
}

function readText(stream: NodeJS.ReadableStream | null): Promise<string> {
  if (!stream) return Promise.resolve("");
  const chunks: Buffer[] = [];
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  stream.on("data", (chunk: Buffer | string) => {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  });
  stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  stream.on("error", reject);
  return promise;
}

export function runEckoCli(cliPath: string, subcommand: string, args: string[]): Promise<MuteRunResult> {
  const child = spawn("/bin/bash", [cliPath, subcommand, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  const { promise, resolve, reject } = Promise.withResolvers<MuteRunResult>();
  const closed = Promise.withResolvers<number>();
  child.on("error", reject);
  child.on("close", (code) => closed.resolve(code ?? 1));
  Promise.all([readText(child.stdout), readText(child.stderr), closed.promise]).then(
    ([stdout, stderr, exitCode]) => resolve({ exitCode, stdout, stderr }),
    reject,
  );
  return promise;
}

export function runEckoMute(cliPath: string, muteArgs: string[]): Promise<MuteRunResult> {
  return runEckoCli(cliPath, "mute", muteArgs);
}

function cliCommand(
  subcommand: string,
  description: string,
  argv: (args: string) => string[],
  invoke: (args: string[]) => Promise<MuteRunResult>,
): EckoVoiceCommand {
  return {
    description,
    handler: async (args: string, ctx: ScaffoldContext) => {
      try {
        const result = await invoke(argv(args));
        const text = result.stdout.trim() || result.stderr.trim() || `ecko ${subcommand} exited ${result.exitCode}`;
        ctx.ui.notify(text, result.exitCode === 0 ? "info" : "error");
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`ecko ${subcommand} failed: ${reason}`, "error");
      }
    },
  };
}

export function createEckoMuteCommand(opts?: { cliPath?: string; run?: MuteRunner }): EckoVoiceCommand {
  const cliPath = opts?.cliPath ?? DEFAULT_ECKO_CLI;
  const run = opts?.run ?? runEckoMute;
  return cliCommand(
    "mute",
    "Mute Ecko audio for every session on this machine (on/off/toggle/status/duration)",
    parseMuteArgs,
    (args) => run(cliPath, args),
  );
}

export function createEckoModeCommand(opts?: { cliPath?: string; run?: EckoCliRunner }): EckoVoiceCommand {
  const cliPath = opts?.cliPath ?? DEFAULT_ECKO_CLI;
  const run = opts?.run ?? runEckoCli;
  return cliCommand(
    "mode",
    "Switch Ecko between speech, sounds, and silent for every session on this machine (speech/sounds/silent/status)",
    tokenize,
    (args) => run(cliPath, "mode", args),
  );
}
