#!/usr/bin/env bun

import { loadEckoEnvironment } from "@ecko/shared/ecko-env.ts";
import { startupGreeting } from "@ecko/shared/greeting.ts";
import { sendNotification } from "@ecko/shared/notify-client.ts";
import { extractVoiceLineFromText } from "@ecko/shared/voice-line.ts";
import { loadJcodeVoiceConfig, type JcodeVoiceConfig } from "./config.ts";

export interface JcodeHookEnvironment {
  JCODE_HOOK_EVENT?: string;
  JCODE_HOOK_SESSION_ID?: string;
  JCODE_HOOK_SESSION_KIND?: string;
  JCODE_HOOK_PARENT_SESSION_ID?: string;
  JCODE_HOOK_SOURCE?: string;
  JCODE_HOOK_STATUS?: string;
  JCODE_HOOK_LAST_ASSISTANT_TEXT?: string;
}

export type JcodeHookResult = "sent" | "skipped" | "failed";

function isChildSession(env: JcodeHookEnvironment): boolean {
  return Boolean(env.JCODE_HOOK_PARENT_SESSION_ID?.trim())
    || /^(child|subagent|agent)$/i.test(env.JCODE_HOOK_SESSION_KIND?.trim() ?? "");
}

export async function handleJcodeHookResult(
  env: JcodeHookEnvironment & Record<string, string | undefined> = process.env,
  config: JcodeVoiceConfig = loadJcodeVoiceConfig(loadEckoEnvironment()),
): Promise<JcodeHookResult> {
  let message: string | null = null;

  if (isChildSession(env)) return "skipped";

  if (env.JCODE_HOOK_EVENT === "turn_end") {
    if (!config.speakCompletions || env.JCODE_HOOK_STATUS !== "ok") return "skipped";
    message = extractVoiceLineFromText(
      env.JCODE_HOOK_LAST_ASSISTANT_TEXT ?? "",
      [config.personaName],
    );
  } else if (env.JCODE_HOOK_EVENT === "session_start") {
    if (!config.greetOnSessionStart || env.JCODE_HOOK_SOURCE !== "create") return "skipped";
    message = startupGreeting("jcode");
  }

  if (!message) return "skipped";

  const slot = env.JCODE_HOOK_EVENT === "turn_end" ? "done" : undefined;
  try {
    const result = await sendNotification(config, message, "jcode", env.JCODE_HOOK_SESSION_ID, undefined, undefined, slot);
    if (!result.ok) {
      console.error(`[ecko/jcode] notify failed with HTTP ${result.status}`);
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error(`[ecko/jcode] notify request failed: ${error instanceof Error ? error.message : String(error)}`);
    return "failed";
  }
}

export async function handleJcodeHook(
  env: JcodeHookEnvironment & Record<string, string | undefined> = process.env,
  config: JcodeVoiceConfig = loadJcodeVoiceConfig(loadEckoEnvironment()),
): Promise<boolean> {
  return (await handleJcodeHookResult(env, config)) === "sent";
}

if (import.meta.main) {
  const result = await handleJcodeHookResult();
  process.exit(result === "failed" ? 1 : 0);
}
