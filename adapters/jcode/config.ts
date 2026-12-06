import { resolveNotifyUrl } from "@ecko/shared/daemon-endpoints.ts";
import { booleanEnv } from "@ecko/shared/persona.ts";

export interface JcodeVoiceConfig {
  endpoint: string;
  title: string;
  personaName: string;
  voiceId?: string;
  voiceEnabled: boolean;
  greetOnSessionStart: boolean;
  speakCompletions: boolean;
}

export function loadJcodeVoiceConfig(
  env: Record<string, string | undefined> = process.env,
): JcodeVoiceConfig {
  return {
    endpoint: resolveNotifyUrl(env),
    title: env.ECKO_VOICE_TITLE ?? "Jcode Notification",
    personaName: env.ECKO_VOICE_PERSONA_NAME ?? "Jcode",
    voiceId: env.ECKO_VOICE_ID,
    voiceEnabled: booleanEnv(env.ECKO_VOICE_ENABLED, true),
    // Root create sessions greet. Resume/attach and child sessions stay silent.
    greetOnSessionStart: booleanEnv(env.ECKO_VOICE_GREET_ON_START, true),
    speakCompletions: booleanEnv(env.ECKO_VOICE_SPEAK_COMPLETIONS, true),
  };
}

