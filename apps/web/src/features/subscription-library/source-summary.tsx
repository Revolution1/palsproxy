import { siteDateTimeFormat } from "../../i18n";
import { useNodeLabel } from "../source-library/use-node-label";
import { UpstreamUsage } from "../source-library/upstream-usage";
import { matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import { useTranslation } from "react-i18next";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { sourceSchema, type OutputInputs } from "@palsproxy/contracts";
export function SourceSummary({
  input,
  compact = false,
  added = false,
}: {
  input: OutputInputs[number];
  compact?: boolean;
  added?: boolean;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery("/sources/" + input.source_id, sourceSchema);
  const label = useNodeLabel(query.data);
  return (
    <li
      className={
        "rounded-lg border p-3 " + (added ? "border-info bg-info-soft" : "")
      }
    >
      <QueryView query={query}>
        {!query.isError && (
          <>
            <strong>{query.data?.name}</strong>
            {added && (
              <span className="ml-2 text-xs font-medium text-info">
                {t("libraryUX.new")}
              </span>
            )}
            <p className="hint">
              {t(
                input.required
                  ? "subscriptions.required"
                  : "subscriptions.optional",
              )}{" "}
              ·{" "}
              {t(
                input.selector.mode === "all"
                  ? "subscriptions.followAll"
                  : input.selector.mode === "rules"
                    ? "subscriptionRules.title"
                    : "subscriptions.fixed",
              )}
            </p>
            {compact ? (
              <p className="text-sm text-muted-foreground">
                {t("subscriptions.nodeCount", {
                  count:
                    query.data?.nodes.filter((node) =>
                      matchesNodeSelector(input.selector, node),
                    ).length ?? 0,
                })}
              </p>
            ) : (
              <ul>
                {query.data?.nodes
                  .filter((n) => matchesNodeSelector(input.selector, n))
                  .map((n) => (
                    <li key={n.id}>
                      {input.output_aliases?.[n.id] ?? n.name} · {label(n)}
                    </li>
                  ))}
              </ul>
            )}
            {compact && query.data?.kind === "subscription_url" && (
              <div className="mt-1 text-xs text-muted-foreground">
                {query.data.remote?.usage ? (
                  <UpstreamUsage source={query.data} compact />
                ) : (
                  <p>
                    {t("upstreamUsage.title")} · {t("upstreamUsage.unknown")}
                  </p>
                )}
                {query.data.remote?.last_success_at != null && (
                  <p>
                    {t("upstreamUsage.readAt", {
                      value: siteDateTimeFormat(i18n.language, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(
                        new Date(query.data.remote.last_success_at * 1000),
                      ),
                    })}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </QueryView>
    </li>
  );
}
