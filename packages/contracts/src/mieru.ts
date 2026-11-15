import {mieruTrafficPatternSchema} from './mieru-pattern.ts';
import { z } from "zod";

export const mieruTransportSchema = z.enum(["tcp", "udp"]);
export const mieruUsernameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (value) =>
      new TextEncoder().encode(value).length <= 255 &&
      !/[\r\n\u0000]/.test(value),
  );
export const mieruPortRangeSchema = z
  .string()
  .regex(/^\d{1,5}-\d{1,5}$/)
  .refine((value) => {
    const [start, end] = value.split("-").map(Number);
    return start >= 1 && start <= end && end <= 65535;
  });
export const mieruClientFields = {
 traffic_pattern:mieruTrafficPatternSchema.optional(),
  transport: mieruTransportSchema.default("tcp"),
  port_range: mieruPortRangeSchema.optional(),
  multiplexing: z
    .enum([
      "MULTIPLEXING_OFF",
      "MULTIPLEXING_LOW",
      "MULTIPLEXING_MIDDLE",
      "MULTIPLEXING_HIGH",
    ])
    .optional(),
  handshake_mode: z
    .enum(["HANDSHAKE_STANDARD", "HANDSHAKE_NO_WAIT"])
    .optional(),
};

export function validMieruPort(value: {
  protocol: string;
  port?: number;
  port_range?: string;
}): boolean {
  return (
    value.protocol !== "mieru" ||
    value.port_range === undefined ||
    value.port === Number(value.port_range.split("-")[0])
  );
}
