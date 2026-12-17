import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  type OutputInputs,
  recipeCreateSchema,
  recipeTemplateSchema,
  recipeVersionSchema,
} from "@palsproxy/contracts";
import { templateYamlView } from "@palsproxy/subscriptions/template-source";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogContent,
} from "../../components/ui/dialog";
import { isUnconfirmedMutation } from "../../lib/api";
import { Feedback } from "../circle/common";
import { useCircleCommand } from "../circle/hooks";
import { recipeVersionHref } from "../recipe-library/links";
import { SelectField } from "../../components/fields";
import { allSources, portablePlan, resolveSourceIds } from "./plan-reuse";
import type { Plan } from "./local-routing";

export function SavePlan({
  plan,
  inputs,
  group,
  disabled,
}: {
  inputs?: OutputInputs;
  group?: string;
  plan: Plan;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [mode, setMode] = useState("portable");
  const resolved = open ? resolveSourceIds(plan, inputs ?? []) : plan;
  const universal = group && open ? allSources(resolved) : undefined;
  const bound = resolved.groups.some((g) =>
    g.members.some(
      (m) =>
        m.kind === "node" ||
        (m.kind === "nodes" && (m.source_id || m.source_alias)),
    ),
  );
  const [source, setSource] = useState("");
  function serialize(useAll: boolean) {
    const chosen =
      useAll && universal
        ? universal
        : group
          ? resolveSourceIds(plan, inputs ?? [])
          : plan;
    const template = recipeTemplateSchema.safeParse(
      portablePlan(chosen, t("composer.fixed")),
    );
    setSource(
      template.success ? templateYamlView(JSON.stringify(template.data)) : "",
    );
  }
  const title = t(group ? "copyFlow.saveGroup" : "reuse.save");
  const command = useCircleCommand(recipeVersionSchema);
  const waiting = command.isPending || isUnconfirmedMutation(command.error);
  const parsed = recipeCreateSchema.safeParse({
    name,
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "template", format: "yaml", source },
    },
  });
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={group ? "ghost" : "outline"}
        disabled={disabled}
        onClick={() => {
          serialize(false);
          setMode("portable");
          command.reset();
          setName(group ?? "");
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!command.isPending) setOpen(v);
        }}
      >
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(group ? "copyFlow.private" : "reuse.private")}
          </DialogDescription>
          {command.data ? (
            <>
              <p role="status">
                {t("reuse.saved", { name: command.data.name })}
              </p>
              <Button type="button" onClick={() => setOpen(false)}>
                {t("reuse.continue")}
              </Button>
              <Link
                className="text-center text-sm underline"
                target="_blank"
                rel="noopener"
                to={recipeVersionHref(command.data.id, command.data.version)}
              >
                {t("assetLibrary.mine")}
              </Link>
            </>
          ) : (
            <>
              <Input
                disabled={waiting}
                maxLength={80}
                aria-label={t("reuse.name")}
                placeholder={t("reuse.name")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {group && (
                <>
                  <p className="text-sm [overflow-wrap:anywhere]">
                    {plan.groups.map((g) => g.name).join(" · ")}
                  </p>
                  {bound && (
                    <SelectField
                      aria-label={t("copyFlow.handling")}
                      value={mode}
                      disabled={waiting}
                      onChange={(e) => {
                        setMode(e.target.value);
                        serialize(e.target.value === "universal");
                      }}
                    >
                      <option value="portable">{t("copyFlow.portable")}</option>
                      {universal && (
                        <option value="universal">
                          {t("copyFlow.universal")}
                        </option>
                      )}
                    </SelectField>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t(
                      !bound
                        ? "copyFlow.noBinding"
                        : mode === "universal"
                          ? "copyFlow.anyHint"
                          : universal
                            ? "copyFlow.askHint"
                            : "copyFlow.exactHint",
                    )}
                  </p>
                </>
              )}
              {!source || (!parsed.success && name.trim()) ? (
                <p role="alert">{t("reuse.tooLarge")}</p>
              ) : null}
              <Feedback error={command.error} />
              {isUnconfirmedMutation(command.error) && (
                <p role="alert">{t("assetSharing.uncertain")}</p>
              )}
              <Button
                type="button"
                disabled={waiting || !parsed.success}
                onClick={() =>
                  parsed.success &&
                  command.mutate({ path: "/recipes", input: parsed.data })
                }
              >
                {t("reuse.saveAction")}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
