import { Alert, AlertDescription } from "../../components/ui/alert";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodeDNSExpectationSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback, queryAccessDenied } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { Modal } from "../../components/ui/common";
import { useMachineClock } from "./clock";
import { useUnsavedChanges } from "../../components/unsaved-changes";
type Expectation = z.infer<typeof nodeDNSExpectationSchema>;
export function DNSExpectation({
  machineId,
  nodeId,
  revision,
}: {
  machineId: string;
  nodeId: string;
  revision: number;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery(
      `/machines/${machineId}/nodes/${nodeId}/dns-expectation`,
      nodeDNSExpectationSchema,
    ),
    [editing, setEditing] = useState<Expectation | null>(null),
    now = Math.max(useMachineClock(), Date.now()),
    data = query.data;
  const denied = queryAccessDenied(query);
  useEffect(() => { setEditing(null); }, [denied, machineId, nodeId]);
  const state =
    data?.node_revision !== revision
      ? "needs_review"
      : data?.valid_until &&
          now >= Date.parse(data.valid_until) &&
          ["match", "mismatch"].includes(data.comparison.state)
        ? "unavailable"
        : data?.comparison.state;
  return (
    <section
      className="flex min-w-0 flex-col gap-4 border-t pt-4"
      aria-label={t("dnsExpectation.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>{t("dnsExpectation.title")}</h3>
        <Button
          variant="outline"
          disabled={!data || query.isError}
          onClick={() => data && setEditing(data)}
        >
          {t("dnsExpectation.edit")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("dnsExpectation.hint")}
      </p>
      <QueryView query={query}>
        {data && !query.isError && (
          <>
            {["mismatch", "needs_review"].includes(state ?? "") ? (
              <Alert>
                <AlertDescription>
                  {t("dnsExpectation.states." + state)}
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-sm font-medium" role="status">
                {t("dnsExpectation.states." + state)}
              </p>
            )}
            {(data.ipv4.length > 0 || data.ipv6.length > 0) && (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {(["ipv4", "ipv6"] as const).map((key) => (
                  <div key={key}>
                    <dt className="text-muted-foreground">
                      {key === "ipv4" ? "IPv4 · A" : "IPv6 · AAAA"}
                    </dt>
                    <dd className="break-all">
                      {data[key].join(", ") || t("dnsExpectation.none")}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {state === "mismatch" && (
              <div className="space-y-2 text-sm">
                {(["missing", "unexpected"] as const).map(
                  (key) =>
                    data.comparison[key].length > 0 && (
                      <p key={key} className="break-all">
                        {t("dnsExpectation." + key)}:{" "}
                        {data.comparison[key].join(", ")}
                      </p>
                    ),
                )}
              </div>
            )}
          </>
        )}
      </QueryView>
      {editing && !denied && (
        <ExpectationEditor snapshot={editing} close={() => setEditing(null)} />
      )}
    </section>
  );
}
function ExpectationEditor({
  snapshot,
  close,
}: {
  snapshot: Expectation;
  close: () => void;
}) {
  const { t } = useTranslation(),
    [ipv4, setIPv4] = useState(snapshot.ipv4.join("\n")),
    [ipv6, setIPv6] = useState(snapshot.ipv6.join("\n")),
    mutation = useCircleCommand(okSchema);
  const guard = useUnsavedChanges(
    ipv4 !== snapshot.ipv4.join("\n") || ipv6 !== snapshot.ipv6.join("\n"),
  );
  const addresses = (value: string) => value.split(/[\s,]+/).filter(Boolean);
  return (
    <Modal
      open
      title={t("dnsExpectation.edit")}
      description={t("dnsExpectation.editHint")}
      onOpenChange={(open) =>
        !open && !mutation.isPending && guard.discard(close)
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(
            {
              path: `/machines/${snapshot.machine_id}/nodes/${snapshot.node_id}/dns-expectation`,
              method: "PUT",
              revision: snapshot.revision,
              input: {
                node_revision: snapshot.node_revision,
                ipv4: addresses(ipv4),
                ipv6: addresses(ipv6),
              },
            },
            {
              onSuccess: () => {
                guard.saved(close);
              },
            },
          );
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="dns-expected-v4">IPv4 · A</Label>
          <Textarea
            maxLength={1024}
            id="dns-expected-v4"
            value={ipv4}
            onChange={(event) => setIPv4(event.target.value)}
            disabled={mutation.isPending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dns-expected-v6">IPv6 · AAAA</Label>
          <Textarea
            maxLength={1024}
            id="dns-expected-v6"
            value={ipv6}
            onChange={(event) => setIPv6(event.target.value)}
            disabled={mutation.isPending}
          />
        </div>
        <Feedback error={mutation.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {t("common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => guard.discard(close)}
          >
            {t("machines.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
