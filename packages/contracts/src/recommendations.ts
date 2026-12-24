import { z } from "zod";
import { newer, releaseVersionSchema } from "./release.ts";

export const recommendationsURL =
  "https://raw.githubusercontent.com/Revolution1/palsproxy/main/pp.recommended.json";
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const component = z.strictObject({
  version: releaseVersionSchema.refine((v) => !v.includes("-")),
  commit,
});
export const pair = z.strictObject({ panel: component, agent: component });
export type VersionPair = z.infer<typeof pair>;
export function samePair(a: VersionPair, b: VersionPair) {
  return (
    a.panel.version === b.panel.version &&
    a.panel.commit === b.panel.commit &&
    a.agent.version === b.agent.version &&
    a.agent.commit === b.agent.commit
  );
}

const entry = pair
  .extend({
    deployment_commit: commit,
    deployment_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    from: pair,
    verified_from: z.array(pair),
    // Explicitly rehearsed, backward-compatible site upgrades only.
    site_upgrade_from: z.array(pair).nonempty().optional(),
    // Additional evidence is independent of ordinary upgrade approval.
    automatic_patch_from: z.array(pair).nonempty().optional(),
    browser_install_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    withdrawn: z
      .strictObject({
        "zh-CN": z.string().trim().min(1).max(500),
        en: z.string().trim().min(1).max(500),
      })
      .optional(),
  })
  .refine((target) => {
    const { from, agent, panel } = target;
    const panelUpdate =
      newer(panel.version, from.panel.version) &&
      samePair({ ...target, panel: from.panel }, from);
    const agentUpdate =
      newer(agent.version, from.agent.version) &&
      samePair({ ...target, agent: from.agent }, from);
    return (
      (panelUpdate || agentUpdate) &&
      (!target.browser_install_sha256 || !target.withdrawn) &&
      (!target.automatic_patch_from ||
        (panelUpdate &&
          target.automatic_patch_from.every(
            (source) =>
              source.panel.version.split(".").slice(0, 2).join(".") ===
                panel.version.split(".").slice(0, 2).join(".") &&
              target.site_upgrade_from?.some((v) => samePair(v, source)),
          ))) &&
      (!target.site_upgrade_from ||
        (!target.withdrawn &&
          target.site_upgrade_from.every((source) =>
            [from, ...target.verified_from].some((v) => samePair(v, source)),
          ))) &&
      target.verified_from.every(
        (source) =>
          panelUpdate &&
          source.agent.version === agent.version &&
          source.agent.commit === agent.commit &&
          newer(from.panel.version, source.panel.version),
      )
    );
  }, "Expected a single forward component change and earlier verified panel origins");
export type RecommendedDeployment = z.infer<typeof entry>;
export const recommendationsSchema = z
  .strictObject({
    schema: z.literal(1),
    recommended: commit.nullable(),
    deployments: z.array(entry),
  })
  .refine(
    ({ deployments, recommended }) =>
      new Set(deployments.map((d) => d.deployment_commit)).size ===
        deployments.length &&
      new Set(deployments.map((d) => d.deployment_sha256)).size ===
        deployments.length &&
      (recommended === null ||
        deployments.some(
          (d) => d.deployment_commit === recommended && !d.withdrawn,
        )),
    "Invalid recommendation or duplicate deployment",
  );
export type Recommendations = z.infer<typeof recommendationsSchema>;
export function recommendedDeployment(data: Recommendations) {
  return data.deployments.find(
    (d) => d.deployment_commit === data.recommended && !d.withdrawn,
  );
}
export function canUpgrade(
  current: VersionPair,
  target: VersionPair & { from: VersionPair },
  record?: RecommendedDeployment,
) {
  if (
    record &&
    (record.withdrawn ||
      !samePair(target, record) ||
      !samePair(target.from, record.from))
  )
    return false;
  return (
    samePair(current, target) ||
    samePair(current, target.from) ||
    !!record?.verified_from.some((pair) => samePair(current, pair))
  );
}
