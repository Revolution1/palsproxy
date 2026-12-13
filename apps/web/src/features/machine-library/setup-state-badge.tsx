import {
  CircleAlert,
  CircleCheck,
  Clock3,
  KeyRound,
  Pause,
  Radio,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "../../components/ui/badge";
import type { machineSetupState } from "./setup-model";

type SetupState =
  ReturnType<typeof machineSetupState> | "stopped" | "waitingStop";
const presentation = {
  pending: [KeyRound, "warning"],
  revoked: [CircleAlert, "destructive"],
  failed: [CircleAlert, "destructive"],
  waiting: [Clock3, "warning"],
  stale: [Clock3, "warning"],
  applying: [Clock3, "info"],
  diagnostic: [Radio, "warning"],
  reported: [CircleCheck, "success"],
  stopped: [Pause, "secondary"],
  waitingStop: [Clock3, "warning"],
} as const;

export function SetupStateBadge({ state }: { state: SetupState }) {
  const { t } = useTranslation();
  const [Icon, variant] = presentation[state];
  const key =
    state === "stopped" || state === "waitingStop"
      ? "nodeState." + state
      : "machineSetup.states." + state;
  return (
    <Badge variant={variant} className="self-start">
      <Icon aria-hidden />
      {t(key)}
    </Badge>
  );
}
