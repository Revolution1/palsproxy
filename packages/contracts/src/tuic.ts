import { z } from "zod";

export const tuicALPNSchema = z
  .array(z.string().regex(/^[\x21-\x7e]{1,255}$/))
  .max(16)
  .refine((values) => new Set(values).size === values.length);
export const tuicRelayModeSchema = z.enum(["native", "quic"]);
export const tuicCongestionSchema = z.enum(["cubic", "new_reno", "bbr"]);
