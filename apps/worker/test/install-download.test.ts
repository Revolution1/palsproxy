import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import app from "../src/index.ts";
import { pairingCode } from "../src/services/pairing-code.ts";

const origin = "https://pp.example.test:8443";

for (const kind of ["egress", "agent"] as const) {
  test(`${kind} installer accepts one code and derives the site and device`, async () => {
    const template = await readFile(new URL(`../../../tools/install-${kind}.sh`, import.meta.url), "utf8");
    const script = template.replace(/@(AMD64|ARM64)@/g, "0".repeat(64));
    let assetUrl = "";
    const response = await app.request(`${origin}/api/install/${kind}.sh?ignored=yes`, {}, {
      APP_ORIGIN: origin,
      ASSETS: { fetch: async (request: Request) => {
        assetUrl = request.url;
        return new Response(script);
      } },
    });
    assert.equal(assetUrl, `${origin}/downloads/${kind}/install.sh`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.text();
    // Exercise the actual shell bootstrap, stopping before any installation.
    const installer = script.slice(script.indexOf("set +x\n") + "set +x\n".length);
    assert.ok(body.endsWith(installer));
    const input = body.slice(0, -installer.length) + 'printf "%s\\n" "$@"\n';
    const id = "fbffffff-ffff-4fff-bfff-ffffffffffff";
    const code = pairingCode(kind, id);
    const shell = kind === "agent" ? "bash" : "sh";
    const run = spawnSync(shell, ["-s", "--", code], { input, encoding: "utf8" });
    assert.equal(run.status, 0);
    assert.ok(run.stdout === `${origin}\n${id}\n${code}\n`);
  });
}

test("installer rejects another origin, shell metacharacters and missing builds", async () => {
  const path = "/api/install/egress.sh";
  const invalid = "https://pp'.example.test";
  for (const [site, configured] of [["https://other.example.test", origin], [invalid, invalid]]) {
    const response = await app.request(site + path, {}, {
      APP_ORIGIN: configured,
      ASSETS: { fetch: async () => new Response("#!/bin/sh\nset +x\n") },
    });
    assert.equal(response.status, 503);
  }
  for (const body of ["<!doctype html>", "#!/bin/sh\nset +x\ndigest=@AMD64@"]) {
    const response = await app.request(origin + path, {}, {
      APP_ORIGIN: origin,
      ASSETS: { fetch: async () => new Response(body) },
    });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "");
  }
});
