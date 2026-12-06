import { afterEach, describe, expect, test } from "bun:test";
import { stubFetch } from "../fetch-stub.ts";
import { sendNotificationPayload } from "../../shared/notify-client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => { globalThis.fetch = originalFetch; });

describe("shared native-before-POST notification client", () => {
  test("adds the exact native marker only after a Herdr success", async () => {
    let payload: Record<string, unknown> | undefined;
    globalThis.fetch = stubFetch(async (_input, init) => {
      payload = JSON.parse(String(init?.body));
      return new Response("accepted", { status: 202 });
    });

    const result = await sendNotificationPayload(
      { endpoint: "http://ecko.test/notify", title: "Title" },
      { message: "Body", title: "Title", source: "pi" },
      undefined,
      { herdr: { show: async () => ({ shown: true }) } },
    );
    expect(result.status).toBe(202);
    expect(payload?.visual_delivery).toBe("native");
    expect(payload?.speak_mode).toBe("announce");
  });

  test("omits the marker when native delivery is unavailable and still POSTs", async () => {
    let payload: Record<string, unknown> | undefined;
    globalThis.fetch = stubFetch(async (_input, init) => {
      payload = JSON.parse(String(init?.body));
      return new Response("accepted", { status: 202 });
    });

    await sendNotificationPayload(
      { endpoint: "http://ecko.test/notify", title: "Title" },
      { message: "Body", title: "Title", source: "raw-compatible" },
      undefined,
      { env: {} },
    );
    expect(payload).toEqual({
      message: "Body",
      title: "Title",
      source: "raw-compatible",
      speak_mode: "announce",
    });
  });

  test("by default a supported terminal gets no bytes and the daemon banner stays", async () => {
    const bytes: string[] = [];
    let payload: Record<string, unknown> | undefined;
    globalThis.fetch = stubFetch(async (_input, init) => {
      payload = JSON.parse(String(init?.body));
      return new Response("accepted", { status: 202 });
    });

    const result = await sendNotificationPayload(
      { endpoint: "http://ecko.test/notify", title: "Title" },
      { message: "Body", title: "Title", source: "pi" },
      undefined,
      {
        writer: { isTTY: true, write: (value) => { bytes.push(value); } },
        env: { TERM_PROGRAM: "WezTerm", TERM_PROGRAM_VERSION: "1" },
      },
    );
    expect(result.status).toBe(202);
    expect(bytes).toEqual([]);
    expect(payload?.visual_delivery).toBeUndefined();
  });

  test("with terminal notifications on, the terminal replaces the banner: one notification", async () => {
    const bytes: string[] = [];
    let payload: Record<string, unknown> | undefined;
    globalThis.fetch = stubFetch(async (_input, init) => {
      payload = JSON.parse(String(init?.body));
      return new Response("accepted", { status: 202 });
    });

    const result = await sendNotificationPayload(
      { endpoint: "http://ecko.test/notify", title: "Title" },
      { message: "Body", title: "Title", source: "pi" },
      undefined,
      {
        writer: { isTTY: true, write: (value) => { bytes.push(value); } },
        env: { TERM_PROGRAM: "WezTerm", TERM_PROGRAM_VERSION: "1" },
        terminalNotifications: true,
      },
    );
    expect(result.visual?.status).toBe("shown");
    expect(bytes.length).toBe(1);
    expect(payload?.visual_delivery).toBe("native");
  });

  test("keeps an explicit think instead of detecting announce", async () => {
    let payload: Record<string, unknown> | undefined;
    globalThis.fetch = stubFetch(async (_input, init) => {
      payload = JSON.parse(String(init?.body));
      return new Response("accepted", { status: 202 });
    });

    await sendNotificationPayload(
      { endpoint: "http://ecko.test/notify", title: "Title" },
      { message: "insight: race in auth", title: "Title", source: "pi", speak_mode: "think" },
    );
    expect(payload?.speak_mode).toBe("think");
  });
});
