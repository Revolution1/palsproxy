import { resolverKey } from "./profile-presets";
import type { useSubscriptionSources } from "./source-queries";
import { useTranslation } from "react-i18next";
import type { SubscriptionInput } from "@palsproxy/contracts";
import { subscriptionChanges } from "./node-preview";
import { SubscriptionNodeChanges } from "./node-changes";

export function SubscriptionChangeSummary({
  saved,
  draft,
  draftQueries,
  title,
  hint,
}: {
  saved: SubscriptionInput;
  draft: SubscriptionInput;
  draftQueries?: ReturnType<typeof useSubscriptionSources>;
  title?: string;
  hint?: string;
}) {
  const { t } = useTranslation();
  const {
    append_node_id: before = false,
    dns: oldDns,
    ...savedRouting
  } = saved.routing ?? {};
  const {
    append_node_id: after = false,
    dns: dns,
    ...draftRouting
  } = draft.routing ?? {};
  const namingChanged = before !== after;
  const changes = subscriptionChanges(
    { ...saved, routing: savedRouting },
    { ...draft, routing: draftRouting },
  );
  const inputsChanged =
    changes.added.length + changes.removed.length + changes.changed.length >
      0 || changes.order;
  const quotaChanged = JSON.stringify(saved.quota)!==JSON.stringify(draft.quota)||saved.disclose_usage!==draft.disclose_usage||saved.expires_at!==draft.expires_at;
  const changed = quotaChanged ||
    JSON.stringify(oldDns) !== JSON.stringify(dns) ||
    namingChanged ||
    inputsChanged ||
    changes.name ||
    changes.template ||
    changes.parameters ||
    changes.target;
  return (
    <section
      aria-label={title ?? t("subscriptionChanges.title")}
      className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4"
    >
      <h3 className="font-semibold">
        {title ?? t("subscriptionChanges.title")}
      </h3>
      {changed ? (
        <ul className="list-disc pl-5 space-y-1 text-sm">
          {quotaChanged&&<li>{t("quota.title")} · {t("quota."+(draft.quota?.mode??"unlimited"))}{draft.disclose_usage&&" · "+t("quota.shown")}</li>}
          {changes.added.length > 0 && (
            <li>
              {t("subscriptionChanges.added", { count: changes.added.length })}
            </li>
          )}
          {changes.removed.length > 0 && (
            <li>
              {t("subscriptionChanges.removed", {
                count: changes.removed.length,
              })}
            </li>
          )}
          {changes.changed.length > 0 && (
            <li>
              {t("subscriptionChanges.changed", {
                count: changes.changed.length,
              })}
            </li>
          )}
          {changes.order && <li>{t("subscriptionChanges.order")}</li>}
          {changes.name && (
            <li>{t("subscriptionChanges.name", { name: draft.name })}</li>
          )}
          {JSON.stringify(oldDns) !== JSON.stringify(dns) && (
            <li>
              DNS ·{" "}
              {typeof dns === "object"
                ? dns.mode + " · " + t("dnsUI.count", { n: dns.rules.length })
                : dns && resolverKey(dns) === "custom"
                  ? dns
                  : t("clientDns." + resolverKey(dns))}
            </li>
          )}
          {namingChanged && (
            <li>
              {t(
                draft.routing?.append_node_id
                  ? "subscriptionCreate.nodeIdOn"
                  : "subscriptionCreate.nodeIdOff",
              )}
            </li>
          )}
          {changes.parameters && (
            <li>
              {t(
                saved.routing?.custom || draft.routing?.custom
                  ? "composer.local"
                  : "subscriptionChanges.parameters",
              )}
            </li>
          )}
          {changes.target && (
            <li>
              {t("configurationPreview.outputFormat")} · {draft.target}
            </li>
          )}
          {changes.template && <li>{t("subscriptionChanges.template")}</li>}
        </ul>
      ) : (
        <p className="text-sm">{t("subscriptionChanges.unchanged")}</p>
      )}
      <p className="text-sm text-muted-foreground">
        {hint ?? t("subscriptionChanges.hint")}
      </p>
      {draftQueries && inputsChanged && (
        <SubscriptionNodeChanges
          saved={saved.inputs}
          draft={draft.inputs}
          draftQueries={draftQueries}
        />
      )}
    </section>
  );
}
