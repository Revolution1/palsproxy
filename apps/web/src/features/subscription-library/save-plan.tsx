import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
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
import { portablePlan } from "./plan-reuse";
import type { Plan } from "./local-routing";

export function SavePlan({
  plan,
  disabled,
}: {
  plan: Plan;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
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
        variant="outline"
        disabled={disabled}
        onClick={() => {
          const template = recipeTemplateSchema.safeParse(
            portablePlan(plan, t("composer.fixed")),
          );
          setSource(
            template.success
              ? templateYamlView(JSON.stringify(template.data))
              : "",
          );
          command.reset();
          setName("");
          setOpen(true);
        }}
      >
        {t("reuse.save")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!command.isPending) setOpen(v);
        }}
      >
        <DialogContent>
          <DialogTitle>{t("reuse.save")}</DialogTitle>
          <DialogDescription>{t("reuse.private")}</DialogDescription>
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
