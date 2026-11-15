import test from "node:test";
import assert from "node:assert/strict";
import { echNodeKeys } from "../src/crypto/ech.ts";

test("ECH identity retains complete keys, rotates on name or re-enable and fails closed on corrupt retained material", async () => {
  const settings = { public_name: "public.example.test" };
  const keys = await echNodeKeys(settings);
  assert.ok(keys.ech_server_keys && keys.ech_config_list);
  assert.notEqual(keys.ech_server_keys, keys.ech_config_list);
  assert.deepEqual(await echNodeKeys(settings, { settings, keys }), keys);
  assert.deepEqual(await echNodeKeys(undefined, { settings, keys }), {});
  assert.notEqual(
    (await echNodeKeys(settings)).ech_server_keys,
    keys.ech_server_keys,
  );
  assert.notEqual(
    (
      await echNodeKeys(
        { public_name: "other.example.test" },
        { settings, keys },
      )
    ).ech_server_keys,
    keys.ech_server_keys,
  );
  const raw = Uint8Array.from(atob(keys.ech_server_keys), (c) =>
    c.charCodeAt(0),
  );
  raw[5]! ^= 0x40;
  const corrupt = {
    ...keys,
    ech_server_keys: btoa(String.fromCharCode(...raw)),
  };
  await assert.rejects(
    echNodeKeys(settings, { settings, keys: corrupt }),
    (error) =>
      error instanceof Error &&
      error.message === "ECH configuration unavailable",
  );
  await assert.rejects(
    echNodeKeys(settings, {
      settings,
      keys: { ...keys, ech_config_list: keys.ech_config_list + "\n" },
    }),
  );
  for (const public_name of [
    "127.0.0.1",
    "UPPER.example.test",
    "bad/name.test",
    "-bad.example.test",
    "single",
    "",
  ])
    await assert.rejects(echNodeKeys({ public_name }));
});
