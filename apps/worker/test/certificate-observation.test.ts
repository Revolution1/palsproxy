import test from "node:test";
import assert from "node:assert/strict";
import {
  agentPresenceSchema,
  certificateObservationSchema,
} from "@palsproxy/contracts";
test("certificate observations are metadata only, typed trust and validity bound to sample", () => {
  const certificate = {
    fingerprint_sha256: "a".repeat(64),
    server_name: "example.invalid",
    not_before: "2026-11-02T00:00:00Z",
    not_after: "2026-11-03T00:00:00Z",
    trust_store: "local",
  };
  const report = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    applied_revision: 1,
    sampled_at: "2026-11-02T01:00:00Z",
    coverage: "core_excludes_loopback",
    nodes: [
      { node_id: crypto.randomUUID(), revision: 1, members: [], certificate },
    ],
  };
  assert(agentPresenceSchema.safeParse(report).success);
  for (const invalid of [
    { ...certificate, private_key: "secret" },
    { ...certificate, trust_store: "public" },
    { ...certificate, reload_state: "renewed" },
    { ...certificate, fingerprint_sha256: "bad" },
    { ...certificate, not_after: certificate.not_before },
  ])
    assert(!certificateObservationSchema.safeParse(invalid).success);
  assert(
    !agentPresenceSchema.safeParse({
      ...report,
      sampled_at: "2026-11-01T00:00:00Z",
    }).success,
  );
  assert(
    !agentPresenceSchema.safeParse({
      ...report,
      sampled_at: "2026-11-04T00:00:00Z",
    }).success,
  );
});
