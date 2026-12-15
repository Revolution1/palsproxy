import { useNodeDescriptions } from "../source-library/use-node-label";
import { useState } from "react";
import { Checkbox } from "../../components/ui/checkbox";
import type { RoutingPreview } from "./routing-preview";
import { toggleCandidate, type PreviewNode } from "./node-preview";
import { useSearchUpdate } from "../../lib/use-search-update";
import {
  nodeViewKeys,
  readNodeView,
  type NodeViewKey,
} from "../../lib/subscription-node-view";
import { NodeLabels } from "../../components/node-labels";
import { useTranslation } from "react-i18next";
import { type OutputInputs } from "@palsproxy/contracts";
import { useSubscriptionSources } from "./source-queries";
import { Feedback } from "../circle/common";
import { sourceProtocolLabels } from "../../lib/protocols";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { ListFilters, FilterSelect, FilterSearch } from "../../components/list-filters";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { previewSourceNodes } from "./node-preview";

export function SubscriptionNodes({
  inputs,
  draft = false,
  onChange,
  disabled,
  preview,
  usage,
}: {
  inputs: OutputInputs;
  draft?: boolean;
  onChange: (inputs: OutputInputs) => void;
  disabled: boolean;
  preview?: RoutingPreview;
  usage?: (row:PreviewNode)=>React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const queries = useSubscriptionSources(
    inputs.map((input) => input.source_id),
  );
  const describe = useNodeDescriptions(queries.map(q => q.isError ? undefined : q.data));
  const { search: params, updateSearch } = useSearchUpdate();
  const { search, sourceId, protocol, region, inclusion, page } =
    readNodeView(params);
  const [filtering, setFiltering] = useState(false);
  const filtered = nodeViewKeys.some((key) => params.has(key));
  const regions = new Map(
    preview?.nodes.map((node) => [node.ref, node]),
  );
  const rows = inputs.flatMap((input, index) => {
    const query = queries[index];
    return query.data && !query.isError
      ? previewSourceNodes(input, query.data)
      : [];
  });
  for (const row of rows) {
    const resolved = regions.get(row.sourceId + ":" + row.id);
    if (resolved?.region) {
      row.region_source = resolved.region_source;
      row.metadata = {
        ...row.metadata,
        tags: row.metadata?.tags ?? [],
        region: resolved.region,
      };
    }
  }
  const selected = rows.filter((r) => r.reason === "included").length;
  const toggle = (row: PreviewNode) => {
    const input = inputs.find((i) => i.source_id === row.sourceId)!;
    const fixed =
      input.selector.mode === "fixed" &&
      input.selector.node_ids.includes(row.id);
    return (
      <Checkbox
        checked={fixed || row.reason === "included"}
        aria-label={t("detail.include", { name: row.name })}
        disabled={
          disabled ||
          (!fixed &&
            !["included", "excluded", "notSelected"].includes(row.reason))
        }
        onCheckedChange={() =>
          onChange(
            inputs.map((i) => (i === input ? toggleCandidate(i, row.id) : i)),
          )
        }
      />
    );
  };
  const q = search.trim().toLocaleLowerCase(i18n.language);
  const matches = rows.filter(
    (row) =>
      (sourceId === "all" || row.sourceId === sourceId) &&
      (protocol === "all" || row.protocol === protocol) &&
      (region === "all" || (row.metadata?.region ?? "unknown") === region) &&
      (inclusion === "all" ||
        (inclusion === "included"
          ? row.reason === "included"
          : row.reason !== "included")) &&
      [
        row.name,
        row.originalName,
        row.sourceName,
        row.protocol ?? "",
        describe(row.id, row.protocol),
        row.metadata?.region ?? "",
        ...(row.metadata?.tags ?? []),
      ].some((value) => value.toLocaleLowerCase(i18n.language).includes(q)),
  );
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / 10) - 1),
  );
  const visible = matches.slice(currentPage * 10, (currentPage + 1) * 10);
  const fetching = queries.some((query) => query.isFetching || query.isPending);
  const errors = queries.some((query) => query.isError);
  const setFilter = (key: NodeViewKey, value: string) =>
    updateSearch((next) => {
      next.delete("node_page");
      if (value && (key === "node_q" || value !== "all")) next.set(key, value);
      else next.delete(key);
    }, true);
  const setPage = (page: number) =>
    updateSearch((next) => {
      if (page > 0) next.set("node_page", String(page + 1));
      else next.delete("node_page");
    });
  return (
    <section
      className="min-w-0 space-y-3"
      aria-label={t("subscriptionNodes.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <strong>
            {fetching
              ? t("common.loading")
              : errors
                ? t("subscriptionNodes.partial", { count: rows.length })
                : t("detail.count", { selected, total: rows.length })}
          </strong>
          {draft && (
            <Badge variant="outline">{t("subscriptionNodes.draft")}</Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={filtering || filtered}
          onClick={() => {
            if (filtered)
              updateSearch(
                (next) => nodeViewKeys.forEach((k) => next.delete(k)),
                true,
              );
            setFiltering(filtered || !filtering);
          }}
        >
          {t(filtered ? "subscriptionNodes.clear" : "detail.filter")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t("detail.exclude")}</p>
      {(filtering || filtered) && (
        <ListFilters>
          <FilterSearch
            label={t("listFilters.nodeOrSource")}
            className="max-sm:col-span-full"
            aria-label={t("subscriptionNodes.search")}
            maxLength={80}
            value={search}
            onChange={(event) => setFilter("node_q", event.target.value)}
          />
          <FilterSelect
            className="sm:w-40"
            label={t("subscriptionNodes.source")}
            value={sourceId}
            onChange={(event) => setFilter("node_source", event.target.value)}
          >
            <option value="all">{t("subscriptionNodes.allSources")}</option>
            {sourceId !== "all" &&
              !inputs.some((input) => input.source_id === sourceId) && (
                <option value={sourceId}>
                  {t("subscriptions.selectedSource")}
                </option>
              )}
            {inputs.map((input, index) => (
              <option key={input.source_id} value={input.source_id}>
                {queries[index].isError
                  ? t("subscriptions.selectedSource")
                  : (queries[index].data?.name ??
                    t("subscriptions.selectedSource"))}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            className="sm:w-40"
            label={t("sources.protocol")}
            value={protocol}
            onChange={(event) =>
              setFilter("node_protocol", event.target.value)
            }
          >
            <option value="all">{t("sourceNodes.allProtocols")}</option>
            {Object.entries(sourceProtocolLabels).map(([value, name]) => (
              <option key={value} value={value}>{name}</option>
            ))}
          </FilterSelect>
          <FilterSelect
            className="sm:w-40"
            label={t("nodeMetadata.regions")}
            value={region}
            onChange={(event) => setFilter("node_region", event.target.value)}
          >
            <option value="all">{t("nodeMetadata.allRegions")}</option>
            <option value="unknown">{t("nodeMetadata.unknown")}</option>
            {[
              ...new Set([
                ...(region !== "all" && region !== "unknown" ? [region] : []),
                ...rows.flatMap((row) =>
                  row.metadata?.region ? [row.metadata.region] : [],
                ),
              ]),
            ]
              .sort()
              .map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </FilterSelect>
          <FilterSelect
            className="sm:w-40"
            label={t("subscriptionNodes.inclusion")}
            value={inclusion}
            onChange={(event) =>
              setFilter("node_inclusion", event.target.value)
            }
          >
            <option value="all">{t("subscriptionNodes.allNodes")}</option>
            <option value="included">
              {t("subscriptionNodes.included")}
            </option>
            <option value="excluded">
              {t("subscriptionNodes.excluded")}
            </option>
          </FilterSelect>
        </ListFilters>
      )}
      {fetching && <p role="status">{t("common.loading")}</p>}
      {queries.map(
        (query, index) =>
          query.isError && (
            <div
              key={inputs[index].source_id}
              className="rounded-lg border p-3 space-y-2"
            >
              <p>
                {t("subscriptionNodes.unavailableSource", { index: index + 1 })}
              </p>
              <Feedback error={query.error} />
              <Button
                type="button"
                variant="outline"
                onClick={() => void query.refetch()}
              >
                {t("common.retry")}
              </Button>
            </div>
          ),
      )}
      {(errors || filtered || rows.length > 10) && (
        <p className="text-sm text-muted-foreground">
          {t(
            errors || fetching
              ? "subscriptionNodes.partial"
              : "subscriptionNodes.count",
            { count: matches.length },
          )}
        </p>
      )}
      {visible.length > 0 ? (
        <>
          <div className="hidden sm:block">
            <Table className={usage ? "table-fixed" : undefined}>
              <TableHeader>
                <TableRow>
                  <TableHead className={usage ? "w-[39%]" : undefined}>{t("subscriptionNodes.node")}</TableHead>
                  <TableHead>{t("subscriptionNodes.source")}{usage && " · " + t("sources.protocol")}</TableHead>
                  {!usage && <TableHead>{t("sources.protocol")}</TableHead>}
                  {!usage && <TableHead>{t("subscriptionNodes.inclusion")}</TableHead>}
                  {usage && <TableHead>{t("composer.used")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((row) => (
                  <TableRow key={row.sourceId + row.id}>
                    <TableCell className="max-w-64 whitespace-normal [overflow-wrap:anywhere]">
                      <div className="flex items-center gap-3">
                        {toggle(row)}
                        <strong>{row.name}</strong>
                      </div>
                      <NodeLabels metadata={row.metadata} hint={{ region: row.metadata?.region ?? undefined, region_source: row.region_source }} />
                      {row.name !== row.originalName && row.originalName && (
                        <p className="text-xs text-muted-foreground">
                          {t("subscriptionNodes.original", {
                            name: row.originalName,
                          })}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="max-w-48 whitespace-normal [overflow-wrap:anywhere]">
                      {row.sourceName}
                      {usage && <p className="text-xs text-muted-foreground">{describe(row.id, row.protocol)}</p>}
                    </TableCell>
                    {!usage && <TableCell className="whitespace-normal break-all">{describe(row.id, row.protocol)}</TableCell>}
                    <TableCell className={usage ? "whitespace-normal [overflow-wrap:anywhere]" : undefined}>
                      {usage && row.reason === "included" ? usage(row) : t("subscriptionNodes." + row.reason)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="grid gap-3 sm:hidden">
            {visible.map((row) => (
              <li
                key={row.sourceId + row.id}
                className="rounded-lg border p-4 space-y-2 break-words"
              >
                <div className="flex items-center gap-3">
                  {toggle(row)}
                  <strong>{row.name}</strong>
                </div>
                <NodeLabels metadata={row.metadata} hint={{ region: row.metadata?.region ?? undefined, region_source: row.region_source }} />
                {row.name !== row.originalName && row.originalName && (
                  <p className="text-xs text-muted-foreground">
                    {t("subscriptionNodes.original", {
                      name: row.originalName,
                    })}
                  </p>
                )}
                <p className="text-sm">
                  {row.sourceName} · {describe(row.id, row.protocol)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("subscriptionNodes." + row.reason)}
                </p>
                {usage && row.reason === "included" && usage(row)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        !fetching && (
          <p role="status">
            {t(
              errors
                ? "subscriptionNodes.incompleteEmpty"
                : "subscriptionNodes.empty",
            )}
          </p>
        )
      )}
      {matches.length > 10 && (
        <div className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            {t("subscriptionNodes.previous")}
          </Button>
          <span className="text-sm">
            {new Intl.NumberFormat(i18n.language).format(currentPage + 1)} /{" "}
            {new Intl.NumberFormat(i18n.language).format(
              Math.max(1, Math.ceil(matches.length / 10)),
            )}
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={(currentPage + 1) * 10 >= matches.length}
            onClick={() => setPage(currentPage + 1)}
          >
            {t("subscriptionNodes.next")}
          </Button>
        </div>
      )}
    </section>
  );
}
