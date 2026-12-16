import { BatchRename } from "./batch-rename";
import { formatNumber } from "../../i18n";
import { useNodeLabel } from "../source-library/use-node-label";
import { sourceProtocolLabels } from "../../lib/protocols";
import { sourceRegion } from "@palsproxy/subscriptions/selection";
import { NodeLabels } from "../../components/node-labels";
import { UpstreamNodeDetails } from "./upstream-node-details";
import { NodeMetadataEditor } from "./node-metadata";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  manualNodeSchema,
  manualNodeEditSchema,
  sourceNodeResponseSchema,
  sourceNodeImpactSchema,
  sourceNodeChangedSchema,
  okSchema,
  type Source,
  type ManualNodeEdit,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  ListFilters,
  FilterSelect,
  FilterSearch,
} from "../../components/list-filters";
import { Modal } from "../../components/ui/common";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableCell,
  TableRow,
} from "../../components/ui/table";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertCancelButton,
} from "../../components/ui/alert-dialog";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { RevisionConflict } from "../../components/form-feedback";
import { NodeConnectionFields } from "./node-fields";
import { blankNode } from "./forms";
import { ApiError } from "../../lib/api";
import type { FieldPath } from "react-hook-form";

export function SourceNodes({
  source,
  owner,
}: {
  source: Source;
  owner: boolean;
}) {
  const { t } = useTranslation(),
    [params, setParams] = useSearchParams();
  const [renaming, setRenaming] = useState(false);
  const [annotating, setAnnotating] = useState<{
    id: string;
    restrictions?: boolean;
  } | null>(null);
  const [editing, setEditing] = useState<string | null>(null),
    [deleting, setDeleting] = useState<string | null>(null),
    [notice, setNotice] = useState<"identity" | number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = () => heading.current?.focus({ preventScroll: true });
  const remove = useCircleCommand(okSchema);
  const q = params.get("node_q") ?? "",
    protocol = params.get("node_protocol") ?? "all",
    region = params.get("node_region") ?? "",
    tag = params.get("node_tag") ?? "";
  const protocols = [...new Set(source.nodes.map((n) => n.protocol))].sort();
  const regions = [
    ...new Set(source.nodes.map((n) => sourceRegion(n).region ?? "")),
  ].sort();
  const tags = [
    ...new Set(source.nodes.flatMap((n) => n.metadata?.tags ?? [])),
  ].sort();
  const filter = (key: string, value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value && (key !== "node_protocol" || value !== "all"))
          next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const label = useNodeLabel(source);
  const matchesName = (name: string) => name.toLocaleLowerCase().includes(q.toLocaleLowerCase());
  const rows = source.nodes.filter(
    (n) =>
      matchesName(n.name) &&
      (!region || (sourceRegion(n).region ?? "?") === region) &&
      (!tag || n.metadata?.tags.includes(tag)) &&
      (protocol === "all" || n.protocol === protocol),
  );
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1}>
          {t("sourceDetail.nodes")}
        </h2>
        {owner && source.kind === "manual" && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={source.status !== "active" || !rows.length}
              onClick={() => {
                setNotice(null);
                setRenaming(true);
              }}
            >
              {t("renameNodes.title")}
            </Button>
            <Button
              disabled={source.status !== "active" || source.nodes.length >= 100}
              onClick={() => {
                setNotice(null);
                setEditing("new");
              }}
            >
              {t("sourceNodes.add")}
            </Button>
          </div>
        )}
      </div>
      <p className="hint">
        {owner && t("libraryUX.metadata")}{" "}
        {t(
          source.kind === "manual"
            ? "sourceNodes.manualHint"
            : source.kind === "managed"
              ? "sourceNodes.managedHint"
              : "sourceNodes.upstreamHint",
        )}
      </p>
      {notice !== null && (
        <p role="status">
          {notice === "identity"
            ? t("sourceNodes.identityChanged")
            : t("renameNodes.saved", { total: formatNumber(notice) })}
        </p>
      )}
      <ListFilters
        onClear={
          q || region || tag || protocol !== "all"
            ? () =>
                setParams(
                  (previous) => {
                    const next = new URLSearchParams(previous);
                    next.delete("node_q");
                    next.delete("node_protocol");
                    next.delete("node_region");
                    next.delete("node_tag");
                    return next;
                  },
                  { replace: true },
                )
            : undefined
        }
      >
        <FilterSearch
          label={t("sources.nodeName")}
          aria-label={t("sourceNodes.search")}
          maxLength={80}
          value={q}
          onChange={(e) => filter("node_q", e.target.value)}
        />
        <FilterSelect
          label={t("sources.protocol")}
          value={protocol}
          onChange={(e) => filter("node_protocol", e.target.value)}
        >
          <option value="all">{t("sourceNodes.allProtocols")}</option>
          {protocols.map((protocol) => (
            <option key={protocol} value={protocol}>
              {sourceProtocolLabels[protocol]}
            </option>
          ))}
        </FilterSelect>
        {(regions.length > 1 || region) && (
          <FilterSelect
            label={t("nodeMetadata.regions")}
            value={region || "all"}
            onChange={(e) =>
              filter(
                "node_region",
                e.target.value === "all" ? "" : e.target.value,
              )
            }
          >
            <option value="all">{t("nodeMetadata.allRegions")}</option>
            {regions.map((r) => (
              <option key={r} value={r || "?"}>
                {r || t("nodeMetadata.unknown")}
              </option>
            ))}
          </FilterSelect>
        )}
        {(tags.length > 0 || tag) && (
          <FilterSelect
            label={t("nodeMetadata.tags")}
            value={tag ? "+" + tag : "-"}
            onChange={(e) => filter("node_tag", e.target.value.slice(1))}
          >
            <option value="-">{t("libraryUX.tags")}</option>
            {tags.map((v) => (
              <option key={v} value={"+" + v}>
                {v}
              </option>
            ))}
          </FilterSelect>
        )}
      </ListFilters>
      <Table className="[&_td]:py-2!">
        <TableHeader>
          <TableRow>
            <TableHead>{t("sources.nodeName")}</TableHead>
            <TableHead>{t("sources.protocol")}</TableHead>
            {owner && <TableHead>{t("circle.actions")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((node) => (
            <TableRow key={node.id}>
              <TableCell>
                <strong>{node.name}</strong>
                <NodeLabels
                  metadata={node.metadata}
                  hint={sourceRegion(node)}
                />
                <UpstreamNodeDetails node={node} />
              </TableCell>
              <TableCell>
                <span className="whitespace-normal break-all">
                  {label(node)}
                </span>
              </TableCell>
              {owner && (
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={source.status !== "active"}
                      onClick={() => setAnnotating({ id: node.id })}
                      aria-label={t("nodeMetadata.editNamed", {
                        name: node.name,
                      })}
                    >
                      {t("nodeMetadata.edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={source.status !== "active"}
                      onClick={() =>
                        setAnnotating({ id: node.id, restrictions: true })
                      }
                      aria-label={t("libraryUX.restrictNamed", {
                        name: node.name,
                      })}
                    >
                      {t("libraryUX.restrict")}
                    </Button>
                    {source.kind === "manual" && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={source.status !== "active"}
                          onClick={() => {
                            setNotice(null);
                            setEditing(node.id);
                          }}
                          aria-label={t("sourceNodes.editNamed", {
                            name: node.name,
                          })}
                        >
                          {t("sourceNodes.edit")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={source.status !== "active"}
                          onClick={() => {
                            setNotice(null);
                            remove.reset();
                            setDeleting(node.id);
                          }}
                          aria-label={t("sourceNodes.deleteNamed", {
                            name: node.name,
                          })}
                        >
                          {t("sourceNodes.delete")}
                        </Button>
                      </>
                    )}
                    {source.kind === "managed" && source.managed_machine_id && (
                      <Button size="sm" variant="ghost" asChild>
                        <Link
                          to={
                            "/machines/" +
                            source.managed_machine_id +
                            "?tab=nodes"
                          }
                        >
                          {t("sourceNodes.manageServer")}
                        </Link>
                      </Button>
                    )}
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!rows.length && (
        <p>
          {t(
            source.nodes.length ? "sourceNodes.noMatches" : "sourceNodes.empty",
          )}
        </p>
      )}
      {renaming && (
        <BatchRename
          source={source}
          rows={rows}
          query={q}
          protocol={protocol}
          metadataFiltered={!!(region || tag)}
          close={() => setRenaming(false)}
          saved={(changes) => {
            if (changes.some(row => !matchesName(row.name))) filter("node_q", "");
            setNotice(changes.length);
            setRenaming(false);
          }}
        />
      )}
      {annotating && (
        <NodeMetadataEditor
          source={source}
          nodeId={annotating.id}
          restrictions={annotating.restrictions}
          close={() => setAnnotating(null)}
          returnFocus={returnFocus}
        />
      )}
      {editing === "new" && (
        <ManualNodeEditor
          source={source}
          returnFocus={returnFocus}
          close={() => setEditing(null)}
          saved={() => setNotice(null)}
        />
      )}
      {editing && editing !== "new" && (
        <ExistingNodeEditor
          key={editing}
          source={source}
          nodeId={editing}
          returnFocus={returnFocus}
          close={() => setEditing(null)}
          saved={(changed) => setNotice(changed ? "identity" : null)}
        />
      )}
      {deleting && (
        <NodeImpactReview
          source={source}
          nodeId={deleting}
          deleting
          returnFocus={returnFocus}
          close={() => setDeleting(null)}
          error={remove.error}
          pending={remove.isPending}
          reset={() => remove.reset()}
          confirm={async (impact) => {
            await remove.mutateAsync({
              path: "/sources/" + source.id + "/nodes/" + deleting,
              method: "DELETE",
              revision: impact.revision,
              input: { impact_token: impact.impact_token },
            });
            setDeleting(null);
          }}
        />
      )}
    </section>
  );
}
function ExistingNodeEditor({
  returnFocus,
  source,
  nodeId,
  close,
  saved,
}: {
  source: Source;
  nodeId: string;
  close: () => void;
  saved: (changed: boolean) => void;
  returnFocus: () => void;
}) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    "/sources/" + source.id + "/nodes/" + nodeId,
    sourceNodeResponseSchema,
  );
  const [opened, setOpened] = useState(false);
  const current = !!query.data && query.data.revision >= source.revision;
  useEffect(() => {
    if (current) setOpened(true);
  }, [current]);
  return query.data && (opened || current) ? (
    <ManualNodeEditor
      source={source}
      node={query.data}
      returnFocus={returnFocus}
      unavailable={query.isError}
      close={close}
      saved={saved}
    />
  ) : (
    <Modal
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocus();
      }}
      open
      onOpenChange={(open) => !open && close()}
      title={t("sourceNodes.edit")}
      description={t("sourceNodes.editHint")}
    >
      <QueryView query={query}>{null}</QueryView>
      <Button variant="outline" onClick={close}>
        {t("interaction.cancel")}
      </Button>
    </Modal>
  );
}
function ManualNodeEditor({
  returnFocus,
  source,
  node,
  unavailable = false,
  close,
  saved,
}: {
  source: Source;
  node?: {
    id: string;
    revision: number;
    node: ManualNodeEdit;
    plugin_password_configured?: true;
    xhttp_extra_configured?: true;
  };
  unavailable?: boolean;
  close: () => void;
  saved: (changed: boolean) => void;
  returnFocus: () => void;
}) {
  const { t } = useTranslation(),
    [blank] = useState(() => blankNode()),
    [draft, setDraft] = useState<ManualNodeEdit | null>(null);
  const state = useVersionedForm<ManualNodeEdit>({
    conflictOnRevision: true,
    values: node ? { ...node.node, password: undefined } : blank,
    revision: node?.revision ?? source.revision,
    schema: node ? manualNodeEditSchema : manualNodeSchema,
  });
  const command = useCircleCommand(sourceNodeChangedSchema),
    value = state.form.watch();
  const change = (next: ManualNodeEdit) => {
    for (const key of Object.keys(value))
      if (!(key in next))
        state.form.unregister(key as FieldPath<ManualNodeEdit>, {
          keepDefaultValue: true,
        });
    for (const [key, entry] of Object.entries(next))
      state.form.setValue(key as FieldPath<ManualNodeEdit>, entry as never, {
        shouldDirty: true,
        shouldValidate: state.form.formState.isSubmitted,
      });
  };
  const report = (error: unknown) => {
    state.report(error);
    if (error instanceof ApiError)
      for (const issue of error.fields)
        if (issue.path[0] === "node")
          state.form.setError(
            issue.path.slice(1).join(".") as FieldPath<ManualNodeEdit>,
            { type: "server" },
          );
  };
  return (
    <Modal
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocus();
      }}
      open
      onOpenChange={(open) =>
        !open && !command.isPending && state.discard(close)
      }
      title={t(node ? "sourceNodes.edit" : "sourceNodes.add")}
      description={t(node ? "sourceNodes.editHint" : "sourceNodes.addHint")}
      className="sm:max-w-2xl"
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale || unavailable) return;
          if (node) {
            command.reset();
            setDraft(input);
            return;
          }
          try {
            await command.mutateAsync({
              path: "/sources/" + source.id + "/nodes",
              method: "POST",
              revision: state.revision,
              input: { node: input },
            });
            state.accept(input, () => {
              saved(false);
              close();
            });
          } catch (error) {
            report(error);
          }
        })}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={state.keepDraft}
          disabled={command.isPending}
        />
        <NodeConnectionFields
          value={value}
          onChange={change}
          disabled={command.isPending}
          preservePassword={!!node}
          xhttpExtraConfigured={node?.xhttp_extra_configured}
          pluginPasswordConfigured={node?.plugin_password_configured}
          errors={state.form.formState.errors}
        />
        <Feedback error={command.error} />
        <div className="flex gap-2">
          <Button
            disabled={
              command.isPending || state.stale || unavailable || !state.dirty
            }
          >
            {t(node ? "sourceNodes.review" : "common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={command.isPending}
            onClick={() => state.discard(close)}
          >
            {t("interaction.cancel")}
          </Button>
        </div>
      </form>
      {node && draft && (
        <NodeImpactReview
          source={source}
          nodeId={node.id}
          close={() => setDraft(null)}
          error={command.error}
          pending={command.isPending}
          reset={() => command.reset()}
          expectedRevision={state.revision}
          confirm={async (impact) => {
            try {
              const result = await command.mutateAsync({
                path: "/sources/" + source.id + "/nodes/" + node.id,
                method: "PUT",
                revision: state.revision,
                input: { node: draft, impact_token: impact.impact_token },
              });
              state.accept(draft, () => {
                saved(result.node_id !== node.id);
                close();
              });
            } catch (error) {
              report(error);
              throw error;
            }
          }}
        />
      )}
    </Modal>
  );
}
function NodeImpactReview({
  returnFocus,
  source,
  nodeId,
  deleting = false,
  close,
  error,
  pending,
  reset,
  confirm,
  expectedRevision,
}: {
  source: Source;
  nodeId: string;
  deleting?: boolean;
  close: () => void;
  error: unknown;
  pending: boolean;
  reset: () => void;
  confirm: (
    impact: ReturnType<typeof sourceNodeImpactSchema.parse>,
  ) => Promise<void>;
  expectedRevision?: number;
  returnFocus?: () => void;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery(
      "/sources/" + source.id + "/nodes/" + nodeId + "/impact",
      sourceNodeImpactSchema,
    ),
    data = query.data;
  const stale =
    !!data &&
    expectedRevision !== undefined &&
    data.revision !== expectedRevision;
  return (
    <AlertDialog open onOpenChange={(open) => !open && !pending && close()}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault();
            returnFocus();
          }
        }}
        className="max-h-[85dvh] overflow-y-auto"
      >
        <AlertDialogTitle>
          {t(deleting ? "sourceNodes.delete" : "sourceNodes.review")}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {t(deleting ? "sourceNodes.deleteHint" : "sourceNodes.editHint")}
        </AlertDialogDescription>
        <QueryView query={query}>
          {data && (
            <div className="grid gap-2 text-sm">
              <p>
                {t("sourceNodes.impact", {
                  all: data.all_subscriptions,
                  fixed: data.fixed_subscriptions,
                })}
              </p>
              <p className="hint">{t("sourceNodes.referenceHint")}</p>
              {data.own_subscriptions.length > 0 && (
                <ul className="list-disc pl-5">
                  {data.own_subscriptions.map((s) => (
                    <li key={s.id}>{s.name}</li>
                  ))}
                </ul>
              )}
              {!!data.other_subscriptions && (
                <p>
                  {t("sourceLifecycle.privateDependencies", {
                    count: data.other_subscriptions,
                  })}
                </p>
              )}
            </div>
          )}
        </QueryView>
        {stale && (
          <p role="alert" data-slot="field-error">
            {t("sourceNodes.stale")}
          </p>
        )}
        <Feedback error={error} />
        {!!error && (
          <Button
            variant="outline"
            onClick={() => {
              reset();
              void query.refetch();
            }}
          >
            {t("sourceLifecycle.reviewAgain")}
          </Button>
        )}
        <AlertDialogFooter>
          <AlertCancelButton disabled={pending}>
            {t("interaction.cancel")}
          </AlertCancelButton>
          <Button
            variant={deleting ? "destructive" : "default"}
            disabled={
              !data ||
              pending ||
              query.isFetching ||
              query.isError ||
              !!error ||
              stale
            }
            onClick={() => {
              if (data) void confirm(data).catch(() => {});
            }}
          >
            {pending
              ? t("common.working")
              : t(deleting ? "sourceNodes.delete" : "sourceNodes.saveNode")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
