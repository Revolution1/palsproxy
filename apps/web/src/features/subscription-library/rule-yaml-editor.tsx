import {
  lazy,
  memo,
  Suspense,
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Check, FileCode2 } from "lucide-react";
import {
  formatRuleYaml,
  parseRuleYaml,
  ruleOutlets,
} from "@palsproxy/subscriptions/rule-yaml";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { Textarea } from "../../components/ui/textarea";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { formatNumber } from "../../i18n";
import type { Candidate, Plan, Rule } from "./local-routing";

const HighlightedCode = memo(
  lazy(() => import("../../components/highlighted-code")),
);
const codeMetrics =
  "whitespace-pre px-2 py-3 font-mono! text-xs! leading-6! sm:text-sm! [font-variant-ligatures:none]";

export function RuleYamlEditor({
  plan,
  nodes,
  onApply,
  onClose,
}: {
  plan: Plan;
  nodes: Candidate[];
  onApply: (rules: Rule[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [initial] = useState(() => formatRuleYaml(plan.rules, plan.groups));
  const [text, setText] = useState(initial);
  const dirty = text !== initial;
  const guard = useUnsavedChanges(dirty);
  const close = () => (dirty ? guard.discard(onClose) : onClose());
  const textarea = useRef<HTMLTextAreaElement>(null);
  const status = useId();
  const deferred = useDeferredValue(text);
  const parsed = useMemo(
    () =>
      parseRuleYaml(
        deferred,
        plan.groups,
        new Set(nodes.filter((n) => n.compatible).map((n) => n.ref)),
      ),
    [deferred, plan.groups, nodes],
  );
  const checking = deferred !== text;
  const stale = useMemo(
    () => formatRuleYaml(plan.rules, plan.groups) !== initial,
    [plan, initial],
  );
  const error = "error" in parsed ? parsed : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="flex max-h-[92dvh] min-w-0 flex-col gap-3 overflow-y-auto p-4 sm:max-w-4xl sm:p-6"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          textarea.current?.focus();
        }}
      >
        <DialogTitle className="flex items-center gap-2 pr-6">
          <FileCode2 className="size-5" />
          {t("ruleYaml.title")}
        </DialogTitle>
        <DialogDescription>{t("ruleYaml.hint")}</DialogDescription>
        <div className="flex max-h-24 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto text-xs">
          <span className="text-muted-foreground">{t("ruleYaml.outlets")}</span>
          {[...ruleOutlets(plan.groups).keys()].map((key) => (
            <code
              className="rounded bg-muted px-1.5 py-1 [overflow-wrap:anywhere]"
              key={key}
            >
              {key}
            </code>
          ))}
        </div>
        <YamlField
          textarea={textarea}
          text={text}
          setText={setText}
          label={t("ruleYaml.title")}
          error={!!error}
          status={status}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div
            id={status}
            role="status"
            className="mr-auto min-w-0 grow basis-full text-sm sm:basis-60"
          >
            {stale ? (
              <span className="text-destructive">{t("ruleYaml.stale")}</span>
            ) : checking ? (
              t("common.loading")
            ) : error ? (
              <div className="flex flex-wrap items-center gap-x-2 text-destructive">
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="px-0 text-destructive underline"
                  onClick={() => locate(textarea.current, text, error.line)}
                >
                  {t("ruleYaml.line", { line: formatNumber(error.line) })}
                </Button>
                <span>{t("ruleYaml.problems." + error.error)}</span>
              </div>
            ) : (
              "rules" in parsed && (
                <span className="flex items-center gap-1.5">
                  <Check className="size-4" />
                  {t("ruleYaml.valid", {
                    total: formatNumber(parsed.rules.length),
                  })}
                </span>
              )
            )}
          </div>
          <Button type="button" variant="outline" onClick={close}>
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!dirty || stale || checking || !!error}
            onClick={() => {
              if ("rules" in parsed)
                guard.saved(() => {
                  if (
                    JSON.stringify(parsed.rules) !== JSON.stringify(plan.rules)
                  )
                    onApply(parsed.rules);
                  onClose();
                });
            }}
          >
            {t("ruleYaml.apply")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function locate(
  field: HTMLTextAreaElement | null,
  text: string,
  line: number,
) {
  if (!field) return;
  const rows = text.split("\n");
  const start = rows
    .slice(0, line - 1)
    .reduce((sum, row) => sum + row.length + 1, 0);
  field.focus();
  field.setSelectionRange(start, start + (rows[line - 1]?.length ?? 0));
  field.scrollTop =
    (line - 1) * parseFloat(getComputedStyle(field).lineHeight) -
    field.clientHeight / 3;
  field.scrollLeft = 0;
}
export function YamlField({
  textarea,
  text,
  setText,
  label,
  error,
  status,
}: {
  textarea: React.RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText: (text: string) => void;
  label: string;
  error: boolean;
  status: string;
}) {
  const lines = text.split("\n").length;
  const gutter = useRef<HTMLPreElement>(null);
  const highlight = useRef<HTMLPreElement>(null);
  const syncScroll = (field: HTMLTextAreaElement) => {
    if (gutter.current) gutter.current.scrollTop = field.scrollTop;
    if (highlight.current)
      highlight.current.style.transform = `translate(${-field.scrollLeft}px, ${-field.scrollTop}px)`;
  };
  return (
    <div className="grid h-[55dvh] min-h-36 min-w-0 grid-cols-[auto_minmax(0,1fr)] overflow-hidden rounded-md border focus-within:ring-2 focus-within:ring-ring/50">
      <pre
        ref={gutter}
        aria-hidden="true"
        className="m-0 max-h-full select-none overflow-hidden border-r bg-muted/50 px-2 py-3 text-right font-mono text-xs leading-6 sm:text-sm text-muted-foreground"
      >
        {Array.from({ length: Math.min(lines, 5000) }, (_, i) => i + 1).join(
          "\n",
        )}
      </pre>
      <div className="relative min-h-0 min-w-0 overflow-hidden">
        {/* Keep selection, IME, undo and assistive technology on the native input. */}
        <pre
          ref={highlight}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 m-0 select-none forced-colors:hidden ${codeMetrics}`}
        >
          <Suspense fallback={text}>
            <HighlightedCode code={text} language="routing-yaml" />
          </Suspense>
        </pre>
        <Textarea
          ref={textarea}
          aria-label={label}
          aria-invalid={!!error}
          aria-describedby={status}
          className={`relative h-full min-h-0 min-w-0 resize-none! overflow-auto rounded-none! border-0 bg-transparent! text-transparent! caret-foreground shadow-none [field-sizing:fixed] focus-visible:ring-0 selection:bg-primary/20 selection:text-transparent! forced-colors:text-foreground! ${codeMetrics}`}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onScroll={(e) => syncScroll(e.currentTarget)}
        />
      </div>
    </div>
  );
}
