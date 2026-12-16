import { machineConnectionState, type Machine } from "@palsproxy/contracts";

export function machineSetupState(machine: Machine, now: number) {
  if (machine.enrollment_state !== "paired") return machine.enrollment_state;
  const connection = machineConnectionState(machine, now);
  if (connection === "stale") return "stale";
  const beat = machine.heartbeat;
  if (connection !== "connected" || !beat) return "waiting";
  const age = now - Date.parse(beat.sampled_at);
  if (!Number.isFinite(age) || age < 0 || age > 90_000) return "stale";
  if (beat.core_state === "failed") return "failed";
  if (beat.core_state === "not_configured") return "diagnostic";
  if (beat.applied_revision !== machine.desired_revision) return "applying";
  return beat.core_state === "running" ? "reported" : "waiting";
}
export function managedSetupConfig(machineId: string) {
  return {
    machine_id: machineId,
    identity_dir: "/var/lib/palsproxy/identity",
    usage_dir: "/var/lib/palsproxy/usage",
    issued_certificate_ca: "system",
    certificate_dir: "/var/lib/palsproxy/certificates",
    certificates: {
      main: { certificate: "fullchain.pem", private_key: "privkey.pem" },
    },
  };
}
