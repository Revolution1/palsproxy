import { z } from "zod";

const legacy = /^[A-Za-z0-9_.-]{1,128}$/;
const segment = /^[A-Za-z0-9_.~-]{1,128}$/;
/** A source holds a client method path; a server may additionally name TunMulti. */
export function validGRPCService(value: string, server = false): boolean {
  if (legacy.test(value)) return true;
  if (value.length > 2048 || !value.startsWith("/")) return false;
  const parts = value.slice(1).split("/");
  if (parts.length < 2) return false;
  const methods = parts.pop()!.split("|");
  if (
    methods.length > (server ? 2 : 1) ||
    methods.some((v) => !segment.test(v) || v === "." || v === "..")
  )
    return false;
  if (methods.length === 2 && methods[0] === methods[1]) return false;
  return parts.every((v) => segment.test(v) && v !== "." && v !== "..");
}
export const grpcServiceNameSchema = z
  .string()
  .max(2048)
  .refine((v) => validGRPCService(v, true));
export const grpcClientServiceNameSchema = z
  .string()
  .max(2048)
  .refine((v) => validGRPCService(v));
/** Remove the server-only multi-message alias from a managed client projection. */
export function grpcClientServiceName(value: string | undefined): string {
  return (value ?? "GunService").split("|")[0]!;
}
