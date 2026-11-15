import type {
  certificateDeploymentSchema,
  certificateTaskSchema,
  z,
} from "@palsproxy/contracts";
export function certificateDeploymentState(
  task: z.infer<typeof certificateTaskSchema>,
  record: z.infer<typeof certificateDeploymentSchema>,
  now: number,
) {
  if (
    record.deployment &&
    (!record.deployment.selected || !record.deployment.configuration_current)
  )
    return "changed";
  if (record.loading.state === "loaded")
    return record.loading.valid_until &&
      Date.parse(record.loading.valid_until) > now
      ? "loaded"
      : "stale";
  if (record.loading.state === "stale") return "stale";
  if (record.deployment) return "waiting";
  if (!task.authorization_current || task.expires_at*1000<=now || task.state === "cancelled")
    return "blocked";
  return record.received_at !== null ? "received" : "preparing";
}
