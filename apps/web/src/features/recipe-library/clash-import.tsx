import { groupCompatibility } from "@palsproxy/contracts";
import { useState, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FileUp } from "lucide-react";
import { recipeCreateSchema, recipeVersionSchema } from "@palsproxy/contracts";
import type {
  ClashImport,
  ImportMode,
} from "@palsproxy/subscriptions/clash-template";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { formatRuleYaml } from "@palsproxy/subscriptions/rule-yaml";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { isUnconfirmedMutation } from "../../lib/api";
import { recipeVersionHref } from "./links";
import type { Plan } from "../subscription-library/local-routing";

type Options = {
  versionOf?: { id: string; revision: number; name: string };
  onCreated?: (
    binding: { recipe_id: string; version: number },
    name: string,
    plan: Plan,
  ) => void;
};
export function ClashImportButton(props: Options) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={props.versionOf || props.onCreated ? "outline" : "default"}
        onClick={() => setOpen(true)}
      >
        <FileUp aria-hidden="true" />
        {t(props.versionOf ? "clashFile.append" : "clashFile.title")}
      </Button>
      {open && <ImportDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function ImportDialog({
  versionOf,
  onCreated,
  close,
}: Options & { close: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const uid = useId();
  const [revision] = useState(versionOf?.revision);
  const [name, setName] = useState(versionOf?.name ?? "");
  const [mode, setMode] = useState<ImportMode>("all");
  const [file, setFile] = useState<File>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [finalId, setFinalId] = useState("");
  const [result, setResult] = useState<ClashImport>();
  const [source, setSource] = useState("");
  const generation = useRef(0);
  const command = useCircleCommand(recipeVersionSchema, { gcTime: 0 });
  const uncertain = isUnconfirmedMutation(command.error);
  const waiting = command.isPending || uncertain;
  async function read(next: File | undefined, scope: ImportMode) {
    const ticket = ++generation.current;
    setResult(undefined);
    setFile(next);
    setMode(scope);
    setFinalId("");
    setSource("");
    setError("");
    command.reset();
    setReading(!!next);
    if (!next) return;
    try {
      const {
        maxProfileBytes,
        importClashTemplate,
        ClashImportError,
        importedTemplate,
      } = await import("@palsproxy/subscriptions/clash-template");
      if (next.size > maxProfileBytes) throw new ClashImportError("size");
      const parsed = await importClashTemplate(await next.text(), scope);
      if (ticket !== generation.current) return;
      setResult(parsed);
      if (scope !== "groups")
        setSource(JSON.stringify(importedTemplate(parsed)));
    } catch (e) {
      if (ticket !== generation.current) return;
      const module =
        await import("@palsproxy/subscriptions/clash-template").catch(
          () => null,
        );
      if (ticket !== generation.current) return;
      setError(
        module && e instanceof module.ClashImportError
          ? (e.index
              ? t("clashFile.position", { number: e.index }) + " "
              : "") + t("clashFile.errors." + e.code)
          : t("clashFile.errors.yaml"),
      );
    } finally {
      if (ticket === generation.current) setReading(false);
    }
  }
  const parsed = recipeCreateSchema.safeParse({
    name,
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "template", format: "json", source },
    },
  });
  const submit = () => {
    if (!parsed.success || !result || waiting) return;
    command.mutate(
      versionOf
        ? {
            path: "/recipes/" + versionOf.id + "/versions",
            revision,
            input: parsed.data.bundle,
          }
        : { path: "/recipes", input: parsed.data },
      {
        onSuccess(data) {
          close();
          if (onCreated)
            onCreated(
              { recipe_id: data.id, version: data.version },
              data.name,
              JSON.parse(source),
            );
          else navigate(recipeVersionHref(data.id, data.version));
        },
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !command.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg [&>*]:min-w-0">
        <DialogTitle>
          {t(versionOf ? "clashFile.append" : "clashFile.title")}
        </DialogTitle>
        <DialogDescription>
          {t(versionOf ? "clashFile.versionHint" : "clashFile.hint")}
        </DialogDescription>
        <div className="grid gap-2">
          <Label htmlFor={uid + "-file"}>{t("clashFile.file")}</Label>
          <Input
            type="file"
            id={uid + "-file"}
            accept=".yml,.yaml"
            disabled={waiting}
            onChange={(event) =>
              void read(event.currentTarget.files?.[0], mode)
            }
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={uid + "-mode"}>{t("clashFile.mode")}</Label>
          <SelectField
            id={uid + "-mode"}
            value={mode}
            disabled={waiting}
            onChange={(e) => void read(file, e.target.value as ImportMode)}
          >
            {["all", "groups", "rules"].map((key) => (
              <option key={key} value={key}>
                {t("clashFile." + key)}
              </option>
            ))}
          </SelectField>
        </div>
        {reading && <p role="status">{t("clashFile.reading")}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {result && (
          <>
            <div
              className="grid grid-cols-1 gap-1 rounded-lg border bg-muted/40 p-3 text-sm"
              role="status"
            >
              <strong>
                {t("clashFile.summary", {
                  groups: result.plan.groups.length,
                  rules: mode === "groups" ? 1 : result.plan.rules.length,
                  slots: result.slots,
                })}
              </strong>
              <p className="max-h-24 overflow-y-auto break-words">
                {result.plan.groups.map((g) => g.name).join(" · ")}
              </p>
              {mode !== "groups" && (
                <Collapsible className="min-w-0">
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="outline" size="sm">
                      {t("clashFile.inspect")}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-md bg-background p-2 text-xs">
                      {formatRuleYaml(result.plan.rules, result.plan.groups)}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
              )}
              {mode === "rules" && <p>{t("clashFile.remap")}</p>}
              {mode === "all" && !!Object.keys(result.base).length && (
                <p>
                  {t("clashFile.base")} {JSON.stringify(result.base)}
                </p>
              )}
              {!!result.ignored && (
                <p>{t("clashFile.ignored", { total: result.ignored })}</p>
              )}
              {result.providers && <p>{t("clashFile.providers")}</p>}
              {result.probeDefaults && <p>{t("clashFile.probes")}</p>}
              {["sing-box", "surge"].map(target => {
                const issue = groupCompatibility(target, result.plan.groups);
                return issue ? <p key={target}>{t("errors." + issue)}</p> : null;
              })}
              {result.plan.rules.some((r) => r.type === "GEOIP") && (
                <p>{t("errors.sing_box_unsupported_geoip")}</p>
              )}
              <p className="text-muted-foreground">{t("clashFile.review")}</p>
            </div>
            {mode === "groups" && (
              <div className="grid gap-2">
                <Label htmlFor={uid + "-final"}>{t("clashFile.final")}</Label>
                <SelectField
                  id={uid + "-final"}
                  disabled={waiting}
                  value={finalId || "-"}
                  onChange={async (e) => {
                    const id = e.target.value;
                    const ticket = ++generation.current;
                    setFinalId(id);
                    setSource("");
                    const { importedTemplate } =
                      await import("@palsproxy/subscriptions/clash-template");
                    if (ticket === generation.current)
                      setSource(JSON.stringify(importedTemplate(result, id)));
                  }}
                >
                  <option value="-" disabled>
                    {t("reuse.choose")}
                  </option>
                  {result.plan.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SelectField>
              </div>
            )}
            {!versionOf && (
              <div className="grid gap-2">
                <Label htmlFor={uid + "-name"}>{t("reuse.name")}</Label>
                <Input
                  id={uid + "-name"}
                  disabled={waiting}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}
            {source && name.trim() && !parsed.success && (
              <p role="alert">{t("reuse.tooLarge")}</p>
            )}
          </>
        )}
        <Feedback error={command.error} pending={command.isPending} />
        {uncertain && <p role="alert">{t("assetSharing.uncertain")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={close}
            disabled={command.isPending}
          >
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!parsed.success || !result || waiting}
            onClick={submit}
          >
            {t(
              versionOf
                ? "clashFile.saveVersion"
                : onCreated
                  ? "clashFile.saveUse"
                  : "reuse.saveAction",
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
