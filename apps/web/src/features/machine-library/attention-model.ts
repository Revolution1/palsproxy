import {
  usesManagedTLS,
  certificateAttentionReason,
} from "@palsproxy/contracts";
import { machineInventoryState } from "./inventory-model.ts";
import type {
  Machine,
  nodesResponseSchema,
  machineCertificatesSchema,
  z,
} from "@palsproxy/contracts";
import { machineSetupState } from "./setup-model.ts";
import { nodePauseAcknowledged } from "./node-state-model.ts";
type Nodes = z.infer<typeof nodesResponseSchema>;
type Certificates = z.infer<typeof machineCertificatesSchema>;
export type MachineAttentionItem = {
  id: string;
  name: string;
  reason: string;
  path: string;
};

export function machineControlAttention(
  machine: Machine,
  now: number,
): MachineAttentionItem | null {
  const state = machineInventoryState(machine, now);
  if (state === "reported" || state === "idle") return null;
  return {
    id: machine.id,
    name: machine.name,
    reason: state,
    path:
      "/machines/" +
      machine.id +
      (state === "pending" || state === "revoked"
        ? "?tab=settings"
        : "?tab=overview&setup=1"),
  };
}

// Summarizes observed problems, never infers proxy health from control reports.
export function machineAttention(
  machine: Machine,
  nodes: Nodes,
  certificates: Certificates,
  now: number,
): MachineAttentionItem[] {
  const current = {
    ...machine,
    desired_revision: nodes.desired_revision,
    node_counts: {
      current: nodes.items.length,
      paused: nodes.items.filter((node) => node.paused).length,
      archived: machine.node_counts?.archived ?? 0,
    },
  };
  const state = machineSetupState(current, now);
  const items: MachineAttentionItem[] = [];
  const root = `/machines/${machine.id}`;
  const control = machineControlAttention(current, now);
  if (control) items.push(control);
  for (const node of nodes.items) {
    const path = `${root}/nodes/${node.node_id}`;
    if (node.paused) {
      if (!nodePauseAcknowledged(current, now))
        items.push({
          id: node.node_id,
          name: node.name,
          reason: "pausePending",
          path,
        });
      continue;
    }
    // A stale or unapplied machine report cannot support per-node certificate conclusions.
    if (state !== "reported" || !usesManagedTLS(node.settings)) continue;
    const item = certificates.items.find(
      (c) => c.node_id === node.node_id && c.revision === node.revision,
    );
    const age = now - Date.parse(certificates.sampled_at ?? "");
    const fresh =
      certificates.observation_state === "current" &&
      item?.observation_state === "current" &&
      Number.isFinite(age) &&
      age >= 0 &&
      age <= 90000 &&
      Date.parse(certificates.valid_until ?? "") > now;
    const classification =
      fresh && item?.certificate
        ? certificateAttentionReason(item.certificate, now)
        : "unknown";
    const reasons = {
      unknown: "certificateUnknown",
      not_yet_valid: "certificateFuture",
      expired: "certificateExpired",
      retained: "certificateRetained",
      expiring: "certificateExpiring",
    };
    const reason = classification ? reasons[classification] : undefined;
    if (reason)
      items.push({
        id: node.node_id,
        name: node.name,
        reason,
        path: path + "?tab=connection",
      });
  }
  return items;
}
