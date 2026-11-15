import test from "node:test";
import assert from "node:assert/strict";
import {
  certificateProgress,
  type CertificateProgressFacts,
} from "../src/domain/certificate-progress.ts";
import type { certificateDeploymentSchema, z } from "@palsproxy/contracts";
const facts: CertificateProgressFacts = {
  task_state: "csr_ready",
  authorization_current: true,
  order_state: null,
  txt_state: null,
  challenge_state: null,
  issuance_state: null,
};
const deployment = {
  received_at: null,
  deployment: null,
  loading: { state: "unavailable", sampled_at: null, valid_until: null },
} as z.infer<typeof certificateDeploymentSchema>;
test("progress separates unresolved side effects, failed cleanup, receipt and fresh loading", () => {
  assert.equal(certificateProgress(facts, deployment).phase, "preparing");
  const unknown = certificateProgress(
    { ...facts, order_state: "submitted", authorization_current: false },
    deployment,
  );
  assert.equal(unknown.phase, "blocked");
  assert.equal(unknown.unresolved_external, true);
  assert.equal(unknown.attention, "authorization_changed");
  const pending = {
    ...facts,
    order_state: "order_known",
    txt_state: "present",
    challenge_state: "accepted",
  };
  assert.equal(
    certificateProgress(pending, deployment).phase,
    "validating_domain",
  );
  const failed = certificateProgress(
    { ...pending, challenge_state: "authorization_failed" },
    deployment,
  );
  assert.equal(failed.phase, "failed");
  assert.equal(failed.attention, "dns_cleanup_required");
  assert.equal(
    certificateProgress(
      {
        ...pending,
        challenge_state: "authorization_failed",
        txt_state: "cleaned",
      },
      deployment,
    ).cleanup,
    "confirmed",
  );
  assert.equal(
    certificateProgress(
      { ...pending, challenge_state: "authorization_valid" },
      deployment,
    ).phase,
    "issuing",
  );
  assert.equal(
    certificateProgress({ ...pending, issuance_state: "issued" }, deployment)
      .phase,
    "awaiting_receipt",
  );
  const received = { ...deployment, received_at: 1 };
  assert.equal(
    certificateProgress({ ...facts, issuance_state: "issued" }, received).phase,
    "ready_to_deploy",
  );
  const selected = {
    ...received,
    deployment: {
      selected: true,
      configuration_current: true,
      desired_revision: 2,
      created_at: 1,
    },
  };
  assert.equal(certificateProgress(facts, selected).phase, "awaiting_loading");
  assert.equal(
    certificateProgress(
      { ...facts, authorization_current: false },
      { ...selected, loading: { ...deployment.loading, state: "loaded" } },
    ).phase,
    "loaded",
  );
  assert.equal(
    certificateProgress(facts, {
      ...selected,
      loading: { ...deployment.loading, state: "stale" },
    }).phase,
    "stale",
  );
  assert.equal(
    certificateProgress(facts, {
      ...selected,
      deployment: { ...selected.deployment, configuration_current: false },
    }).phase,
    "configuration_changed",
  );
  assert.equal(
    certificateProgress({ ...facts, task_state: "cancelled" }, received).phase,
    "cancelled",
  );
});
