import {
  CircleHelp,
  KeyRound,
  Pause,
  Radio,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { machineConnectionState } from "@palsproxy/contracts";
import { StatusBadge, type StatusTone } from "../../components/status-badge";
import type { machineSetupState } from "./setup-model";

type SetupState =
  ReturnType<typeof machineSetupState> | "stopped" | "waitingStop";
type Connection = ReturnType<typeof machineConnectionState>;
export type Notice = "heartbeat.failed" | "heartbeat.checking";

const tones = {
  pending: "warning",
  revoked: "error",
  failed: "error",
  waiting: "warning",
  stale: "warning",
  applying: "info",
  diagnostic: "warning",
  reported: "success",
  stopped: "secondary",
  waitingStop: "info",
  idle: "secondary",
  connected: "success",
  unknown: "warning",
  "heartbeat.failed": "warning",
  "heartbeat.checking": "info",
} satisfies Record<SetupState | "idle" | Connection | Notice, StatusTone>;

const icons: Partial<Record<keyof typeof tones, LucideIcon>> = {
  pending: KeyRound,
  diagnostic: Radio,
  stopped: Pause,
  idle: Pause,
  unknown: CircleHelp,
};

export function MachineStatusBadge({
  state,
  label,
}: {
  state: keyof typeof tones;
  label: string;
}) {
  return (
    <StatusBadge tone={tones[state]} icon={icons[state]} className="self-start">
      {label}
    </StatusBadge>
  );
}

export function ConnectionBadge({ state }: { state: Connection | Notice }) {
  const { t } = useTranslation();
  return (
    <MachineStatusBadge
      state={state}
      label={t(state.startsWith("heartbeat.") ? state : "machines." + state)}
    />
  );
}

export function SetupStateBadge({ state }: { state: SetupState }) {
  const { t } = useTranslation();
  const key =
    state === "stopped" || state === "waitingStop"
      ? "nodeState." + state
      : "machineSetup.states." + state;
  return <MachineStatusBadge state={state} label={t(key)} />;
}
