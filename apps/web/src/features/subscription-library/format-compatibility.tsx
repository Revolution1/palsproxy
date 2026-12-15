import { useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { subscriptionConfigurationSchema, type SubscriptionTarget, type z } from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { Feedback } from "../circle/common";
import { ActorContext } from "../circle/hooks";

export function useConfigurationPreview(actor: string, id: string, target: SubscriptionTarget) {
  return useQuery({
    queryKey: ["subscription-configuration-preview", actor, id, target],
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      api(
        `/api/v1/subscriptions/${id}/configuration-preview`,
        subscriptionConfigurationSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
          signal,
        },
      ),
  });
}

export function IncompatibleNodes({
  nodes,
  blocked,
}: {
  blocked?: "all" | "required";
  nodes: z.infer<typeof subscriptionConfigurationSchema>["incompatible"];
}) {
  const { t } = useTranslation();
  if (!nodes?.length) return null;
  return (
    <div role={blocked ? "alert" : "status"} className="rounded-md border border-warning/20 bg-warning-soft p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
        {t("configurationPreview.incompatible", { count: nodes.length })}
      </p>
      {blocked && <p className="mt-1 pl-6">{t(blocked === "required" ? "configurationPreview.requiredFormatBlocked" : "configurationPreview.allFormatBlocked")}</p>}
      <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto break-words pl-6">
        {nodes.map((node) => (
          <li key={node.source_id + node.node_id}>{node.name} · {node.protocol}{node.unsupported_option && ` · ${t("configurationPreview.options." + node.unsupported_option, { defaultValue: node.unsupported_option })}`}</li>
        ))}
      </ul>
    </div>
  );
}

export function PreviewFeedback({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.incompatible?.length)
    return <IncompatibleNodes nodes={error.incompatible} blocked={error.code === "subscription_required_source" ? "required" : "all"} />;
  return <Feedback error={error} />;
}

export function LinkCompatibility(props: { id: string; target: SubscriptionTarget }) {
  const {t} = useTranslation();
  if (props.target === "auto") return <p className="text-sm text-muted-foreground">{t("configurationPreview.autoLink")}</p>;
  return <FixedCompatibility {...props} />;
}
function FixedCompatibility({ id, target }: { id: string; target: SubscriptionTarget }) {
  const { t } = useTranslation();
  const actor = useContext(ActorContext);
  const query = useConfigurationPreview(actor, id, target);
  if (query.isError) return (
    <div>
      <p className="text-sm font-medium">{t("configurationPreview.compatibilityCheck")}</p>
      <PreviewFeedback error={query.error} />
    </div>
  );
  return !query.isFetching && query.data ? <IncompatibleNodes nodes={query.data.incompatible} /> : null;
}
