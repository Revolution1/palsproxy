import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  safeNodeSchema,
  sourceBodyBytes,
  sourceImpactSchema,
  sourceRenameRulesSchema,
  type Source,
  type SourcePasteUpdate,
  type SourceRenameRule,
} from "@palsproxy/contracts";
import { errorKey, formatNumber } from "../../i18n";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback, QueryView } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { Checkbox } from "../../components/ui/checkbox";
import { Textarea } from "../../components/ui/textarea";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "../../components/ui/table";
import { parsePaste, type PasteResult } from "./create-model";
import { PasteIssues, pasteLargeText } from "./paste-fields";
import { useRename } from "./use-rename";

const noRules: SourceRenameRule[] = [];
export function PasteUpdate({
  source,
  close,
  saved,
}: {
  source: Source;
  close: () => void;
  saved: (revision: number) => void;
}) {
  const { t } = useTranslation();
  const [base] = useState(source);
  const path = "/sources/" + base.id;
  const impact = useCircleQuery(path + "/impact", sourceImpactSchema);
  const rules = useCircleQuery(path + "/rename-rules", sourceRenameRulesSchema);
  const command = useCircleCommand(okSchema, { gcTime: 0 });
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");
  const [parsed, setParsed] = useState<PasteResult>();
  const [skip, setSkip] = useState(false);
  const [apply, setApply] = useState(true);
  const [clear, setClear] = useState(false);
  const list = rules.data?.rules ?? noRules;
  const ready =
    parsed && parsed.nodes.length > 0 && (!parsed.issues.length || skip);
  const names = useRename(
    parsed?.nodes ?? base.nodes,
    ready && apply ? list : noRules,
  );
  const busy = parsing || command.isPending;
  const changed =
    source.revision !== base.revision ||
    source.status !== "active" ||
    (impact.data && impact.data.revision !== base.revision) ||
    (rules.data && rules.data.revision !== base.revision);
  const invalid =
    !Array.isArray(names) ||
    names.some((n) => !safeNodeSchema.shape.name.safeParse(n).success);
  const refs =
    impact.data &&
    impact.data.active_subscriptions + impact.data.paused_subscriptions;
  const disabled =
    busy ||
    changed ||
    !rules.data ||
    !impact.data ||
    rules.isFetching ||
    impact.isFetching ||
    rules.isError ||
    impact.isError;
  function edit(value: string) {
    setText(value);
    setParsed(undefined);
    setClear(false);
    setSkip(false);
    setError("");
    command.reset();
  }
  async function preview() {
    setParsing(true);
    setError("");
    try {
      setParsed(await parsePaste(text));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "source_parser_unavailable",
      );
    } finally {
      setParsing(false);
    }
  }
  function submit() {
    if (!ready || disabled || invalid || !impact.data || !Array.isArray(names))
      return;
    const input: SourcePasteUpdate = {
      kind: "imported_nodes",
      nodes: parsed.nodes.map((node, i) => ({ ...node, name: names[i] })),
      upstream_policies: parsed.upstream_policies,
      upstream_groups: parsed.upstream_groups,
      upstream_routes: parsed.upstream_routes,
      upstream_names:
        (parsed.upstream_groups?.length || parsed.upstream_routes?.length) &&
        parsed.nodes.some((node, index) => node.name !== names[index])
          ? parsed.nodes.map((node) => node.name)
          : undefined,
      impact_token: impact.data.impact_token,
      clear_rename_rules: clear ? true : undefined,
    };
    if (
      new TextEncoder().encode(JSON.stringify(input)).length > sourceBodyBytes
    )
      return setError("source_import_too_large");
    command.mutate(
      { path: path + "/nodes", method: "PUT", revision: base.revision, input },
      {
        onSuccess: () => saved(base.revision + 1),
        onError: () => void impact.refetch(),
      },
    );
  }
  return (
    <Modal
      open
      title={t("pasteUpdate.title")}
      description={t(ready ? "pasteUpdate.review" : "pasteUpdate.hint", {
        name: base.name,
      })}
      className="sm:max-w-2xl"
      onOpenChange={(open) => !open && !busy && close()}
    >
      {!ready && (
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="paste-update">{t("sourceCreate.content")}</Label>
          <Textarea
            id="paste-update"
            value={text}
            disabled={busy}
            onChange={(event) => edit(event.target.value)}
            onPaste={(event) => pasteLargeText(event, edit)}
            placeholder={t("sourceCreate.contentPlaceholder")}
            className="field-sizing-fixed h-44 resize-y font-mono"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {parsed && parsed.issues.length > 0 && (
            <PasteIssues
              issues={parsed.issues}
              available={parsed.nodes.length}
              skip={skip}
              disabled={busy}
              onSkip={setSkip}
            />
          )}
        </div>
      )}
      <QueryView query={rules}>
        {!!list.length && (
          <div className="grid gap-2">
            <Label>
              <Checkbox
                checked={apply}
                disabled={busy}
                onCheckedChange={(checked) => {
                  setApply(checked === true);
                  setClear(false);
                  setError("");
                  command.reset();
                }}
              />
              {t("pasteUpdate.apply", { total: formatNumber(list.length) })}
            </Label>
            {!apply && ready && (
              <Label className="text-destructive">
                <Checkbox
                  checked={clear}
                  disabled={busy}
                  onCheckedChange={(value) => setClear(value === true)}
                />
                {t("pasteUpdate.clear")}
              </Label>
            )}
          </div>
        )}
      </QueryView>
      {ready && (
        <>
          <p role="status" className="text-sm font-medium">
            {t("pasteUpdate.summary", {
              before: formatNumber(base.nodes.length),
              after: formatNumber(parsed.nodes.length),
            })}
          </p>
          {!!parsed.issues.length && (
            <p className="text-sm text-destructive">
              {t("sourceCreate.rejected", {
                rejected: formatNumber(parsed.issues.length),
              })}
            </p>
          )}
          {Array.isArray(names) && (
            <div className="overflow-hidden rounded-lg border [&>[data-slot=table-container]]:max-h-[32dvh]">
              <Table className="table-fixed">
                <TableHeader className="sticky top-0 z-10 bg-muted">
                  <TableRow>
                    <TableHead>{t("pasteUpdate.original")}</TableHead>
                    <TableHead>{t("pasteUpdate.final")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsed.nodes.map((n, i) => (
                    <TableRow key={i}>
                      <TableCell className="whitespace-pre-wrap break-all">
                        {n.name}
                      </TableCell>
                      <TableCell className="whitespace-pre-wrap break-all">
                        {!safeNodeSchema.shape.name.safeParse(names[i])
                          .success ? (
                          <span className="text-destructive">
                            {names[i].slice(0, 80) || t("renameNodes.empty")}
                          </span>
                        ) : names[i] === n.name ? (
                          n.name
                        ) : (
                          <strong>{names[i]}</strong>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {invalid && (
            <p role="alert" className="text-sm text-destructive">
              {names === undefined
                ? t("common.working")
                : typeof names === "string" && names !== "invalidName"
                  ? t("renameNodes." + names)
                  : t("pasteUpdate.invalid")}
            </p>
          )}
          <p className="hint">{t("pasteUpdate.replace")}</p>
        </>
      )}
      <QueryView query={impact}>
        {ready && !!refs && (
          <p className="text-sm">
            {t("pasteUpdate.impact", {
              count: refs,
              total: formatNumber(refs),
            })}
          </p>
        )}
      </QueryView>
      {changed && (
        <p role="alert" className="text-sm text-destructive">
          {t("renameNodes.stale")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey(error))}
        </p>
      )}
      <Feedback error={command.error} />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button variant="outline" disabled={busy} onClick={close}>
          {t("interaction.cancel")}
        </Button>
        {ready ? (
          <>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => edit(text)}
            >
              {t("pasteUpdate.back")}
            </Button>
            <Button
              className="max-sm:col-span-2"
              disabled={disabled || invalid}
              onClick={submit}
            >
              {t(command.isPending ? "common.working" : "pasteUpdate.confirm")}
            </Button>
          </>
        ) : (
          <Button
            disabled={disabled || !text.trim() || !!parsed}
            onClick={preview}
          >
            {t(parsing ? "common.working" : "pasteUpdate.preview")}
          </Button>
        )}
      </div>
    </Modal>
  );
}
