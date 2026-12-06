/**
 * The public docs: which Markdown files in the Ecko repository the site publishes,
 * the URL each one gets under /docs/, and its place in the sidebar.
 *
 * The files stay the single source; the site reads them at build time.
 * Anything not listed here (plans, handoffs, design docs, AGENTS.md and other
 * agent instructions) is never published.
 */
export const repoUrl = "https://github.com/edheltzel/Ecko";
/** Branch the site links to for files it doesn't publish (the released docs). */
export const repoBranch = "master";
/** Branch "Edit page" opens; contributions go to dev, not master. */
export const editBranch = "dev";
/** The repository root, relative to the site root (site/). */
export const repoDir = "..";
/** Where the collection is served; matches src/pages/docs/[...slug].astro. */
export const docsBase = "/docs";

export interface Page {
  /** Path from the repository root. */
  file: string;
  /** Entry id; the page is served at /docs/<id>/ ("index" is /docs/). */
  id: string;
  /** Sidebar label. */
  label: string;
  /** Meta description and page lede, about 150 characters. */
  description: string;
}

export const groups: { label: string; pages: Page[] }[] = [
  {
    label: "Start here",
    pages: [
      {
        file: "README.md",
        id: "index",
        label: "Overview",
        description:
          "Ecko is a local macOS daemon that speaks a short line when a coding agent finishes its turn or needs you. Any host that can POST JSON can use it.",
      },
      {
        file: "docs/getting-started.md",
        id: "getting-started",
        label: "Hear your first notification",
        description:
          "Install Ecko on your Mac and hear your first spoken notification: set up the local daemon, start it at login, and send it a test message.",
      },
      {
        file: "docs/install-human.md",
        id: "install",
        label: "Install and wire a host",
        description:
          "Wire Ecko into Claude Code, Pi, oh-my-pi and other agent hosts once the daemon speaks, so every finished turn is announced out loud.",
      },
      {
        file: "docs/install-agent.md",
        id: "install/agent",
        label: "Install with an agent",
        description:
          "An install checklist for coding agents: each step runs one command and asserts the expected result before the next one starts.",
      },
    ],
  },
  {
    label: "Features",
    pages: [
      {
        file: "docs/what-ecko-does.md",
        id: "notifications",
        label: "Notifications (text-to-speech)",
        description:
          "When Ecko speaks, when it stays quiet, and how it tells you an agent is waiting on you. Local completion audio for coding agents on macOS.",
      },
      {
        file: "docs/converse.md",
        id: "speech-to-text",
        label: "Voice ask (speech-to-text)",
        description:
          "Voice ask lets an agent ask you one question out loud and get your spoken answer back as text, transcribed on your Mac with no cloud step.",
      },
      {
        file: "docs/mute-dashboard.md",
        id: "mute-dashboard",
        label: "Mute, menu bar, and dashboard",
        description:
          "Mute or snooze Ecko for the whole machine, switch banners and audio feedback, and control it all from the menu bar app or the local dashboard.",
      },
      {
        file: "docs/voices.md",
        id: "voices",
        label: "Voices",
        description:
          "Customize Ecko's voices: the default voice, named personas and ElevenLabs, how a voice_id resolves, and how to debug the wrong voice.",
      },
    ],
  },
  {
    label: "Reference",
    pages: [
      {
        file: "docs/configuration.md",
        id: "configuration",
        label: "Settings and data",
        description:
          "Every Ecko setting in ~/.config/ecko/config.json: canonical key names, the JSON schema, and where Ecko keeps its data.",
      },
      {
        file: "docs/adapters.md",
        id: "adapters",
        label: "Hosts and adapters",
        description:
          "Adapters connect agent hosts to Ecko: out-of-process plugins that turn host lifecycle events into POST /notify calls to the local daemon.",
      },
      {
        file: "docs/http-api.md",
        id: "http-api",
        label: "HTTP API",
        description:
          "Ecko's local HTTP API on localhost:3246: the /notify request shape, its responses, and the opt-in routes that voice ask uses.",
      },
      {
        file: "docs/operations.md",
        id: "operations",
        label: "Operations",
        description:
          "Run Ecko day to day: start, stop, restart, status, logs, health checks, updates, and recovery after moving the repository.",
      },
      {
        file: "docs/dependencies.md",
        id: "dependencies",
        label: "Dependencies",
        description:
          "What Ecko needs and what is optional: the voice server core, the host adapters, and the text-to-speech providers.",
      },
      {
        file: "docs/providers-observability.md",
        id: "providers",
        label: "Voice providers and privacy",
        description:
          "How Ecko's text-to-speech providers are gated for network egress, and the structured log that shows why a voice was or was not used.",
      },
      {
        file: "docs/reliability.md",
        id: "reliability",
        label: "Reliability",
        description:
          "Ecko's provider circuit breaker: how a failing text-to-speech provider is skipped for a cooldown and retested before it is used again.",
      },
      {
        file: "SECURITY.md",
        id: "security",
        label: "Security model",
        description:
          "Ecko's security model: a local-only daemon, its trust boundary, its network egress posture, and how API keys and other secrets are handled.",
      },
      {
        file: "docs/development.md",
        id: "development",
        label: "Development",
        description:
          "How to work on Ecko itself: prerequisites, the dev branch, and the workflow for changing the daemon and its adapters.",
      },
    ],
  },
];

export const pages = groups.flatMap((group) => group.pages);

/** The URL a page is served at. */
export const pageUrl = (page: Page) => (page.id === "index" ? `${docsBase}/` : `${docsBase}/${page.id}/`);

/** The site URL for a published file, by its path from the repository root. */
export const urlForFile = (file: string) => {
  const page = pages.find((p) => p.file === file);
  return page ? pageUrl(page) : undefined;
};
