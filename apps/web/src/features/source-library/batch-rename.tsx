import { numberedRows } from "./rename-rules";
import { useRename } from "./use-rename";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  safeNodeSchema,
  sourceImpactSchema,
  okSchema,
  type Source,
  type SourceNodeRename,
} from "@palsproxy/contracts";
import { ApiError } from "../../lib/api";
import { formatNumber } from "../../i18n";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback, QueryView } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { Input } from "../../components/ui/input";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "../../components/ui/table";

type Rows = Source["nodes"];
export function BatchRename({
  source,
  rows,
  query,
  protocol,
  metadataFiltered,
  close,
  saved,
}: {
  source: Source;
  rows: Rows;
  query: string;
  protocol: string;
  metadataFiltered: boolean;
  close: () => void;
  saved: (changes: SourceNodeRename["renames"]) => void;
}) {
  const { t } = useTranslation();
  const uid = useId();
  const path = "/sources/" + source.id;
  const impact = useCircleQuery(path + "/impact", sourceImpactSchema);
  const command = useCircleCommand(okSchema);
  // Keep the scope of the preview fixed even if a background refetch changes the list.
  const [base] = useState({ rows, query, protocol, metadataFiltered, nodes: source.nodes, revision: source.revision });
  const [selected, setSelected] = useState(
    () => new Set(rows.map((row) => row.id)),
  );
  const [fields, setFields] = useState({
    find: "",
    replacement: "",
    prefix: "",
    suffix: "",
  });
  const [regex, setRegex] = useState(false);
  const [remember, setRemember] = useState(true);
  const rules = useMemo(() => [{ ...fields, regex }], [fields, regex]);
  const result = useRename(base.rows, rules);
  const preview = base.rows.map(({ id, name }, index) => {
    const checked = selected.has(id);
    const next = checked && Array.isArray(result) ? result[index] : name;
    return {
      id,
      name,
      next,
      checked,
      invalid: checked && !safeNodeSchema.shape.name.safeParse(next).success,
    };
  });
  const renames = preview
    .filter((row) => row.next !== row.name)
    .map(({ id, next }) => ({ id, name: next }));
  const data = impact.data;
  const stale =
    source.revision !== base.revision ||
    (data && data.revision !== base.revision);
  const issue =
    typeof result === "string"
      ? result
      : preview.some((row) => row.invalid)
        ? "invalidName"
        : null;
  const disabled =
    !data ||
    impact.isFetching ||
    impact.isError ||
    command.isPending ||
    stale ||
    !renames.length ||
    !!issue ||
    source.status !== "active";
  const total = data
    ? data.active_subscriptions + data.paused_subscriptions
    : 0;
  const duplicate =
    command.error instanceof ApiError &&
    command.error.code === "duplicate_node";
  const all = selected.size === base.rows.length;
  // Fresh pasted nodes have no owner tags or region overrides. Save the selected
  // labels in that case, numbering duplicates against the entire original source.
  const saveFilter = all && !base.metadataFiltered;
  return (
    <Modal
      open
      title={t("renameNodes.title")}
      description={t("renameNodes.scope", {
        total: formatNumber(base.rows.length),
      })}
      className="sm:max-w-2xl"
      onOpenChange={(open) => !open && !command.isPending && close()}
    >
      <fieldset
        disabled={command.isPending}
        className="grid min-w-0 grid-cols-2 gap-3"
      >
        {(["find", "replacement", "prefix", "suffix"] as const).map((key) => (
          <div key={key} className="grid min-w-0 gap-2">
            <Label htmlFor={uid + key}>{t("renameNodes." + key)}</Label>
            <Input
              id={uid + key}
              value={fields[key]}
              autoComplete="off"
              maxLength={key === "find" ? 256 : 80}
              aria-invalid={key === "find" && issue === "invalidRegex"}
              onChange={(e) => {
                if (duplicate) command.reset();
                setFields({ ...fields, [key]: e.target.value });
              }}
            />
          </div>
        ))}
        <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Label>
            <Checkbox
              checked={regex}
              onCheckedChange={(v) => setRegex(v === true)}
            />
            {t("renameNodes.regex")}
          </Label>
          <p className="hint m-0!">
            {t(regex ? "renameNodes.regexHint" : "renameNodes.order")}
          </p>
        </div>
        <Label className="col-span-2">
          <Checkbox
            checked={remember}
            onCheckedChange={(value) => setRemember(value === true)}
          />
          {t(saveFilter ? "renameNodes.remember" : "renameNodes.rememberSelected")}
        </Label>
      </fieldset>
      <div className="grid min-w-0 gap-2">
        <div role="status" className="text-sm font-medium">
          {result === undefined
            ? t("common.working")
            : t("renameNodes.preview", {
                selected: formatNumber(selected.size),
                changed: formatNumber(renames.length),
              })}
        </div>
        <div className="overflow-hidden rounded-lg border [&>[data-slot=table-container]]:max-h-[30dvh]">
          <Table className="table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={t("renameNodes.all")}
                    disabled={command.isPending}
                    checked={all || (selected.size ? "indeterminate" : false)}
                    onCheckedChange={(v) =>
                      setSelected(
                        new Set(v ? base.rows.map((row) => row.id) : []),
                      )
                    }
                  />
                </TableHead>
                <TableHead>{t("renameNodes.before")}</TableHead>
                <TableHead>{t("renameNodes.after")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.map(({ id, name, next, checked, invalid }) => (
                <TableRow key={id}>
                  <TableCell>
                    <Checkbox
                      checked={checked}
                      disabled={command.isPending}
                      aria-label={t("renameNodes.choose", { name })}
                      onCheckedChange={(v) => {
                        if (duplicate) command.reset();
                        const ids = new Set(selected);
                        if (v) ids.add(id);
                        else ids.delete(id);
                        setSelected(ids);
                      }}
                    />
                  </TableCell>
                  <TableCell className="whitespace-pre-wrap break-all">
                    {name}
                  </TableCell>
                  <TableCell className="whitespace-pre-wrap break-all">
                    {invalid ? (
                      <span className="text-destructive">
                        {next
                          ? next.slice(0, 80) + "…"
                          : t("renameNodes.empty")}
                      </span>
                    ) : next === name ? (
                      <span className="text-muted-foreground">{name}</span>
                    ) : (
                      <strong>{next}</strong>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {issue && (
          <p role="alert" data-slot="field-error">
            {t("renameNodes." + issue)}
          </p>
        )}
        <QueryView query={impact}>
          {total > 0 && (
            <p className="hint m-0!">
              {t("renameNodes.impact", { total: formatNumber(total) })}
            </p>
          )}
        </QueryView>
        {stale && (
          <p role="alert" data-slot="field-error">
            {t("renameNodes.stale")}
          </p>
        )}
        {duplicate && (
          <p role="alert" data-slot="field-error">
            {t("renameNodes.duplicate")}
          </p>
        )}
        <Feedback error={command.error} messageVisibleElsewhere={duplicate} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={command.isPending} onClick={close}>
          {t("interaction.cancel")}
        </Button>
        <Button
          disabled={disabled}
          onClick={() => {
            if (!data || disabled) return;
            command.mutate(
              {
                path: path + "/nodes",
                method: "PATCH",
                revision: base.revision,
                input: {
                  renames,
                  rule: remember
                    ? {
                        ...rules[0],
                        ...(saveFilter
                          ? {
                              query: base.query || undefined,
                              protocol:
                                base.protocol === "all"
                                  ? undefined
                                  : base.rows[0].protocol,
                            }
                          : {
                              only: numberedRows(base.nodes).filter((_, index) =>
                                selected.has(base.nodes[index].id),
                              ),
                            }),
                      }
                    : undefined,
                  impact_token: data.impact_token,
                } satisfies SourceNodeRename,
              },
              {
                onSuccess: () => saved(renames),
                onError: () => void impact.refetch(),
              },
            );
          }}
        >
          {command.isPending ? t("common.working") : t("renameNodes.save")}
        </Button>
      </div>
    </Modal>
  );
}
