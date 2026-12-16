import { useNodeDescriptions } from "../source-library/use-node-label";
import { useState } from "react";
import { Search, SlidersHorizontal, ChevronRight } from "lucide-react";
import { UrlSearchInput } from "../../components/url-search-input";
import { HelpTip } from "../../components/help-tip";
import { Modal } from "../../components/ui/common";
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
import { FilterSelect } from "../../components/list-filters";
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
  naming,
}: {
  inputs: OutputInputs;
  draft?: boolean;
  onChange: (inputs: OutputInputs) => void;
  disabled: boolean;
  preview?: RoutingPreview;
  naming?: React.ReactNode;
  usage?: (row: PreviewNode) => React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const queries = useSubscriptionSources(
    inputs.map((input) => input.source_id),
  );
  const describe = useNodeDescriptions(
    queries.map((q) => (q.isError ? undefined : q.data)),
  );
  const { search: params, updateSearch } = useSearchUpdate();
  const { search, sourceId, protocol, region, inclusion, page } =
    readNodeView(params);
  const [filtering, setFiltering] = useState(false);
  const filterCount = [sourceId, protocol, region, inclusion].filter(
    (value) => value !== "all",
  ).length;
  const filtered = !!search || filterCount > 0;
  const clear = () =>
    updateSearch(
      (next) => nodeViewKeys.forEach((key) => next.delete(key)),
      true,
    );
  const [detail, setDetail] = useState<Pick<PreviewNode, "sourceId" | "id">>();
  const displayRegion = new Intl.DisplayNames(i18n.language, {
    type: "region",
  });
  const regions = new Map(preview?.nodes.map((node) => [node.ref, node]));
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
  const current =
    detail &&
    rows.find(
      (row) => row.id === detail.id && row.sourceId === detail.sourceId,
    );
  const regionLabel = (row: PreviewNode) => {
    const code = row.metadata?.region;
    return code ? (displayRegion.of(code) ?? code) : t("nodeMetadata.unknown");
  };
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
        regionLabel(row),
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
  const matchesText = fetching
    ? t("common.loading")
    : t(errors ? "subscriptionNodes.partial" : "subscriptionNodes.count", {
        count: matches.length,
      });
  const countText = fetching
    ? t("common.loading")
    : errors
      ? t("subscriptionNodes.partial", { count: rows.length })
      : selected > 0 && selected === rows.length
        ? t(selected === 1 ? "detail.oneNode" : "detail.allNodes", {
            count: selected,
          })
        : t("detail.count", { selected, total: rows.length });
  const protocolName = (row: PreviewNode) =>
    row.protocol
      ? (sourceProtocolLabels[
          row.protocol as keyof typeof sourceProtocolLabels
        ] ?? row.protocol)
      : "—";
  return (
    <section
      className="node-inventory grid min-w-0 gap-4"
      aria-label={t("subscriptionNodes.title")}
    >
      <div className="inventory-tools">
        <div className="inventory-count flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <strong>{countText}</strong>
            <HelpTip label={t("subscriptionNodes.title")}>
              {t("detail.exclude") +
                " " +
                t("subscriptionOverview.candidatesHint")}
            </HelpTip>
          </div>
          {draft && (
            <Badge variant="outline">{t("subscriptionNodes.draft")}</Badge>
          )}
        </div>
        <div className="inventory-search relative flex min-w-0 items-center">
          <Search
            className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
            aria-hidden
          />
          <UrlSearchInput
            className="min-w-0 pl-9"
            placeholder={t("detail.shortSearch")}
            aria-label={t("subscriptionNodes.search")}
            maxLength={80}
            value={search}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            onChange={(event) => setFilter("node_q", event.target.value)}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="inventory-filter"
          aria-haspopup="dialog"
          aria-label={t("detail.filter")}
          onClick={() => setFiltering(true)}
        >
          <SlidersHorizontal aria-hidden />
          {t("detail.filterLabel")}
          {filterCount > 0 && <Badge variant="secondary">{filterCount}</Badge>}
        </Button>
        {naming}
      </div>
      {filtered && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span role="status">{matchesText}</span>
          {filterCount > 0 && (
            <span>{t("detail.selectedFilters", { count: filterCount })}</span>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            {t("subscriptionNodes.clear")}
          </Button>
        </div>
      )}
      {filtering && (
        <Modal
          presentation="drawer"
          open
          title={t("detail.filter")}
          description={t("subscriptionNodes.hint")}
          onOpenChange={setFiltering}
        >
          <div className="grid gap-4">
            <FilterSelect
              className="sm:w-full"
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
              className="sm:w-full"
              label={t("sources.protocol")}
              value={protocol}
              onChange={(event) =>
                setFilter("node_protocol", event.target.value)
              }
            >
              <option value="all">{t("sourceNodes.allProtocols")}</option>
              {Object.entries(sourceProtocolLabels).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect
              className="sm:w-full"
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
              className="sm:w-full"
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
            <p role="status">{matchesText}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!filtered}
                onClick={clear}
              >
                {t("subscriptionNodes.clear")}
              </Button>
              <Button type="button" onClick={() => setFiltering(false)}>
                {t("detail.applyDraft")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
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
      {visible.length > 0 ? (
        <Table className="subscription-node-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t("subscriptionNodes.node")}</TableHead>
              <TableHead>{t("subscriptionNodes.source")}</TableHead>
              <TableHead>{t("detail.nodeRegion")}</TableHead>
              <TableHead>{t("sources.protocol")}</TableHead>
              {usage && <TableHead>{t("composer.used")}</TableHead>}
              <TableHead>
                <span className="sr-only">{t("detail.nodeInfo")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((row) => (
              <TableRow key={row.sourceId + row.id}>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-3">
                    {toggle(row)}
                    <div className="grid min-w-0 gap-1">
                      <strong className="font-medium">{row.name}</strong>
                      <span className="node-mobile-summary text-xs text-muted-foreground">
                        {row.sourceName} · {regionLabel(row)} ·{" "}
                        {protocolName(row)}
                      </span>
                      {row.reason !== "included" && (
                        <span
                          className={
                            [
                              "missing",
                              "selectionUnavailable",
                              "sourceUnavailable",
                            ].includes(row.reason)
                              ? "text-xs text-destructive"
                              : "text-xs text-muted-foreground"
                          }
                        >
                          {t("subscriptionNodes." + row.reason)}
                        </span>
                      )}
                      {!!row.metadata?.blocked_hostnames?.length && (
                        <Badge
                          variant="outline"
                          className="w-fit text-destructive"
                        >
                          {t("nodeMetadata.blockedCount", {
                            count: row.metadata.blocked_hostnames.length,
                          })}
                        </Badge>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell>{row.sourceName}</TableCell>
                <TableCell>{regionLabel(row)}</TableCell>
                <TableCell>{protocolName(row)}</TableCell>
                {usage && (
                  <TableCell className="node-plan-usage">
                    {row.reason === "included" ? usage(row) : "—"}
                  </TableCell>
                )}
                <TableCell>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="text-muted-foreground"
                    aria-label={t("detail.viewNode", { name: row.name })}
                    aria-haspopup="dialog"
                    onClick={() =>
                      setDetail({ sourceId: row.sourceId, id: row.id })
                    }
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
      {current && (
        <Modal
          presentation="drawer"
          open
          onOpenChange={(open) => {
            if (!open) setDetail(undefined);
          }}
          title={current.name}
          description={t("subscriptionNodes.hint")}
        >
          <dl className="grid min-w-0 divide-y">
            {[
              [t("subscriptionNodes.source"), current.sourceName],
              [t("detail.nodeOriginal"), current.originalName || "—"],
              [t("sources.protocol"), describe(current.id, current.protocol)],
              [
                t("subscriptionNodes.inclusion"),
                t("subscriptionNodes." + current.reason),
              ],
            ].map(([label, value]) => (
              <div
                className="flex flex-wrap items-baseline justify-between gap-2 py-3"
                key={label}
              >
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
            <div className="py-3">
              <dt>
                {t("detail.nodeRegion")} · {regionLabel(current)}
              </dt>
              <dd>
                <NodeLabels
                  metadata={current.metadata}
                  hint={{
                    region: current.metadata?.region ?? undefined,
                    region_source: current.region_source,
                  }}
                />
              </dd>
            </div>
          </dl>
        </Modal>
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
