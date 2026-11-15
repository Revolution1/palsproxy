import { z } from "zod";
export const MANAGED_MAX_LISTEN_PORTS = 64;
export const managedPortRangeFields = {
  listen_port_end: z.number().int().min(1).max(65535).optional(),
  server_port_end: z.number().int().min(1).max(65535).optional(),
};
export function usesMemberPorts(value: {
  protocol: string;
  cipher?: string;
}): boolean {
  return (
    value.protocol === "shadowsocks" &&
    value.cipher === "2022-blake3-chacha20-poly1305"
  );
}
export function managedMemberCapacity(value: {
  protocol: string;
  cipher?: string;
  port: number;
  listen_port_end?: number;
}): number | null {
  return usesMemberPorts(value)
    ? (value.listen_port_end ?? value.port) - value.port + 1
    : null;
}
export function validManagedPortRanges(value: {
  protocol: string;
  cipher?: string;
  port: number;
  server_port: number;
  listen_port_end?: number;
  server_port_end?: number;
}): boolean {
  if (value.protocol !== "mieru" && !usesMemberPorts(value))
    return (
      value.listen_port_end === undefined && value.server_port_end === undefined
    );
  const listening = (value.listen_port_end ?? value.port) - value.port,
    published =
      (value.server_port_end ?? value.server_port) - value.server_port;
  return (
    listening >= 0 &&
    listening < MANAGED_MAX_LISTEN_PORTS &&
    listening === published
  );
}
/** Desired authorization can exceed physical slots; pending identities carry no credentials. */
export function nodeDesiredMemberIds(value: {
  members: readonly { member_id: string }[];
  pending_member_ids?: readonly string[];
}): string[] {
  return [
    ...value.members.map((m) => m.member_id),
    ...(value.pending_member_ids ?? []),
  ].sort();
}
