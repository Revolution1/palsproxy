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
}: {
  input: OutputInputs[number];
  compact?: boolean;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery("/sources/" + input.source_id, sourceSchema);
  const label = useNodeLabel(query.data);
  return (
    <li className="rounded-lg border p-3">
      <QueryView query={query}>
        {!query.isError && <>
        <strong>{query.data?.name}</strong>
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
        {compact && query.data?.kind === "subscription_url" && <div className="mt-3 border-t pt-3"><UpstreamUsage source={query.data} /></div>}
        </>}
      </QueryView>
    </li>
  );
}
