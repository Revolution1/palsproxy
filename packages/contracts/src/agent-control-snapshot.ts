import { z } from "zod";
import { agentConfigurationSchema } from "./node-configs.ts";
export const agentTaskHintsSchema = z
  .object({
    certificate_requests: z.boolean(),
    issued_certificates: z.boolean(),
  })
  .strict();
export const agentControlSnapshotSchema = z
  .object({
    configuration: agentConfigurationSchema,
    tasks: agentTaskHintsSchema,
  })
  .strict();
