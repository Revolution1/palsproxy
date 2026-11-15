import {
  agentPresenceSchema,
  presenceState,
  type Machine,
} from "@palsproxy/contracts";
// Current observation only. Receiving or selecting a certificate is not loading it.
export function certificateLoading(
  input: {
    machine: Pick<
      Machine,
      "enrollment_state" | "heartbeat" | "desired_revision" | "last_received_at"
    >;
    payload: unknown;
    request: string;
    node: string;
    revision: number;
    csr: string | null;
    fingerprint: string | null;
    selected: boolean;
    configurationCurrent: boolean;
  },
  now = Date.now(),
) {
  const unavailable = {
    state: "unavailable" as const,
    sampled_at: null,
    valid_until: null,
  };
  if (!input.selected || !input.configurationCurrent) return unavailable;
  const parsed = agentPresenceSchema.safeParse(input.payload);
  if (!parsed.success) return unavailable;
  const snapshot = parsed.data;
  const certificate = snapshot.nodes.find(
    (n) => n.node_id === input.node && n.revision === input.revision,
  )?.certificate;
  if (
    !certificate ||
    certificate.reload_state !== "loaded" ||
    certificate.issued_request?.request_id !== input.request ||
    certificate.issued_request.csr_sha256 !== input.csr ||
    certificate.fingerprint_sha256 !== input.fingerprint
  )
    return unavailable;
  const freshness = presenceState(input.machine, snapshot, now);
  if (freshness === "unavailable") return unavailable;
  const until = Math.min(
    Date.parse(snapshot.sampled_at) + 90000,
    Date.parse(input.machine.last_received_at!) + 90000,
    Date.parse(certificate.not_after),
  );
  return {
    state:
      freshness === "current" && now < until
        ? ("loaded" as const)
        : ("stale" as const),
    sampled_at: snapshot.sampled_at,
    valid_until: new Date(until).toISOString(),
  };
}
