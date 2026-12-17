import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

test("real Workers runtime calls source and GitHub adapters without forwarding credentials on redirects", async (t) => {
  const bundle = await build({
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `
 import {SourceFetcher} from './source-fetch.ts';
 import {GithubAdapter} from './github.ts';
 export default {async fetch(request){
  const mode=new URL(request.url).pathname;
  try {
   if(mode.startsWith('/github')){
    const adapter=new GithubAdapter('fixture-client','fixture-secret','https://panel.example.invalid');
    const flow=await adapter.start();
    return Response.json(await adapter.identity(new URL(adapter.callback()+'?iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth&state='+flow.state+'&code='+mode.slice(1)),flow.state,flow.verifier));
   }
   const adapter=new SourceFetcher({});
   return Response.json({text:await adapter.fetch('https://upstream.example.invalid'+mode)});
  }catch(error){return Response.json({code:error.code},{status:error.status??500});}
 }};`,
    },
  });
  const calls: string[] = [];
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    outboundService: async (request: Request) => {
      calls.push(request.url);
      const url = new URL(request.url);
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      if (url.hostname === "upstream.example.invalid") {
        assert.equal(request.method, "GET");
        assert.equal(request.headers.has("Authorization"), false);
        if (url.pathname === "/redirect")
          return new Response(null, {
            status: 302,
            headers: { Location: "https://localhost/private" },
          });
        if (url.pathname === "/gzip")
          return new Response("synthetic compressed subscription", {
            headers: { "Content-Encoding": "gzip" },
          });
        return new Response("synthetic subscription");
      }
      if (request.url === "https://github.com/login/oauth/access_token") {
        const body = new URLSearchParams(await request.text());
        assert.ok(body.get("code_verifier"));
        assert.equal(body.get("client_secret"), "fixture-secret");
        return json({
          access_token: body.get("code"),
          token_type: "bearer",
          scope: "user:email",
        });
      }
      if (url.hostname === "api.github.com") {
        if (request.headers.get("Authorization") === "Bearer github-redirect")
          return new Response(null, {
            status: 302,
            headers: { Location: "https://escaped.example.invalid/secret" },
          });
        assert.equal(request.headers.get("Authorization"), "Bearer github");
        return json(
          url.pathname === "/user"
            ? { id: 12, login: "fixture-user" }
            : [
                {
                  email: "owner@example.invalid",
                  verified: true,
                  primary: true,
                },
              ],
        );
      }
      throw new Error("Unexpected outbound request");
    },
  });
  t.after(() => mf.dispose());
  assert.deepEqual(
    await (
      await mf.dispatchFetch("https://panel.example.invalid/source")
    ).json(),
    { text: "synthetic subscription" },
  );
  assert.deepEqual(
    await (
      await mf.dispatchFetch("https://panel.example.invalid/github")
    ).json(),
    { id: "12", email: "owner@example.invalid", name: "fixture-user" },
  );
  assert.deepEqual(
    await (await mf.dispatchFetch("https://panel.example.invalid/gzip")).json(),
    { text: "synthetic compressed subscription" },
  );
  const redirected = await mf.dispatchFetch(
    "https://panel.example.invalid/redirect",
  );
  assert.equal(redirected.status, 400);
  assert.deepEqual(await redirected.json(), { code: "source_url_blocked" });
  const badGithub = await mf.dispatchFetch(
    "https://panel.example.invalid/github-redirect",
  );
  assert.equal(badGithub.status, 401);
  assert.deepEqual(await badGithub.json(), { code: "github_login_failed" });
  assert.equal(
    calls.some((url) => url.includes("escaped")),
    false,
  );
});
