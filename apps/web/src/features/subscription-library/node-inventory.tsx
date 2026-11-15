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
import { UrlSearchInput as Input } from "../../components/url-search-input";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { SelectField } from "../../components/fields";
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
}: {
  inputs: OutputInputs;
  draft?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const queries = useSubscriptionSources(
    inputs.map((input) => input.source_id),
  );
  const { search: params, updateSearch } = useSearchUpdate();
  const { search, sourceId, protocol, region, inclusion, page } =
    readNodeView(params);
  const rows = inputs.flatMap((input, index) => {
    const query = queries[index];
    return query.data && !query.isError
      ? previewSourceNodes(input, query.data)
      : [];
  });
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
      if (value && value !== "all") next.set(key, value);
      else next.delete(key);
    }, true);
  const setPage = (page: number) =>
    updateSearch((next) => {
      if (page > 0) next.set("node_page", String(page + 1));
      else next.delete("node_page");
    });
  return (
    <section
      className="panel space-y-5"
      aria-label={t("subscriptionNodes.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {t("subscriptionNodes.title")}
        </h2>
        <Badge variant="outline">
          {t(draft ? "subscriptionNodes.draft" : "subscriptionNodes.saved")}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("subscriptionNodes.hint")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Input
          aria-label={t("subscriptionNodes.search")}
          placeholder={t("subscriptionNodes.search")}
          maxLength={80}
          value={search}
          onChange={(event) => setFilter("node_q", event.target.value)}
        />
        <SelectField
          aria-label={t("subscriptionNodes.source")}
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
        </SelectField>
        <SelectField
          aria-label={t("sources.protocol")}
          value={protocol}
          onChange={(event) => setFilter("node_protocol", event.target.value)}
        >
          <option value="all">{t("sourceNodes.allProtocols")}</option>
          <option value="ss">Shadowsocks</option>
          <option value="trojan">Trojan</option>
        </SelectField>
        <SelectField
          aria-label={t("nodeMetadata.regions")}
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
        </SelectField>
        <SelectField
          aria-label={t("subscriptionNodes.inclusion")}
          value={inclusion}
          onChange={(event) => setFilter("node_inclusion", event.target.value)}
        >
          <option value="all">{t("subscriptionNodes.allNodes")}</option>
          <option value="included">{t("subscriptionNodes.included")}</option>
          <option value="excluded">{t("subscriptionNodes.excluded")}</option>
        </SelectField>
      </div>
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
      <p className="text-sm text-muted-foreground">
        {t(
          errors || fetching
            ? "subscriptionNodes.partial"
            : "subscriptionNodes.count",
          { count: matches.length },
        )}
      </p>
      {visible.length > 0 ? (
        <>
          <div className="hidden sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("subscriptionNodes.node")}</TableHead>
                  <TableHead>{t("subscriptionNodes.source")}</TableHead>
                  <TableHead>{t("sources.protocol")}</TableHead>
                  <TableHead>{t("subscriptionNodes.inclusion")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((row) => (
                  <TableRow key={row.sourceId + row.id}>
                    <TableCell className="max-w-64 break-words">
                      <strong>{row.name}</strong>
                      <NodeLabels metadata={row.metadata} />
                      {row.name !== row.originalName && row.originalName && (
                        <p className="text-xs text-muted-foreground">
                          {t("subscriptionNodes.original", {
                            name: row.originalName,
                          })}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="max-w-48 break-words">
                      {row.sourceName}
                    </TableCell>
                    <TableCell>{row.protocol ?? "—"}</TableCell>
                    <TableCell>
                      {t("subscriptionNodes." + row.reason)}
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
                <strong>{row.name}</strong>
                <NodeLabels metadata={row.metadata} />
                {row.name !== row.originalName && row.originalName && (
                  <p className="text-xs text-muted-foreground">
                    {t("subscriptionNodes.original", {
                      name: row.originalName,
                    })}
                  </p>
                )}
                <p className="text-sm">
                  {row.sourceName} · {row.protocol ?? "—"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("subscriptionNodes." + row.reason)}
                </p>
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          className="self-start"
          onClick={() =>
            updateSearch(
              (next) => nodeViewKeys.forEach((key) => next.delete(key)),
              true,
            )
          }
        >
          {t("subscriptionNodes.clear")}
        </Button>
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
      </div>
    </section>
  );
}
