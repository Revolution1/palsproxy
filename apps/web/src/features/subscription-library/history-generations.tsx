import { siteDateTimeFormat } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { subscriptionGenerationRequestSchema } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { isUnconfirmedMutation } from "../../lib/api";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionGenerationsSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { Pager, QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import { Badge } from "../../components/ui/badge";
import { errorKey } from "../../i18n";

const generationTones = {
  pending: "info",
  paused: "secondary",
  succeeded: "success",
  failed: "error",
} as const;

export function SubscriptionGenerations({
  id,
  compact = false,
}: {
  id: string;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams(),
    selected = search.get("generation") ?? "",
    selectedSequence =
      /^[1-9][0-9]*$/.test(selected) &&
      Number.isSafeInteger(Number(selected) + 1)
        ? Number(selected)
        : null,
    cursor =
      search.get("generationCursor") ??
      (selectedSequence ? String(selectedSequence + 1) : "");
  const [pollUntil, setPollUntil] = useState(() => Date.now() + 30_000);
  const query = useCircleQuery(
    `/subscriptions/${id}/generations`,
    subscriptionGenerationsSchema,
    compact ? "" : cursor,
    (data) =>
      Boolean(
        data && (data.queued || data.in_progress) && Date.now() < pollUntil,
      ),
  );
  const checks = useRef<HTMLElement>(null);
  useEffect(() => {
    if (compact || !selected || query.isPending) return;
    const frame = requestAnimationFrame(() => {
      const target = checks.current?.querySelector(
        '[aria-current="true"], [data-unavailable]',
      );
      (target ?? checks.current)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, compact, selected, query.isPending]);
  const command = useCircleCommand(subscriptionGenerationRequestSchema);
  const [submittedRevision, setSubmittedRevision] = useState<number | null>(
    null,
  );
  const uncertain = command.isError && isUnconfirmedMutation(command.error);
  const request = () => {
    const revision = uncertain ? submittedRevision : query.data?.revision;
    if (!revision) return;
    setSubmittedRevision(revision);
    setPollUntil(Date.now() + 30_000);
    command.mutate(
      { path: `/subscriptions/${id}/generation-requests`, revision },
      { onSuccess: () => setSubmittedRevision(null) },
    );
  };
  const page = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("generation");
      if (value) next.set("generationCursor", value);
      else next.delete("generationCursor");
      return next;
    });
  const date = siteDateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
    number = new Intl.NumberFormat(i18n.language);
  return (
    <section
      ref={checks}
      className={compact ? "panel flex flex-col gap-4" : "grid min-w-0 gap-3"}
      aria-label={t("subscriptionGeneration.title")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          {compact && <h2>{t("subscriptionGeneration.title")}</h2>}
          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              compact
                ? "subscriptionGeneration.compactHint"
                : "subscriptionGeneration.hint",
            )}
          </p>
        </div>
      </div>
      <Feedback error={command.error} pending={command.isPending} />
      {command.isSuccess && (
        <p role="status" className="text-sm text-info">
          {t("subscriptionGeneration.accepted")}
        </p>
      )}
      {uncertain && (
        <p className="text-sm text-warning">
          {t("subscriptionGeneration.uncertain")}
        </p>
      )}
      <QueryView query={query}>
        {query.data && !query.isError && (
          <div className="grid min-w-0 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge tone={generationTones[query.data.status]}>
                    {t(
                      "subscriptionGeneration." +
                        ((query.data.queued || query.data.in_progress) &&
                        ["succeeded", "failed"].includes(query.data.status)
                          ? "previous_" + query.data.status
                          : query.data.status),
                    )}
                  </StatusBadge>
                  {query.data.queued && !query.data.in_progress && (
                    <StatusBadge tone="info">
                      {t("subscriptionGeneration.queued")}
                    </StatusBadge>
                  )}
                  {query.data.in_progress && (
                    <StatusBadge tone="info">
                      {t("subscriptionGeneration.running")}
                    </StatusBadge>
                  )}
                </div>
                {query.data.checked_at && (
                  <p className="text-sm text-muted-foreground">
                    {t("subscriptionGeneration.checked", {
                      time: date.format(new Date(query.data.checked_at)),
                    })}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={
                    uncertain || query.data.status === "failed"
                      ? "recovery"
                      : "outline"
                  }
                  disabled={
                    command.isPending ||
                    (!uncertain &&
                      (query.data.status === "paused" ||
                        query.data.in_progress ||
                        query.data.queued))
                  }
                  onClick={request}
                >
                  {t(
                    uncertain
                      ? "subscriptionGeneration.retryRequest"
                      : "subscriptionGeneration.request",
                  )}
                </Button>
                {compact && (
                  <Button asChild variant="ghost">
                    <Link
                      to={`/subscriptions/${id}?tab=history&historyView=generations`}
                    >
                      {t("subscriptionGeneration.viewHistory")}
                    </Link>
                  </Button>
                )}
              </div>
            </div>
            {!compact &&
              selectedSequence &&
              !query.data.items.some(
                (entry) => entry.sequence === selectedSequence,
              ) && (
                <p data-unavailable role="status" className="hint">
                  {t("subscriptionGeneration.unavailable")}
                </p>
              )}
            {!compact && !query.data.items.length && (
              <p className="text-sm text-muted-foreground">
                {t("subscriptionGeneration.empty")}
              </p>
            )}
            {!compact && (
              <ul className="divide-y border-y">
                {query.data.items.map((entry) => (
                  <li
                    key={entry.sequence}
                    className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3 text-sm aria-[current=true]:bg-muted/60 aria-[current=true]:rounded-md aria-[current=true]:px-3"
                    aria-current={
                      entry.sequence === selectedSequence ? "true" : undefined
                    }
                  >
                    {entry.sequence === selectedSequence && (
                      <Badge variant="outline" className="w-fit">
                        {t("subscriptionGeneration.selected")}
                      </Badge>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={generationTones[entry.status]}>
                        {t("subscriptionGeneration." + entry.status)}
                      </StatusBadge>
                      <time
                        className="text-sm text-muted-foreground"
                        dateTime={entry.created_at}
                      >
                        {date.format(new Date(entry.created_at))}
                      </time>
                    </div>
                    {entry.node_count !== null && (
                      <p className="text-sm">
                        {t("subscriptionGeneration.nodes", {
                          count: entry.node_count,
                        })}
                      </p>
                    )}
                    {entry.status === "succeeded" && (
                      <p className="text-sm text-muted-foreground">
                        {entry.node_changes
                          ? t(
                              "subscriptionHistory.changes",
                              Object.fromEntries(
                                Object.entries(entry.node_changes).map(
                                  ([key, value]) => [key, number.format(value)],
                                ),
                              ),
                            )
                          : t("subscriptionGeneration.baseline")}
                      </p>
                    )}
                    {entry.error_code && (
                      <p className="text-sm text-error">
                        {t(
                          entry.error_code === "subscription_required_source"
                            ? "subscriptionGeneration.requiredSource"
                            : errorKey(entry.error_code),
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </QueryView>
      {!compact && (
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={page}
        />
      )}
    </section>
  );
}
