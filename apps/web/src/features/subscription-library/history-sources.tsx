import { useTranslation } from "react-i18next";
import type { OutputInputs } from "@palsproxy/contracts";
import { useSubscriptionSources } from "./source-queries";

/** Names are resolved from current authorized metadata, never from cached historical names. */
export function HistorySources({ inputs }: { inputs: OutputInputs }) {
  const { t } = useTranslation(),
    queries = useSubscriptionSources(inputs.map((input) => input.source_id));
  return (
    <section className="grid gap-2 text-sm">
      <h4 className="font-medium">{t("historyPreview.sources")}</h4>
      <ol className="space-y-3">
        {inputs.map((input, index) => {
          const query = queries[index],
            source =
              !query.isError && !query.isPending ? query.data : undefined;
          return (
            <li
              key={input.source_id}
              className="grid gap-1 border-t border-border pt-2"
            >
              <p className="break-words font-medium">
                {source?.name ??
                  t(
                    query.isPending
                      ? "common.working"
                      : "historyPreview.unavailableSource",
                  )}
              </p>
              {!source && !query.isPending && (
                <p className="break-all text-xs text-muted-foreground">
                  {input.source_id}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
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
              {input.source_alias && <p className="break-words text-xs text-muted-foreground">{t("sourceAliases.title")}: <code>{input.source_alias}</code></p>}
              {input.selector.mode === "fixed" && (
                <ul className="space-y-1 text-xs">
                  {input.selector.node_ids.map((id) => (
                    <li className="break-all" key={id}>
                      {source?.nodes.find((node) => node.id === id)?.name ?? id}
                    </li>
                  ))}
                </ul>
              )}
              {input.selector.mode === "rules" && (
                <p className="break-words text-xs text-muted-foreground">
                  {[
                    input.selector.name_contains,
                    ...input.selector.protocols,
                    ...(input.selector.regions ?? []),
                    ...(input.selector.tags ?? []),
                  ]
                    .filter(Boolean)
                    .join(" · ") || t("historyPreview.allRules")}
                </p>
              )}
              {!!Object.keys(input.output_aliases ?? {}).length && (
                <dl className="space-y-1 text-xs">
                  {Object.entries(input.output_aliases!).map(([id, name]) => (
                    <div key={id} className="break-all">
                      <dt className="text-muted-foreground">
                        {source?.nodes.find((node) => node.id === id)?.name ??
                          id}
                      </dt>
                      <dd>{t("historyPreview.alias", { name })}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
