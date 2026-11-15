import test from "node:test";
import assert from "node:assert/strict";
import { certificateDeploymentState } from "../src/features/machine-library/certificate-deployment-state.ts";
test("deployment badges expire without refetch and do not confuse receipt with loading", () => {
  const now = Date.now();
  const task = {
    authorization_current: true,
    state: "csr_ready",
    expires_at: Math.floor(now / 1000) + 60,
  } as Parameters<typeof certificateDeploymentState>[0];
  const record = {
    received_at: 1,
    deployment: null,
    loading: { state: "unavailable", sampled_at: null, valid_until: null },
  } as Parameters<typeof certificateDeploymentState>[1];
  assert.equal(certificateDeploymentState(task, record, now), "received");
  assert.equal(
    certificateDeploymentState(task, { ...record, received_at: null }, now),
    "preparing",
  );
  assert.equal(
    certificateDeploymentState({ ...task, expires_at: 1 }, record, now),
    "blocked",
  );
  const selected = {
    ...record,
    deployment: {
      desired_revision: 2,
      created_at: 1,
      selected: true,
      configuration_current: true,
    },
  };
  assert.equal(certificateDeploymentState(task, selected, now), "waiting");
  const loaded = {
    ...selected,
    loading: {
      state: "loaded" as const,
      sampled_at: new Date(now).toISOString(),
      valid_until: new Date(now + 1000).toISOString(),
    },
  };
  assert.equal(certificateDeploymentState(task, loaded, now), "loaded");
  assert.equal(certificateDeploymentState(task, loaded, now + 1000), "stale");
  assert.equal(
    certificateDeploymentState(
      task,
      {
        ...loaded,
        deployment: { ...loaded.deployment, configuration_current: false },
      },
      now,
    ),
    "changed",
  );
});
