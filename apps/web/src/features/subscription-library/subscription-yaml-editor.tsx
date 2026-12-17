import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  subscriptionSourceLimit,
  type SubscriptionInput,
  type Source,
} from "@palsproxy/contracts";
import {
  formatSubscriptionYaml,
  parseSubscriptionYaml,
  inputKey,
  type DocumentDraft,
} from "@palsproxy/subscriptions/subscription-yaml";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { formatNumber } from "../../i18n";
import { YamlField, locate } from "./rule-yaml-editor";
import { SourceBrowser } from "./group-source";
import { useSubscriptionSources } from "./source-queries";
import { candidates, usage, type Candidate, type Plan } from "./local-routing";
import { sourceState } from "../source-library/availability";

export default function SubscriptionYamlEditor({
  input,
  plan,
  currentSources,
  baseline,
  disabled,
  onClose,
  onApply,
}: {
  input: SubscriptionInput;
  plan?: Plan;
  currentSources: (Source | undefined)[];
  baseline?: Map<string, Map<string, Candidate>>;
  disabled: boolean;
  onClose: () => void;
  onApply: (draft: DocumentDraft) => void;
}) {
  const { t } = useTranslation();
  const current = useMemo(
    () =>
      formatSubscriptionYaml({
        inputs: input.inputs,
        dns: input.routing?.dns,
        plan,
      }),
    [input.inputs, input.routing?.dns, plan],
  );
  const [initial] = useState(current);
  const [text, setText] = useState(initial);
  const [browsing, browse] = useState(false);
  const status = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const deferred = useDeferredValue(text);
  const dirty = text !== initial;
  const guard = useUnsavedChanges(dirty);
  const close = () => (dirty ? guard.discard(onClose) : onClose());
  const stale = disabled || initial !== current;
  const parsed = useMemo(
    () => parseSubscriptionYaml(deferred, !!plan),
    [deferred, !!plan],
  );
  const error = "error" in parsed ? parsed : undefined;
  const draft = "draft" in parsed ? parsed.draft : undefined;
  const inputs = draft?.inputs ?? input.inputs;
  const known = new Map(
    input.inputs.map((item, i) => [item.source_id, currentSources[i]]),
  );
  const added = inputs.filter((i) => !known.has(i.source_id));
  const queries = useSubscriptionSources(added.map((i) => i.source_id));
  added.forEach((item, i) =>
    known.set(item.source_id, queries[i].isError ? undefined : queries[i].data),
  );
  const sources = inputs.map((i) => known.get(i.source_id));
  const loading = queries.some((q) => q.isPending) || deferred !== text;
  const unavailable = sources.some((s) => !s || !sourceState(s).usable);
  const nodes = candidates({ ...input, inputs }, sources);
  const result = draft?.plan && usage(draft.plan, nodes);
  const missing = result?.missing;
  const invalid = inputs.some((i, index) => {
    const ids = new Set(sources[index]?.nodes.map((n) => n.id));
    return (
      (i.selector.mode === "fixed" &&
        i.selector.node_ids.some((id) => !ids.has(id))) ||
      Object.keys(i.output_aliases ?? {}).some((id) => !ids.has(id))
    );
  });
  const changed = useMemo(
    () => draft && formatSubscriptionYaml(draft) !== initial,
    [draft, initial],
  );
  const blocked =
    !changed || stale || unavailable || invalid || loading || !!missing?.size;
  const changedSources = inputs.flatMap((item, i) =>
    JSON.stringify(item) !== JSON.stringify(input.inputs[i])
      ? [sources[i]?.name ?? inputKey(item, i)]
      : [],
  );
  for (const [index, item] of input.inputs.entries())
    if (!inputs.some((x) => x.source_id === item.source_id))
      changedSources.push(
        "− " + (currentSources[index]?.name ?? inputKey(item, index)),
      );
  const affected =
    draft?.plan?.groups.flatMap((g) => {
      const from = baseline?.get(g.id),
        to = result?.groups.get(g.id);
      const count =
        from && to && from.size !== to.size
          ? " (" + formatNumber(from.size) + " → " + formatNumber(to.size) + ")"
          : "";
      return count ||
        JSON.stringify(g) !==
          JSON.stringify(plan?.groups.find((x) => x.id === g.id)) ||
        (from && to && [...from.keys()].some((ref) => !to.has(ref)))
        ? [g.name + count]
        : [];
    }) ?? [];
  const removed =
    plan?.groups
      .filter((g) => !draft?.plan?.groups.some((x) => x.id === g.id))
      .map((g) => g.name) ?? [];
  function add(source: Source) {
    let alias = "source";
    for (let i = 2; inputs.some((x) => x.source_alias === alias); i++)
      alias = "source" + i;
    if (draft || (!inputs.length && !dirty)) {
      const nextInputs = [
        ...inputs,
        {
          source_id: source.id,
          source_alias: alias,
          selector: { mode: "all" as const },
          required: false,
        },
      ];
      setText(
        formatSubscriptionYaml({
          inputs: nextInputs,
          dns: draft ? draft.dns : input.routing?.dns,
          plan: draft?.plan ?? plan,
        }),
      );
    }
    browse(false);
  }
  function insert(value: string) {
    const el = textarea.current;
    if (!el) return;
    const start = el.selectionStart,
      end = el.selectionEnd;
    setText(text.slice(0, start) + value + text.slice(end));
    el.focus();
    requestAnimationFrame(() =>
      el.setSelectionRange(start + value.length, start + value.length),
    );
  }
  const title = t(plan ? "draftEditor.yaml" : "draftEditor.sourceYaml");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-h-[94dvh] min-w-0 gap-3 overflow-auto sm:max-w-6xl"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          textarea.current?.focus();
        }}
      >
        <DialogTitle>
          {title}
          {input.template && " · v" + input.template.version}
        </DialogTitle>
        <DialogDescription>
          {t(plan ? "draftEditor.yamlHint" : "draftEditor.sourceHint")}
        </DialogDescription>
        <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <YamlField
            textarea={textarea}
            text={text}
            setText={setText}
            label={title}
            error={!!error}
            status={status}
          />
          <aside className="grid max-h-[55dvh] min-w-0 gap-2 overflow-auto px-1 text-sm">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                (!draft && (dirty || !!inputs.length)) ||
                inputs.length >= subscriptionSourceLimit ||
                loading
              }
              onClick={() => browse(!browsing)}
            >
              {t(browsing ? "interaction.cancel" : "draftEditor.insert")}
            </Button>
            {browsing ? (
              <SourceBrowser
                onPick={add}
                excluded={inputs.map((i) => i.source_id)}
              />
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("draftEditor.insertHint")}
                </p>
                {inputs.map((i, index) => (
                  <details key={i.source_id} className="min-w-0 border-b pb-2">
                    <summary className="cursor-pointer [overflow-wrap:anywhere]">
                      {sources[index]?.name ?? "…"} ·{" "}
                      <code>{inputKey(i, index)}</code>
                    </summary>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() =>
                        insert(
                          i.source_alias
                            ? "{source: " + JSON.stringify(i.source_alias) + "}"
                            : "{source_id: " + i.source_id + "}",
                        )
                      }
                    >
                      {t("draftEditor.insertSource")}
                    </Button>
                    {nodes
                      .filter((n) => n.source_id === i.source_id)
                      .map((n) => (
                        <Button
                          key={n.ref}
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-auto w-full justify-start text-left whitespace-normal"
                          onClick={() =>
                            insert("{node: " + JSON.stringify(n.ref) + "}")
                          }
                        >
                          {n.name}
                        </Button>
                      ))}
                  </details>
                ))}
                {draft?.plan?.groups.map((g) => (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-auto justify-start whitespace-normal"
                    key={g.id}
                    onClick={() => insert(g.name)}
                  >
                    {g.name}
                  </Button>
                ))}
              </>
            )}
          </aside>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div
            role="status"
            id={status}
            className="mr-auto min-w-0 grow basis-full text-sm sm:basis-60"
          >
            {stale ? (
              t("ruleYaml.stale")
            ) : loading ? (
              t("common.loading")
            ) : error ? (
              <span className="text-destructive">
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => locate(textarea.current, text, error.line)}
                >
                  {t("ruleYaml.line", { line: formatNumber(error.line) })}
                </Button>
                {t(
                  ([
                    "dns",
                    "structure",
                    "input",
                    "group",
                    "binding",
                    "cycle",
                    "annotation",
                    "unknown",
                  ].includes(error.error)
                    ? "draftEditor."
                    : "ruleYaml.problems.") + error.error,
                )}
              </span>
            ) : unavailable || invalid ? (
              <span className="text-destructive">
                {t("draftEditor.unavailable")}
              </span>
            ) : missing?.size ? (
              <span className="text-destructive">
                {t("composer.missing", { names: [...missing].join(", ") })}
              </span>
            ) : (
              <>
                {t("draftEditor.delta", {
                  old: formatNumber(input.inputs.length),
                  next: formatNumber(inputs.length),
                  total: formatNumber(nodes.length),
                })}
                {!!changedSources.length && (
                  <p className="text-xs">
                    {t("draftEditor.sources", {
                      names: changedSources.join(", "),
                    })}
                  </p>
                )}
                {!!removed.length && (
                  <p className="text-xs">
                    {t("draftEditor.removed", { names: removed.join(", ") })}
                  </p>
                )}
                {plan && (
                  <p className="text-xs text-muted-foreground">
                    {!!affected.length &&
                      t("draftEditor.changed", {
                        names: affected.join(", "),
                      })}{" "}
                    {t(
                      JSON.stringify(plan.rules) ===
                        JSON.stringify(draft?.plan?.rules)
                        ? "composer.same"
                        : "composer.ruleCount",
                      { count: draft?.plan?.rules.length },
                    )}
                  </p>
                )}
              </>
            )}
          </div>
          <Button type="button" variant="outline" onClick={close}>
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={blocked}
            onClick={() => {
              if (draft && !blocked) guard.saved(() => onApply(draft));
            }}
          >
            {t("ruleYaml.apply")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
