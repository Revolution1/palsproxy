import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, chmodSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { echNodeKeys } from "../../src/crypto/ech.ts";

test(
  "Worker ECH keys bind to Agent snapshots and real three-protocol encrypted handshakes",
  { timeout: 120000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "palsproxy-ech-material-"));
    chmodSync(directory, 0o700);
    try {
      const keys = await echNodeKeys({ public_name: "public.example.test" });
      const path = join(directory, "material.json");
      writeFileSync(path, JSON.stringify(keys), { mode: 0o600 });
      const output = execFileSync(
        "go",
        [
          "test",
          "-race",
          "./internal/core",
          "-run",
          "^TestECHKernelEncryptedHandshakeAndProxy$",
          "-count=1",
        ],
        {
          cwd: fileURLToPath(new URL("../../../agent/", import.meta.url)),
          env: { ...process.env, PALSPROXY_ECH_TEST_MATERIAL: path },
          encoding: "utf8",
          timeout: 110000,
        },
      );
      assert.match(output, /ok\s+palsproxy\/agent\/internal\/core/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
