import { z } from "zod";
export const agentVersionHeader = "PalsProxy-Agent-Version";
export const releaseVersionSchema = z
  .string()
  .max(48)
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(preview|rc)\.(0|[1-9]\d*))?$/,
  );
