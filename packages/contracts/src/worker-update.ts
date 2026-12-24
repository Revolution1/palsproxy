import { z } from "zod";
import {
  recommendationsURL,
  recommendedDeployment,
  samePair,
  type Recommendations,
} from "./recommendations.ts";
import { upgradePlanSchema, type UpgradeSource } from "./site-upgrade.ts";

// Keep the existing recommendation catalogue readable by older installers.
export const workerUpdateURL = recommendationsURL.replace(
  "pp.recommended.json",
  "pp.worker-update.json",
);
export const workerVersionSchema = z.uuid();
export const workerTaskSchema = z.strictObject({
  id: z.uuid(),
  plan: upgradePlanSchema,
});
const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const workerUpdateSchema = z.strictObject({
  source: sha,
  target: sha,
  sha256: sha,
});
export function workerApproval(
  data: Recommendations,
  source: UpgradeSource,
  input: unknown,
) {
  const approval = workerUpdateSchema.safeParse(input).data;
  const target = recommendedDeployment(data);
  if (
    !target ||
    !approval ||
    approval.source !== source.deployment_sha256 ||
    approval.target !== target.deployment_sha256 ||
    target.panel.commit === source.panel.commit ||
    !samePair({ ...source, agent: target.agent }, source) ||
    !target.site_upgrade_from?.some((p) => samePair(p, source)) ||
    !data.deployments.some(
      (d) =>
        !d.withdrawn &&
        d.deployment_sha256 === approval.source &&
        d.deployment_commit === source.tool_commit &&
        samePair(d, source),
    )
  )
    return null;
  return approval;
}
export function updateName(target: { deployment_sha256: string }) {
  return "palsproxy-" + target.deployment_sha256 + "-worker.gz";
}
