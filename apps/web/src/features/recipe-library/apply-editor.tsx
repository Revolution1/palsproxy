import { BindingReference } from "./binding-reference";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  subscriptionSchema,
  subscriptionInputSchema,
  okSchema,
  type z,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { ConfirmAction } from "../../components/confirm-action";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { isUnconfirmedMutation } from "../../lib/api";
import { Feedback } from "../circle/common";
import { useCircleCommand } from "../circle/hooks";
import { ProcessingTrial } from "../subscription-library/processing-preview";
import { SubscriptionChangeSummary } from "../subscription-library/change-summary";
import { ParameterFields } from "./parameter-fields";
import { recipeVersionHref } from "./links";
import { assetApplicationDraft } from "./apply-draft";
type Asset = z.infer<typeof recipeVersionContentSchema>;
type Subscription = z.infer<typeof subscriptionSchema>;

export function Application({
  saved,
  asset,
  refreshing,
  refresh,
  reload,
}: {
  saved: Subscription;
  asset: Asset;
  refreshing: boolean;
  refresh: () => Promise<unknown>;
  reload: () => Promise<unknown>;
}) {
  const { t } = useTranslation(),
    navigate = useNavigate();
  const proposed = assetApplicationDraft(saved, asset);
  const state = useVersionedForm<SubscriptionInput>({
    values: proposed,
    revision: saved.revision,
    schema: subscriptionInputSchema,
    initialDirty:
      JSON.stringify(proposed[asset.kind]) !==
      JSON.stringify(saved[asset.kind]),
    conflictOnRevision: true,
  });
  const command = useCircleCommand(okSchema);
  const [reviewed, setReviewed] = useState(""),
    [confirm, setConfirm] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const [trialEpoch, setTrialEpoch] = useState(0);
  const draft = state.form.watch();
  const signature = JSON.stringify([state.revision, draft]);
  const changed =
    JSON.stringify(draft[asset.kind]) !== JSON.stringify(saved[asset.kind]);
  const blocked = state.stale || refreshing || command.isPending || uncertain;
  const ready = reviewed === signature && !blocked && changed;
  return (
    <section className="min-w-0 space-y-5">
      <div className="panel space-y-3">
        <h2>{t("assetApply.target", { name: saved.name })}</h2>
        <p className="text-sm text-muted-foreground">
          {t("assetApply.preserve")}
        </p>
        {saved.routing?.custom && !draft.routing?.custom && (
          <p role="alert" className="text-sm">
            {t("composer.replace")}
          </p>
        )}
        <p className="text-sm">{t("assetApply.parameters")}</p>
        <dl className="grid min-w-0 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <dt className="text-sm text-muted-foreground">
              {t("assetApply.before")}
            </dt>
            <dd>
              {saved.template || saved.script ? (
                <BindingReference binding={saved.template ?? saved.script} />
              ) : (
                t(saved.routing?.custom ? "composer.local" : "routing.title")
              )}
            </dd>
          </div>
          <div className="min-w-0 space-y-2">
            <dt className="text-sm text-muted-foreground">
              {t("assetApply.after")}
            </dt>
            <dd>
              <BindingReference binding={draft[asset.kind]} />
            </dd>
          </div>
        </dl>
        <ParameterFields
          definitions={asset.bundle.payload.parameterDefinitions}
          value={draft[asset.kind]?.params}
          disabled={blocked}
          onChange={(params) => {
            setReviewed("");
            state.form.setValue(
              asset.kind,
              { recipe_id: asset.id, version: asset.version, params },
              { shouldDirty: true },
            );
          }}
        />
      </div>
      <SubscriptionChangeSummary saved={saved} draft={draft} />
      <div className="panel space-y-3">
        <h2>{t("assetApply.preview")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("assetApply.previewHint")}
        </p>
        <ProcessingTrial
          key={JSON.stringify([signature, state.stale, trialEpoch])}
          input={draft}
          disabled={blocked}
          onStart={() => setReviewed("")}
          onSuccess={() => setReviewed(signature)}
        />
      </div>
      <Feedback error={command.error} />
      {(state.stale || uncertain) && (
        <div
          role="alert"
          className="rounded-lg border border-border p-4 space-y-3"
        >
          <p>{t(uncertain ? "assetApply.uncertain" : "assetApply.conflict")}</p>
          <Button
            disabled={command.isPending || refreshing}
            onClick={() => state.discard(() => void reload())}
          >
            {t("assetApply.refresh")}
          </Button>
        </div>
      )}
      {!changed && <p role="status">{t("assetApply.unchanged")}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <Button
          variant="outline"
          disabled={command.isPending}
          onClick={() =>
            state.discard(() =>
              navigate(recipeVersionHref(asset.id, asset.version)),
            )
          }
        >
          {t("interaction.cancel")}
        </Button>
        <ConfirmAction
          trigger={<Button disabled={!ready}>{t("assetApply.apply")}</Button>}
          open={confirm}
          onOpenChange={setConfirm}
          variant="default"
          title={t("assetApply.apply")}
          description={t("assetApply.confirm", { name: saved.name })}
          disabled={!ready}
          onConfirm={async () => {
            if (!ready) return;
            try {
              const input = subscriptionInputSchema.parse(draft);
              await command.mutateAsync({
                path: "/subscriptions/" + saved.id,
                method: "PUT",
                revision: state.revision,
                input,
              });
              state.accept(input, () =>
                navigate("/subscriptions/" + saved.id + "?tab=advanced", {
                  state: { assetApplied: true },
                }),
              );
            } catch (error) {
              setTrialEpoch((value) => value + 1);
              state.report(error);
              setReviewed("");
              setConfirm(false);
              if (isUnconfirmedMutation(error)) setUncertain(true);
              void refresh();
              throw error;
            }
          }}
        />
      </div>
    </section>
  );
}
