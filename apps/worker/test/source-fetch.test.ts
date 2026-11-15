import test from "node:test";
import assert from "node:assert/strict";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import type { Bindings } from "../src/types.ts";
const env = {} as Bindings;
const start = "https://source.example.invalid/sub?token=synthetic";

test("native fetch follows same-origin redirects then permanently drops supplied headers across origins", async () => {
  const calls: { url: string; auth: string | null; agent: string | null }[] =
    [];
  const mock: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(url),
      auth: headers.get("Authorization"),
      agent: headers.get("User-Agent"),
    });
    const locations = ["/next", "https://other.example.invalid/back", start];
    return calls.length <= 3
      ? new Response(null, {
          status: 302,
          headers: { Location: locations[calls.length - 1] },
        })
      : new Response("trojan://synthetic@node.example.invalid:443#Node");
  };
  const supplied = {
    Authorization: "Bearer synthetic",
    "User-Agent": "Custom",
  };
  const text = await new SourceFetcher(env, mock).fetch(start, supplied);
  assert.ok(text.startsWith("trojan://"));
  assert.deepEqual(
    calls.map((c) => c.auth),
    ["Bearer synthetic", "Bearer synthetic", null, null],
  );
  assert.deepEqual(
    calls.map((c) => c.agent),
    ["Custom", "Custom", "PalsProxy/0.1", "PalsProxy/0.1"],
  );
  assert.equal(supplied.Authorization, "Bearer synthetic");
});
test("native URL and header checks reject before fetching, including redirect targets", async () => {
  let calls = 0;
  const mock: typeof fetch = async () => {
    calls++;
    return new Response(null, {
      status: 302,
      headers: { Location: "https://[::1]/secret" },
    });
  };
  for (const url of [
    "http://source.example.invalid/",
    "https://localhost/",
    "https://127.1/",
    "https://0x7f000001/",
    "https://[::1]/",
    "https://user:secret@source.example.invalid/",
    "https://host.internal/",
    "https://source.example.invalid/#secret",
  ])
    await assert.rejects(() => new SourceFetcher(env, mock).fetch(url), {
      code: "source_url_blocked",
    });
  await assert.rejects(
    () =>
      new SourceFetcher(env, mock).fetch(start, { Cookie: "private" } as never),
    { code: "source_headers_invalid" },
  );
  assert.equal(calls, 0);
  await assert.rejects(() => new SourceFetcher(env, mock).fetch(start), {
    code: "source_url_blocked",
  });
  assert.equal(calls, 1);
});
test("native fetch bounds redirects, UTF-8 and streamed output", async () => {
  let calls = 0;
  const loop: typeof fetch = async () => {
    calls++;
    return new Response(null, { status: 302, headers: { Location: start } });
  };
  await assert.rejects(() => new SourceFetcher(env, loop).fetch(start), {
    code: "source_redirect_limit",
  });
  assert.equal(calls, 4);
  for (const value of [new Uint8Array([255]), new Uint8Array()])
    await assert.rejects(
      () =>
        new SourceFetcher(env, async () => new Response(value)).fetch(start),
      { code: "source_invalid_content" },
    );
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      c.enqueue(new Uint8Array(600000));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    () => new SourceFetcher(env, async () => new Response(body)).fetch(start),
    { code: "source_response_too_large" },
  );
  assert.equal(cancelled, true);
});
test("native fetch deadline aborts an unfinished upstream request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const mock: typeof fetch = async (_url, init) =>
    new Promise((_resolve, reject) =>
      init!.signal!.addEventListener(
        "abort",
        () => reject(new Error("private timeout")),
        { once: true },
      ),
    );
  const pending = new SourceFetcher(env, mock).fetch(start);
  const rejected = assert.rejects(() => pending, {
    code: "source_fetch_timeout",
  });
  t.mock.timers.tick(12001);
  await rejected;
});
