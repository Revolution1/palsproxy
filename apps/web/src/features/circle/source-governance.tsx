import { useEffect, useState } from "react";
import { Search, ShieldAlert, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  managedSourceListSchema,
  sourceAttentionReasonSchema,
  sourceGovernanceInputSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Pager, Feedback, queryAccessDenied } from "./common";
import { Heading, Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { Badge } from "../../components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { ListFilters, FilterSelect, FilterSearch } from "../../components/list-filters";
import { useSearchUpdate } from "../../lib/use-search-update";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { formatErrorCode } from "../../i18n";
type Row = z.infer<typeof managedSourceListSchema>["items"][number];
export function SourceGovernance() {
  const { t } = useTranslation(),
    { search, updateSearch } = useSearchUpdate(),
    cursor = search.get("cursor") ?? "";
  const [q, setQ] = useState(search.get("q") ?? ""),
    [selection, setSelection] = useState<{
      id: string;
      action: "quarantine" | "release";
    } | null>(null);
  const appliedName = search.get("q") ?? "";
  useEffect(() => setQ(appliedName), [appliedName]);
  const filters = new URLSearchParams();
  if (search.get("q")) filters.set("q", search.get("q")!);
  if (search.get("state")) filters.set("state", search.get("state")!);
  for (const field of ["attention", "source_id"])
    if (search.get(field)) filters.set(field, search.get(field)!);
  const query = useCircleQuery(
    "/admin/resources" + (filters.size ? "?" + filters : ""),
    managedSourceListSchema,
    cursor,
  );
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (denied) setSelection(null);
  }, [denied]);
  const selected = denied
    ? undefined
    : query.data?.items.find((row) => row.id === selection?.id);
  const action = (row: Row) => (
    <Button
      variant="outline" size="sm"
      onClick={() =>
        setSelection({
          id: row.id,
          action:
            row.governance?.state === "quarantined" ? "release" : "quarantine",
        })
      }
    >
      {t(
        row.governance?.state === "quarantined"
          ? "governance.release"
          : "governance.quarantine",
      )}
    </Button>
  );
  const status = (row: Row) => (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge
        variant={
          row.governance?.state === "quarantined" ? "destructive" : "outline"
        }
      >
        {t("governance.states." + (row.governance?.state ?? "clear"))}
      </Badge>
      {row.governance && row.governance.state !== "clear" && (
        <p className="flex max-w-sm items-start gap-2 text-sm leading-relaxed">
          {row.governance.state === "quarantined" ? (
            <ShieldAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
          ) : (
            <UserRound
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
            />
          )}
          {t(
            row.governance.state === "quarantined"
              ? "governance.adminReleaseNext"
              : "governance.ownerReviewNext",
          )}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("governance.recordState", { state: t("sources." + row.status) })}
        {row.distribution_paused
          ? " · " + t("sourceLifecycle.distributionPaused")
          : ""}
      </p>
      {row.error_code && (
        <p className="w-full text-sm text-destructive">{formatErrorCode(row.error_code)}</p>
      )}
      {row.governance && (
        <p className="max-w-md whitespace-pre-wrap break-words text-sm">
          {row.governance.reason}
        </p>
      )}
    </div>
  );
  return (
    <div className="space-y-6">
      <Heading
        title={t("governance.title")}
        description={t("governance.hint")}
      />
      <form
        className="block!"
        onSubmit={(e) => {
          e.preventDefault();
          updateSearch((next) => {
            q ? next.set("q", q) : next.delete("q");
            next.delete("cursor");
          });
        }}
      >
        <ListFilters>
          <FilterSearch
            label={t("listFilters.sourceOrOwner")}
            aria-label={t("governance.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <FilterSelect
            className="sm:w-56"
            label={t("listFilters.issue")}
            aria-label={t("adminSourceAttention.filter")}
            value={search.get("attention") ?? "all"}
            onChange={(event) =>
              updateSearch((next) => {
                next.delete("cursor");
                event.target.value === "all"
                  ? next.delete("attention")
                  : next.set("attention", event.target.value);
              })
            }
          >
            <option value="all">{t("adminSourceAttention.allStates")}</option>
            <option value="any">{t("adminSourceAttention.anyIssue")}</option>
            {sourceAttentionReasonSchema.options.map((reason) => (
              <option key={reason} value={reason}>
                {t("adminSourceAttention.reasons." + reason)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label={t("governance.state")}
            value={search.get("state") ?? "all"}
            onChange={(e) =>
              updateSearch((next) => {
                e.target.value === "all"
                  ? next.delete("state")
                  : next.set("state", e.target.value);
                next.delete("cursor");
              })
            }
          >
            <option value="all">{t("governance.all")}</option>
            {["quarantined", "review", "clear"].map((state) => (
              <option key={state} value={state}>
                {t("governance.states." + state)}
              </option>
            ))}
          </FilterSelect>
          <Button type="submit" variant="outline">
            <Search aria-hidden />
            {t("governance.searchButton")}
          </Button>
          {filters.size > 0 && (
            <Button
              type="button" variant="ghost"
              onClick={() => {
                setQ("");
                updateSearch((next) => {
                  for (const key of [
                    "source_id",
                    "attention",
                    "q",
                    "state",
                    "cursor",
                  ])
                    next.delete(key);
                });
              }}
            >
              {t("adminSourceAttention.showAllResources")}
            </Button>
          )}
        </ListFilters>
      </form>
      <QueryView query={query}>
        <div className="hidden md:block">
          <Table className="admin-table admin-actions m-0!">
            <TableHeader>
              <TableRow>
                {["source", "owner", "sharing", "state", "actions"].map(
                  (key) => (
                    <TableHead key={key}>{t("governance." + key)}</TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data?.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-xs break-words font-medium">
                    {row.name}
                  </TableCell>
                  <TableCell>{row.owner_name}</TableCell>
                  <TableCell>{t("sources." + row.visibility)}</TableCell>
                  <TableCell>{status(row)}</TableCell>
                  <TableCell>{action(row)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="grid gap-4 md:hidden">
          {query.data?.items.map((row) => (
            <article key={row.id} className="panel space-y-3">
              <h2 className="break-words">{row.name}</h2>
              <p>
                {row.owner_name} · {t("sources." + row.visibility)}
              </p>
              {status(row)}
              {action(row)}
            </article>
          ))}
        </div>
        {query.data?.items.length === 0 && (
          <p className="panel">{t("governance.empty")}</p>
        )}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={(value) =>
            updateSearch((next) => {
              value ? next.set("cursor", value) : next.delete("cursor");
            })
          }
        />
      </QueryView>
      <aside className="rounded-lg border bg-muted/30 p-4 text-sm">
        {t("governance.boundary")}
      </aside>
      {selected && selection && (
        <GovernanceDialog
          key={selected.id + selection.action}
          source={selected}
          action={selection.action}
          close={() => setSelection(null)}
        />
      )}
    </div>
  );
}
function GovernanceDialog({
  source,
  action,
  close,
}: {
  source: Row;
  action: "quarantine" | "release";
  close: () => void;
}) {
  const { t } = useTranslation(),
    state = useVersionedForm({
      values: { action, reason: "" },
      revision: source.revision,
      schema: sourceGovernanceInputSchema,
      conflictOnRevision: true,
    }),
    command = useCircleCommand(okSchema);
  const eligible =
    action === "release"
      ? source.governance?.state === "quarantined"
      : source.governance?.state !== "quarantined";
  const dismiss = () => {
    if (!command.isPending) state.discard(close);
  };
  return (
    <Modal
      open
      title={t("governance." + action)}
      description={t("governance.target", { name: source.name })}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <form
        className="managed-form grid gap-4"
        noValidate
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale || !eligible) return;
          try {
            await command.mutateAsync({
              path: "/admin/resources/" + source.id + "/governance",
              revision: state.revision,
              input,
            });
            state.accept(input, close);
          } catch (error) {
            state.report(error);
          }
        })}
      >
        <p>
          {t(
            action === "quarantine"
              ? "governance.quarantineImpact"
              : "governance.releaseImpact",
          )}
        </p>
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={state.keepDraft}
          disabled={command.isPending}
        />
        {!eligible && <p role="alert">{t("governance.changed")}</p>}
        <div className="space-y-2">
          <Label className="m-0!" htmlFor="governance-reason">
            {t("governance.reason")}
          </Label>
          <Textarea
            id="governance-reason"
            aria-invalid={!!state.form.formState.errors.reason}
            aria-describedby={
              state.form.formState.errors.reason
                ? "governance-reason-error"
                : undefined
            }
            maxLength={500}
            {...state.form.register("reason")}
          />
          <FieldError
            invalid={state.form.formState.errors.reason}
            id="governance-reason-error"
          />
        </div>
        <p className="text-sm">{t("governance.reasonHint")}</p>
        <Feedback error={command.error} />
        <div className="flex gap-2">
          <Button variant={action === "quarantine" ? "destructive" : "default"} disabled={!eligible || state.stale || command.isPending}>
            {t(command.isPending ? "common.working" : "governance." + action)}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={dismiss}
            disabled={command.isPending}
          >
            {t("siteSettings.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
