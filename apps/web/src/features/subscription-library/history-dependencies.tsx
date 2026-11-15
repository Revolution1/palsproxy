import { useTranslation } from "react-i18next";
import type { z, subscriptionDependencyIssueSchema } from "@palsproxy/contracts";
import { useSubscriptionSources } from "./source-queries";

type Issue = z.infer<typeof subscriptionDependencyIssueSchema>;

/** Resolve readable names through the same authorized queries used by the snapshots. */
export function HistoryDependencies({ issues }: { issues: Issue[] }) {
  const { t } = useTranslation();
  const sources = issues.filter((issue) => issue.kind === "source");
  const queries = useSubscriptionSources(sources.map((issue) => issue.id));
  if (!issues.length) return null;
  return (
    <ul className="my-2 grid list-disc gap-2 pl-5">
      {issues.map((issue) => {
        const query = queries[sources.findIndex((source) => source.id === issue.id)];
        const name = issue.kind === "source" && query?.isSuccess && !query.isFetching ? query.data.name : undefined;
        return (
          <li key={issue.kind + issue.id} className="min-w-0 break-words">
            <span>{t("historyPreview.dependencyKind." + issue.kind)}</span>
            {issue.version !== null && <span> · {t("historyPreview.version", { version: issue.version })}</span>}
            <span className="block break-all text-xs">{name ?? issue.id}</span>
          </li>
        );
      })}
    </ul>
  );
}
