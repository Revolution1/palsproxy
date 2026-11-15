import { z } from "zod";
/** Presence enables sing-mux; omission disables it. Shared by source and managed settings. */
export const multiplexOptionsSchema = z
  .object({
    protocol: z.enum(["yamux", "smux", "h2mux"]).default("yamux"),
    max_connections: z.number().int().min(1).max(32).optional(),
    padding: z.boolean().default(false),
    brutal: z
      .object({
        up_mbps: z.number().int().min(1).max(1000000),
        down_mbps: z.number().int().min(1).max(1000000),
      })
      .strict()
      .optional(),
  })
  .strict();
export type MultiplexOptions = z.infer<typeof multiplexOptionsSchema>;
