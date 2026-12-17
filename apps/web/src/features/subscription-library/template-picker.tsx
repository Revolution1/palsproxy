import { ClashImportButton } from "../recipe-library/clash-import";
import { useSearchParams } from "react-router-dom";
import { presets } from "./plan-reuse";
import { PresetPicker } from "./preset-picker";
import { CopyReview } from "./copy-review";
import { PlanParts } from "./plan-parts";
import { SavePlan } from "./save-plan";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useState, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  recipeDraftTemplateSchema,
  recipeTemplateSchema,
  recipeVersionContentSchema,
  recipesResponseSchema,
  z,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import {
  useCircleQuery,
  circleQueryOptions,
  ActorContext,
} from "../circle/hooks";
import { Feedback, QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import {
  simplePlan,
  planIssue,
  readPlan,
  usage,
  type Candidate,
  type Plan,
} from "./local-routing";
import { ProcessingTrial } from "./processing-preview";
import { RecipeBinding } from "./recipe-binding";

// Local routing cannot represent template parameters or client base settings.
function requiresBinding(
  payload: z.infer<typeof recipeVersionContentSchema>["bundle"]["payload"],
) {
  if (
    payload.kind !== "template" ||
    Object.keys(payload.parameterDefinitions ?? {}).length
  )
    return true;
  const parsed = recipeTemplateSchema.parse(parseTemplateSource(payload));
  return !!(
    Object.keys(parsed.base).length ||
    Object.keys(parsed.parameter_bindings ?? {}).length
  );
}
type Binding = NonNullable<SubscriptionInput["template"]>;
const capabilities = z.object({ script_sdk_versions: z.array(z.string()) });

export function TemplatePicker({
  summary,
  tools,
  value,
  onChange,
  disabled,
  kind,
  selectedKind,
  routing,
  inputs,
  candidates,
  local,
  plan,
  onPreset,
  onReuse,
  invalid,
  onReset,
  target,
}: {
  summary?: ReactNode;
  tools?: ReactNode;
  value: Binding | null;
  onChange: (value: Binding | null, kind?: "script" | "template") => void;
  disabled: boolean;
  kind?: "script";
  selectedKind?: "script" | "template";
  routing?: SubscriptionInput["routing"];
  inputs?: SubscriptionInput["inputs"];
  candidates?: Candidate[];
  local?: boolean;
  plan?: Plan;
  onReset?: () => void;
  invalid?: boolean;
  onPreset?: (plan: Plan) => void;
  onReuse?: (plan: Plan) => void;
  target?: SubscriptionInput["target"];
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const fit = !kind && onPreset ? search.get("fit") : null;
  const initial = presets.find((p) => p === fit);
  const [id, version] = fit?.split(":") ?? [];
  const requested =
    z.uuid().safeParse(id).success && /^[1-9]\d{0,8}$/.test(version);
  const pinned = useCircleQuery(
    "/recipes/" + id + "/versions/" + version,
    recipeVersionContentSchema,
    "",
    undefined,
    { enabled: requested },
  );
  const [parts, setParts] = useState(false);
  const [open, setOpen] = useState(
    () => !!(initial || requested) && !!inputs?.length,
  );
  const [cursor, setCursor] = useState("");
  const actor = useContext(ActorContext);
  const client = useQueryClient();
  const [selected, setProposal] = useState<{
    pinned?: boolean;
    binding: Binding;
    name: string;
    plan: Plan;
  }>();
  const pinnedPlan = useMemo(
    () =>
      requested && !pinned.isError && pinned.data
        ? readPlan(pinned.data.bundle.payload)
        : undefined,
    [requested, pinned.data, pinned.isError],
  );
  const proposal =
    selected ??
    (pinnedPlan && pinned.data
      ? {
          binding: { recipe_id: id, version: Number(version) },
          name: pinned.data.name,
          plan: pinnedPlan,
          pinned: requiresBinding(pinned.data.bundle.payload),
        }
      : undefined);
  const [checking, setChecking] = useState(false);
  const [draftOnly, setDraftOnly] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const current = kind ?? selectedKind;
  const destination =
    plan ??
    (!value && onPreset
      ? simplePlan(t("composer.daily"), target ?? "clash-meta")
      : undefined);
  const caps = useCircleQuery("/capabilities", capabilities);
  const enabled = caps.data?.script_sdk_versions.includes("1");
  const query = useQuery({
    ...circleQueryOptions(
      actor,
      kind ? "/recipes?kind=script" : "/recipes",
      recipesResponseSchema,
      cursor,
    ),
    enabled: open && !proposal,
  });
  const close = () => {
    if (checking) return;
    setError(null);
    setParts(false);
    setProposal(undefined);
    setOpen(false);
    setCursor("");
    if (fit) {
      const next = new URLSearchParams(search);
      next.delete("fit");
      setSearch(next, { replace: true });
    }
  };
  const choose = (next: Binding | null, type?: "script" | "template") => {
    if (
      local &&
      next &&
      next.recipe_id === value?.recipe_id &&
      next.version === value.version &&
      onReset
    )
      onReset();
    else if (
      local ||
      next?.recipe_id !== value?.recipe_id ||
      next?.version !== value?.version
    )
      onChange(next, type);
    close();
  };
  async function select(binding: Binding, type: "template" | "script") {
    setError(null);
    if (type === "template") {
      setChecking(true);
      try {
        const data = await client.fetchQuery(
          circleQueryOptions(
            actor,
            "/recipes/" + binding.recipe_id + "/versions/" + binding.version,
            recipeVersionContentSchema,
          ),
        );
        if (
          data.bundle.payload.kind === "template" &&
          recipeDraftTemplateSchema.safeParse(
            parseTemplateSource(data.bundle.payload),
          ).success
        ) {
          setDraftOnly((ids) => [
            ...ids,
            binding.recipe_id + ":" + binding.version,
          ]);
          return;
        }
        const plan = readPlan(data.bundle.payload);
        if (plan && candidates) {
          setProposal({
            binding,
            name: data.name,
            plan,
            pinned: requiresBinding(data.bundle.payload),
          });
          return;
        }
      } catch (e) {
        setError(e);
        return;
      } finally {
        setChecking(false);
      }
    }
    choose(binding, type);
  }
  const label = t(kind ? "subscriptionBindings.chooseScript" : "plans.change");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <h2>{t(kind ? "subscriptionBindings.script" : "plans.title")}</h2>
          {summary}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {tools}
          {local && onReset && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || checking}
              onClick={onReset}
            >
              {t(value ? "composer.reset" : "plans.restore")}
            </Button>
          )}
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || checking}
              onClick={() => choose(null)}
            >
              {t(kind ? "subscriptionBindings.noScript" : "plans.restore")}
            </Button>
          )}
          {plan && (
            <SavePlan
              plan={plan}
              inputs={inputs}
              disabled={disabled || !!invalid}
            />
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            {label}
          </Button>
        </div>
      </div>
      {(initial || requested) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3 text-sm">
          <strong>
            {t("reuse.suggested")} ·{" "}
            {initial ? t("reuse." + initial) : pinned.data?.name}
          </strong>
          {requested && <Feedback error={pinned.error} />}
          <Button
            type="button"
            size="sm"
            disabled={
              disabled ||
              checking ||
              (requested && (!pinned.data || pinned.isError))
            }
            onClick={() => setOpen(true)}
          >
            {t("reuse.fit")}
          </Button>
        </div>
      )}
      {current === "script" && enabled === false && (
        <p role="alert">{t("plans.off")}</p>
      )}
      {value && (
        <RecipeBinding
          key={value.recipe_id}
          inlineMapping={!!candidates}
          value={value}
          disabled={disabled}
          onChange={(next) => onChange(next, current)}
        />
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
      >
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-xl [&>*]:min-w-0">
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {t(kind ? "subscriptionBindings.scriptPickerHint" : "reuse.hint")}
          </DialogDescription>
          {requested && !proposal && (
            <QueryView query={pinned}>
              {pinned.data && !pinned.isError && (
                <p role="alert">{t("plans.draftOnly")}</p>
              )}
            </QueryView>
          )}
          {!proposal && !kind && onPreset && (
            <PresetPicker
              initial={initial}
              current={plan}
              onReuse={
                onReuse &&
                ((p) => {
                  onReuse(p);
                  close();
                })
              }
              nodes={candidates ?? []}
              target={target ?? "clash-meta"}
              disabled={disabled || checking}
              onUse={(p) => {
                if (!p) return choose(null);
                onPreset(p);
                close();
              }}
            />
          )}
          {!proposal && !kind && !onPreset && (
            <Button
              type="button"
              variant="outline"
              disabled={disabled || checking}
              onClick={() => choose(null)}
            >
              {t("routing.title")} · {t("routing.official")}
            </Button>
          )}
          {!proposal && !kind && onPreset && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>{t("assetLibrary.mine")}</h3>
              <ClashImportButton
                onCreated={(binding, name, plan) =>
                  setProposal({ binding, name, plan })
                }
              />
            </div>
          )}
          {proposal && local && !parts && (
            <p className="text-sm text-muted-foreground">
              {t("composer.replace")}
            </p>
          )}
          {proposal &&
            candidates &&
            (() => {
              const report = usage(proposal.plan, candidates);
              const reason = planIssue(proposal.plan, target, candidates);
              const canCopy = !proposal.pinned && !!onPreset;
              return (
                <section
                  className="grid gap-2 rounded-md border p-3 text-sm"
                  role="status"
                >
                  <strong>
                    {proposal.name} ·{" "}
                    {t("recipes.version", {
                      version: proposal.binding.version,
                    })}
                  </strong>
                  {!parts && canCopy && (
                    <CopyReview
                      from={proposal.plan}
                      nodes={candidates}
                      target={target}
                      preview={(p) =>
                        inputs?.length ? (
                          <ProcessingTrial
                            key={JSON.stringify(p)}
                            compact
                            disabled={disabled}
                            input={{
                              name: proposal.name,
                              inputs,
                              target,
                              routing: { ...routing, custom: p },
                            }}
                          />
                        ) : null
                      }
                      onUse={(p) => {
                        onPreset?.(p);
                        close();
                      }}
                    />
                  )}
                  {!parts && !canCopy && (
                    <>
                      <p>{t("copyFlow.pinned")}</p>
                      <p>
                        {proposal.plan.groups.map((g) => g.name).join(" · ")}
                      </p>
                      <p>
                        {reason
                          ? t(reason)
                          : report.missing.size
                            ? t("composer.needs", {
                                names: [...report.missing].join(", "),
                              })
                            : t("composer.fit", {
                                used: report.used.size,
                                rules: proposal.plan.rules.length,
                              })}
                      </p>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!parts && (
                      <Button
                        type="button"
                        variant={canCopy ? "ghost" : "default"}
                        disabled={!!reason}
                        onClick={() => choose(proposal.binding, "template")}
                      >
                        {t(
                          canCopy
                            ? "copyFlow.pin"
                            : report.missing.size
                              ? "composer.complete"
                              : "composer.use",
                        )}
                      </Button>
                    )}
                    {onReuse && destination && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setParts(!parts)}
                      >
                        {t(parts ? "reuse.whole" : "reuse.part")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        if (requested) return close();
                        setProposal(undefined);
                        setParts(false);
                      }}
                    >
                      {t("interaction.cancel")}
                    </Button>
                  </div>
                  {parts && !plan && <p>{t("reuse.fromSimple")}</p>}
                  {parts && destination && onReuse && (
                    <PlanParts
                      current={destination}
                      from={proposal.plan}
                      nodes={candidates}
                      target={target}
                      onUse={(next) => {
                        onReuse(next);
                        close();
                      }}
                    />
                  )}
                  {!canCopy &&
                    !parts &&
                    !reason &&
                    !report.missing.size &&
                    !!inputs?.length && (
                      <ProcessingTrial
                        compact
                        disabled={disabled}
                        input={{
                          name: proposal.name,
                          inputs,
                          target,
                          template: proposal.binding,
                        }}
                      />
                    )}
                </section>
              );
            })()}
          <Feedback error={error} />
          {!proposal && (
            <QueryView query={query}>
              {!query.data?.items.length && (
                <p className="hint">{t("plans.empty")}</p>
              )}
              {query.data?.items.map((item) => {
                const active =
                  value?.recipe_id === item.id &&
                  value.version === item.version;
                const draft = draftOnly.includes(item.id + ":" + item.version);
                const blocked = item.kind === "script" && !enabled;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant={active ? "secondary" : "outline"}
                    aria-pressed={active}
                    disabled={disabled || blocked || checking || draft}
                    className="h-auto w-full flex-wrap justify-between gap-2 whitespace-normal break-words py-3 text-left"
                    onClick={() =>
                      void select(
                        { recipe_id: item.id, version: item.version },
                        item.kind,
                      )
                    }
                  >
                    <span className="min-w-0 break-all">{item.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {draft
                        ? t("plans.draftOnly")
                        : blocked
                          ? t(caps.isPending ? "plans.checking" : "plans.off")
                          : t("recipes." + item.kind)}
                    </span>
                  </Button>
                );
              })}
              <Pager
                cursor={cursor}
                next={query.data?.next_cursor}
                onChange={setCursor}
              />
            </QueryView>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
