import { z } from "zod";

/** Validate a compact port set without expanding ranges into thousands of entries. */
export function validPortSet(value: string): boolean {
  const ranges = value.split(",");
  // Mihomo supports at most 28 ranges in a client port set.
  if (ranges.length > 28) return false;
  return ranges.every((part) => {
    const match = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(part);
    if (!match) return false;
    const start = Number(match[1]),
      end = Number(match[2] ?? match[1]);
    return start >= 1 && end <= 65535 && start <= end;
  });
}
export const portSetSchema = z.string().min(1).max(4096).refine(validPortSet);
export const hysteriaPortFields = {
  ports: portSetSchema.describe("Public UDP ports or inclusive ranges, comma separated, at most 28 entries; externally forward managed ports to the node listener.").optional(),
  hop_interval: z.number().int().min(1).max(2147483647).optional(),
};
export function validHysteriaHopInterval(value: {
  protocol: string;
  hop_interval?: number;
}): boolean {
  return (
    value.protocol !== "hysteria2" ||
    value.hop_interval === undefined ||
    value.hop_interval >= 5
  );
}
