import { z } from "zod";

export const defaultDistributionPolicy = Object.freeze({ enabled: false, max_unique_ips: 5, window_seconds: 21600 });

export const distributionPolicySchema = z
  .object({
    enabled: z.boolean(),
    max_unique_ips: z.number().int().min(1).max(1000),
    window_seconds: z.number().int().min(300).max(604800),
  })
  .strict();
export type DistributionPolicy = z.infer<typeof distributionPolicySchema>;
