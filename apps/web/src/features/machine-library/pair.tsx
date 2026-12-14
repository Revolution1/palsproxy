import { bundledAgent, installCommand } from "./install-command";
import { AgentCapacityNotice } from "./capacity";
import { siteDateTimeFormat } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import { useMachineClock } from "./clock";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  machineEnrollmentIssuedSchema,
  type Machine,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";

export function PairMachine({
  machine,
  onIssued,
  close,
}: {
  machine: Machine;
  onIssued: (expires: number) => void;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const now = useMachineClock();
  const [expired, setExpired] = useState(false);
  const request = useRef({
    key: crypto.randomUUID(),
    revision: machine.revision,
  });
  const [copied, setCopied] = useState<"command" | "token" | null>(null),
    [copyFailed, setCopyFailed] = useState(false);
  const mutation = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: () =>
      api(
        "/api/v1/machines/" + machine.id + "/enrollment",
        machineEnrollmentIssuedSchema,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "If-Match": `"${request.current.revision}"`,
            "Idempotency-Key": request.current.key,
          },
          body: "{}",
        },
      ),
    onSuccess: (result) => {
      onIssued(result.expires_at);
      void client.invalidateQueries({
        queryKey: ["circle"],
        predicate: ({queryKey}) => {
          const path = String(queryKey[2]).split("?")[0];
          return path === "/machines" || path === "/machines/"+machine.id ||
            path === "/machines/capacity" || path === "/activity" || path === "/admin/audit";
        },
      });
    },
  });
  const result = mutation.data;
  const quick = bundledAgent && location.protocol === "https:";
  const command = quick && result ? installCommand(location.origin, machine.id, result.token) : "";
  async function copy(kind: "command" | "token") {
    if (!result || machine.enrollment_state !== "pending") return;
    if (Date.now() >= result.expires_at * 1000) {
      setExpired(true);
      reset();
      return;
    }
    try {
      await navigator.clipboard.writeText(kind === "command" ? command : result.token);
      setCopied(kind);
      setCopyFailed(false);
    } catch {
      setCopied(null);
      setCopyFailed(true);
    }
  }
  const elapsed = !!result && now >= result.expires_at * 1000;
  const stopped = machine.enrollment_state !== "pending";
  const reset = mutation.reset;
  useEffect(() => {
    if (elapsed) {
      setExpired(true);
      reset();
    } else if (stopped && result) {
      reset();
    }
  }, [elapsed, stopped, result, reset]);
  return (
    <Modal
      open
      title={t("machines.pairTitle", { name: machine.name })}
      description={t("machines.pairHint")}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <AgentCapacityNotice />
      <Feedback error={mutation.error} pending={mutation.isPending} />
      {stopped ? (
        <p role="status">
          {t(
            machine.enrollment_state === "paired"
              ? "machines.pairComplete"
              : "machines.pairRevoked",
          )}
        </p>
      ) : expired || elapsed ? (
        <p role="status">{t("machines.pairExpired")}</p>
      ) : !result ? (
        <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
          {t("machines.issue")}
        </Button>
      ) : (
        <div className="space-y-4">
          <p>
            {t("machines.expires", {
              time: siteDateTimeFormat(i18n.language, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(result.expires_at * 1000),
            })}
          </p>
          <Label htmlFor="machine-pair-token">
            {t(quick ? "machines.installCommand" : "machines.token")}
          </Label>
          {quick ? (
            <Textarea
              id="machine-pair-token"
              className="font-mono break-all bg-muted text-xs md:text-xs"
              readOnly
              spellCheck={false}
              value={command}
              onFocus={(event) => event.currentTarget.select()}
            />
          ) : (
            <Input id="machine-pair-token" type="password" readOnly value={result.token} autoComplete="off" />
          )}
          <div className="flex flex-wrap gap-2">
            {quick && (
              <Button onClick={() => copy("command")}>
                {t(
                  copied === "command"
                    ? "machines.copied"
                    : "machines.copyInstall",
                )}
              </Button>
            )}
            <Button variant="outline" onClick={() => copy("token")}>
              {t(copied === "token" ? "machines.copied" : "machines.copyToken")}
            </Button>
          </div>
          {quick && <p className="text-sm">{t("machines.installWarning")}</p>}
          {copyFailed && <p role="alert">{t("machines.copyFailed")}</p>}
          {!quick && (
            <>
              <p className="text-sm">{t("machines.pairSteps")}</p>
              <pre className="rounded-md bg-muted p-3 text-xs overflow-x-auto">
                <code>
                  {
                    "palsproxy-agent enroll --identity-dir /var/lib/palsproxy/identity"
                  }
                </code>
              </pre>
              <p className="text-sm text-muted-foreground">
                {t("machines.localPair")}
              </p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
