process.env.PORT = "0";

import { afterEach, expect, setSystemTime, test } from "bun:test";

const { server, rateLimitBucketCount } = await import("../../core/server.ts");
const PORT = server.port;

afterEach(() => setSystemTime());

test("expired rate-limit buckets are dropped instead of piling up per caller", async () => {
  const start = Date.now();
  setSystemTime(start);
  for (let i = 0; i < 40; i++) {
    await fetch(`http://localhost:${PORT}/voices`, { headers: { "x-forwarded-for": `bucket-prune-${i}` } });
  }
  expect(rateLimitBucketCount()).toBeGreaterThanOrEqual(40);
  setSystemTime(start + 2 * 60_000 + 1);
  await fetch(`http://localhost:${PORT}/voices`, { headers: { "x-forwarded-for": "bucket-prune-late" } });
  expect(rateLimitBucketCount()).toBe(1);
});
