import { isNodeListTarget, routeDestinationText } from "@palsproxy/contracts";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  configurationPreviewSchema,
  sourceSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
type Preview = z.infer<typeof configurationPreviewSchema>;

export function PreviewDiagnostics({
  data,
  sourceIds,
}: {
  data: Preview;
  sourceIds: string[];
}) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);
  const { diagnostics } = data;
  return (
    <section
      className="min-w-0 space-y-3 rounded-md border bg-muted/30 p-3"
      aria-label={t("previewDiagnostics.title")}
    >
      <h4 className="font-medium">{t("previewDiagnostics.title")}</h4>
      <p className="text-sm text-muted-foreground">
        {t("previewDiagnostics.hint")}
      </p>
      <div className="flex flex-wrap gap-2">
        {(["candidate_count", "output_count"] as const).map((key) => (
          <Badge key={key} variant="secondary">
            {t("previewDiagnostics." + key, {
              count: number.format(diagnostics[key]),
            })}
          </Badge>
        ))}
        <Badge variant="outline">
          {t("previewDiagnostics.removed", {
            count: number.format(diagnostics.removed.length),
          })}
        </Badge>
        <Badge variant="outline">
          {t("previewDiagnostics.renamed", {
            count: number.format(diagnostics.renamed.length),
          })}
        </Badge>
      </div>
      {!!(diagnostics.removed.length || diagnostics.renamed.length) && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm">
              {t("previewDiagnostics.details")}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="max-h-64 space-y-2 overflow-auto pt-2">
            <ul className="space-y-2 text-sm">
              {diagnostics.removed.map((node) => (
                <li key={node.ref} className="break-words">
                  {t("previewDiagnostics.removedNode", { name: node.name })}
                </li>
              ))}
              {diagnostics.renamed.map((node) => (
                <li key={node.ref} className="break-words">
                  {t("previewDiagnostics.renamedNode", {
                    before: node.before,
                    after: node.after,
                  })}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
      {!isNodeListTarget(data.target) && !!diagnostics.upstream_routes?.length && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="flex items-center gap-2 font-medium">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            {t("previewDiagnostics.routeIssues")}
          </h4>
          <ul className="max-h-48 space-y-2 overflow-auto text-sm">
            {diagnostics.upstream_routes.map((issue) => (
              <li key={routeDestinationText(issue)} className="break-words">
                <strong className={issue.reason !== "conflicting_purposes" ? "font-medium text-destructive" : "font-medium"}>{routeDestinationText(issue)}</strong>
                <span className="block text-muted-foreground">{t("previewDiagnostics." + issue.reason)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.incompatible.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="font-medium">{t("previewDiagnostics.incompatible_protocol")}</h4>
          <ul className="max-h-48 space-y-1 overflow-auto text-sm">
            {data.incompatible.map((node) => (
              <li key={node.ref} className="break-words">{node.name} · {node.protocol}{node.unsupported_option && ` · ${t("configurationPreview.options." + node.unsupported_option, { defaultValue: node.unsupported_option })}`}</li>
            ))}
          </ul>
        </div>
      )}
      {data.omitted.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="font-medium">
            {t("previewDiagnostics.omitted", {
              count: number.format(data.omitted.length),
            })}
          </h4>
          <ul className="space-y-3">
            {data.omitted.map((item) => (
              <OmittedSource
                key={item.source_id}
                item={item}
                position={sourceIds.indexOf(item.source_id) + 1}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function OmittedSource({
  item,
  position,
}: {
  item: Preview["omitted"][number];
  position: number;
}) {
  const { t, i18n } = useTranslation();
  const query = useCircleQuery("/sources/" + item.source_id, sourceSchema);
  // Do not reuse a previously readable name after the current read failed.
  const source =
    !query.isError && !query.isPending && !query.isFetching
      ? query.data
      : undefined;
  const reason = [
    "source_unavailable",
    "selected_node_unavailable",
    "selection_empty",
    "incompatible_protocol",
  ].includes(item.reason)
    ? item.reason
    : "unknown";
  return (
    <li className="space-y-1 text-sm">
      {source ? (
        <Link
          className="font-medium underline underline-offset-4 break-words"
          to={"/sources/" + item.source_id}
        >
          {source.name}
        </Link>
      ) : (
        <span className="font-medium">
          {t("previewDiagnostics.source", {
            position: new Intl.NumberFormat(i18n.language).format(position),
          })}
        </span>
      )}
      <p className="text-muted-foreground">
        {t("previewDiagnostics." + reason)}
      </p>
    </li>
  );
}
