import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import { manualNodeSchema, manualNodeEditSchema } from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";

for (const type of ["shadow-tls", "restls"] as const)
  test(
    type +
      " separates the plugin credential, round-trips and preserves faithful redaction",
    () => {
      const opts =
        type === "shadow-tls"
          ? "version=3"
          : "version-hint=tls13;restls-script=300?10<1,400~10";
      const uri = `ss://${btoa("aes-128-gcm:ss-secret")}@node.invalid:443?plugin=${encodeURIComponent(type + ";host=mask.invalid;password=plugin\\;secret\\=value;client-fingerprint=chrome;" + opts)}`;
      const node = parseSubscription(uri).nodes[0];
      assert.equal(node.protocol, "ss");
      if (node.protocol !== "ss") throw Error();
      assert.equal(node.plugin_password, "plugin;secret=value");
      const item = {
          source_id: crypto.randomUUID(),
          node_id: crypto.randomUUID(),
          node,
        },
        text = renderSubscription("clash-meta", [item]),
        proxy = parse(text).proxies[0];
      assert.equal(proxy["plugin-opts"].password, "plugin;secret=value");
      assert.equal(proxy["client-fingerprint"], "chrome");
      assert.deepEqual(
        { ...parseSubscription(text).nodes[0], name: node.name },
        node,
      );
      const preview = renderRedactedSubscription("clash-meta", [item]);
      for (const secret of [
        "ss-secret",
        "plugin;secret=value",
        "node.invalid",
        "mask.invalid",
      ])
        assert(!preview.includes(secret));
      assert.equal(parse(preview).proxies[0].plugin, type);
      const { password, plugin_password, ...safe } = node;
      assert(manualNodeEditSchema.safeParse(safe).success);
      assert(
        !manualNodeSchema.safeParse({ ...node, plugin_password: undefined })
          .success,
      );
      for (const target of ["sing-box", "surge"] as const)
        assert.throws(() => renderSubscription(target, [item]));
      for (const [key, value] of [
        ["skip-cert-verify", true],
        ["certificate", "arbitrary"],
        ["password", ""],
      ] as const) {
        const bad = parse(text);
        bad.proxies[0]["plugin-opts"][key] = value;
        assert.throws(() => parseSubscription(stringify(bad)));
      }
    },
  );
test("auth plugin metadata rejects wrong versions, unbounded rules and orphan credentials", () => {
  const base = {
    name: "SS",
    protocol: "ss",
    server: "node.invalid",
    port: 443,
    cipher: "aes-128-gcm",
    password: "ss",
    plugin_password: "plugin",
    plugin: { type: "restls", host: "mask.invalid" },
  };
  assert(manualNodeSchema.safeParse(base).success);
  for (const restls_script of [
    "javascript:alert(1)",
    "99999",
    "123<256",
    "10~20000",
    "",
  ])
    assert(
      !manualNodeSchema.safeParse({
        ...base,
        plugin: { ...base.plugin, restls_script },
      }).success,
    );
  assert(!manualNodeSchema.safeParse({ ...base, plugin: undefined }).success);
  assert(
    !manualNodeSchema.safeParse({
      ...base,
      plugin: { type: "obfs", mode: "http" },
    }).success,
  );
  for (const version of [0, 1, 4])
    assert(
      !manualNodeSchema.safeParse({
        ...base,
        plugin: { type: "shadow-tls", host: "mask.invalid", version },
      }).success,
    );
});

test(
  "official Mihomo accepts auth-plugin defaults and the supported fingerprint values",
  { skip: !process.env.PALSPROXY_MIHOMO_BIN },
  async (t) => {
    const { copyFile, mkdtemp, writeFile, rm } = await import("node:fs/promises"),
      { tmpdir } = await import("node:os"),
      { join } = await import("node:path"),
      { execFileSync } = await import("node:child_process");
    const dir = await mkdtemp(join(tmpdir(), "palsproxy-auth-plugin-check-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    // Avoid the client's first-run GeoIP download in an offline test directory.
    if (process.env.PALSPROXY_MIHOMO_MMDB)
      await copyFile(process.env.PALSPROXY_MIHOMO_MMDB, join(dir, "Country.mmdb"));
    for (const type of ["shadow-tls", "restls"] as const)
      for (const fingerprint of [
        undefined,
        "chrome",
        "firefox",
        "safari",
        "ios",
      ]) {
        const node = manualNodeSchema.parse({
          name: "Native check",
          protocol: "ss",
          server: "node.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-ss",
          plugin_password: "synthetic-plugin",
          plugin: {
            type,
            host: "mask.invalid",
            ...(fingerprint ? { client_fingerprint: fingerprint } : {}),
          },
        });
        const config = renderSubscription("clash-meta", [
            {
              source_id: crypto.randomUUID(),
              node_id: crypto.randomUUID(),
              node,
            },
          ]),
          path = join(dir, type + "-" + (fingerprint ?? "default") + ".yaml");
        await writeFile(path, config, { mode: 0o600 });
        execFileSync(
          process.env.PALSPROXY_MIHOMO_BIN!,
          ["-t", "-d", dir, "-f", path],
          { stdio: "pipe", timeout: 15000 },
        );
      }
  },
);
