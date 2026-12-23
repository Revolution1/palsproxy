import { useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { ArrowLeft, ChevronRight, Pencil, RotateCcw } from "lucide-react";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import {
  exchangeServices,
  regionalServices,
  routingRulesSchema,
  routingRuleSetsSchema,
  routingServices,
  type RoutingRules,
  type RoutingRulesInput,
} from "@palsproxy/contracts";
import { formatNumber } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { Badge } from "../../components/ui/badge";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { Feedback, QueryView } from "./common";
import { useCircleQuery, useCircleCommand } from "./hooks";

const services = [
  ...exchangeServices,
  ...routingServices.filter((key) => !exchangeServices.some((k) => k === key)),
];
const fields = ["regions", "domains", "networks"] as const;
function toDraft(sets: RoutingRules["sets"]) {
  return Object.fromEntries(
    routingServices.map((key) => [
      key,
      {
        domains: sets[key].domains.join("\n"),
        networks: sets[key].networks.join("\n"),
        regions: sets[key].regions.join(", "),
      },
    ]),
  );
}
const split = (s: string) => s.split(/[\s,，]+/).filter(Boolean);

function Differences({ preview }: { preview: RoutingRules }) {
  const { t } = useTranslation();
  return (
    <div className="max-h-72 overflow-auto space-y-3 rounded-md bg-muted p-4 text-sm">
      {routingServices.map((key) => {
        const before = preview.previous![key],
          after = preview.sets[key];
        if (JSON.stringify(before) === JSON.stringify(after)) return null;
        const lines = fields.flatMap((field) => {
          if (field === "regions")
            return before.regions.join() === after.regions.join()
              ? []
              : [
                  before.regions.join(" → ") +
                    "  ⇒  " +
                    after.regions.join(" → "),
                ];
          return [
            ...before[field]
              .filter((v) => !after[field].includes(v))
              .map((v) => "− " + v),
            ...after[field]
              .filter((v) => !before[field].includes(v))
              .map((v) => "+ " + v),
          ];
        });
        return (
          <div key={key}>
            <strong>{t("routing." + key)}</strong>
            <div className="font-mono break-all whitespace-pre-wrap">
              {lines.join("\n") || t("hotRules.reordered")}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RulesEditor({
  current,
  reload,
}: {
  current: RoutingRules;
  reload: () => void;
}) {
  const { t } = useTranslation();
  const [activated, setActivated] = useState(false);
  const [base, setBase] = useState(current);
  const [search] = useSearchParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const selected = services.find((k) => k === search.get("service"));
  const key = selected ?? exchangeServices[0];
  const [draft, setDraft] = useState(() => toDraft(current.sets));
  const [review, setReview] = useState<{
    input: RoutingRulesInput;
    preview: RoutingRules;
  }>();
  const command = useCircleCommand(routingRulesSchema);
  const stale = current.revision > base.revision;
  const raw = Object.fromEntries(
    routingServices.map((k) => [
      k,
      {
        domains: split(draft[k].domains),
        networks: split(draft[k].networks),
        regions: split(draft[k].regions),
      },
    ]),
  );
  const parsed = routingRuleSetsSchema.safeParse(raw);
  const sets = parsed.success ? parsed.data : raw;
  const modified = services.filter(
    (k) => JSON.stringify(sets[k]) !== JSON.stringify(base.sets[k]),
  );
  const dirty = modified.length > 0;
  const guard = useUnsavedChanges(dirty);
  const reset = (rules: RoutingRules) => {
    setBase(rules);
    setDraft(toDraft(rules.sets));
    setReview(undefined);
    setActivated(false);
    command.reset();
  };
  function run(input: RoutingRulesInput, apply = false) {
    setActivated(false);
    command.mutate(
      {
        path: "/admin/routing-rules" + (apply ? "" : "/preview"),
        method: apply ? "PUT" : "POST",
        revision: base.revision,
        input,
      },
      {
        onSuccess: (result) => {
          if (apply) {
            reset(result);
            setActivated(true);
          } else if (result.revision !== base.revision)
            setReview({ input, preview: result });
        },
        onError: reload,
      },
    );
  }
  const disabled = stale || command.isPending;
  const problem = parsed.error?.issues[0];
  const field = problem?.path[0];
  return (
    <section className="min-w-0 space-y-5" aria-label={t("hotRules.title")}>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("hotRules.title")}
            </h1>
            <Badge variant="outline">
              {t("hotRules.revision", { version: formatNumber(base.revision) })}
            </Badge>
          </div>
          {!review && (
            <div className="flex flex-wrap items-center gap-2">
              {dirty ? (
                <Button
                  variant="ghost"
                  disabled={command.isPending}
                  onClick={() => guard.discard(() => reset(base))}
                >
                  {t("hotRules.discard")}
                </Button>
              ) : (
                base.previous && (
                  <Button
                    variant="outline"
                    disabled={disabled}
                    onClick={() => run({ rollback: true })}
                  >
                    <RotateCcw aria-hidden />
                    {t("hotRules.restore")}
                  </Button>
                )
              )}
              <Button
                disabled={disabled || !dirty || !parsed.success}
                onClick={() => parsed.success && run({ sets: parsed.data })}
              >
                {t("hotRules.review")}
              </Button>
            </div>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{t("hotRules.hint")}</p>
      </header>
      {stale && (
        <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
          {t("hotRules.stale")}
          <Button
            size="sm"
            variant="outline"
            onClick={() => guard.discard(() => reset(current))}
          >
            {t("hotRules.reload")}
          </Button>
        </div>
      )}
      {activated && !stale && (
        <p role="status" className="text-sm text-success">
          {t("hotRules.active")}
        </p>
      )}
      <Feedback error={command.error} pending={command.isPending} />
      {review ? (
        <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
          <h2 className="font-semibold">
            {t(
              "rollback" in review.input
                ? "hotRules.restore"
                : "hotRules.review",
            )}
          </h2>
          <Differences preview={review.preview} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={disabled} onClick={() => run(review.input, true)}>
              {t("hotRules.apply")}
            </Button>
            <Button
              variant="outline"
              disabled={command.isPending}
              onClick={() => {
                setReview(undefined);
                command.reset();
              }}
            >
              {t("hotRules.back")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {typeof field === "string" &&
                routingServices.some((k) => k === field) &&
                t("routing." + field) + " · "}
              {t(
                problem.message === "rule_set_too_large"
                  ? "hotRules.limit"
                  : "hotRules.invalid",
              )}
            </p>
          )}
          <div className="grid gap-5 md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[17rem_minmax(0,1fr)]">
            <nav
              aria-label={t("hotRules.services")}
              className={cn(
                "rounded-xl border bg-card p-2",
                selected && "hidden md:block",
              )}
            >
              <div className="flex items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground">
                <span>{t("hotRules.services")}</span>
                <span className="pr-6 md:pr-0">{t("hotRules.count")}</span>
              </div>
              {services.map((k) => (
                <Link
                  key={k}
                  to={"?service=" + k}
                  replace={!!selected}
                  state={{ fromList: !selected || state?.fromList }}
                  aria-current={key === k ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:min-h-10",
                    key === k && "md:bg-muted md:font-semibold",
                  )}
                >
                  <span>{t("routing." + k)}</span>
                  {modified.includes(k) && (
                    <Pencil
                      className="size-3.5 shrink-0"
                      aria-label={t("hotRules.edited")}
                    />
                  )}
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {formatNumber(
                      sets[k].domains.length + sets[k].networks.length,
                    )}
                  </span>
                  <ChevronRight
                    className="size-4 text-muted-foreground md:hidden"
                    aria-hidden
                  />
                </Link>
              ))}
            </nav>
            <div className={cn("min-w-0", !selected && "hidden md:block")}>
              <Button
                variant="ghost"
                size="sm"
                className="mb-3 md:hidden!"
                onClick={() =>
                  state?.fromList
                    ? navigate(-1)
                    : navigate("/admin/routing-rules", { replace: true })
                }
              >
                <ArrowLeft aria-hidden />
                {t("hotRules.backToList")}
              </Button>
              <div
                className="space-y-5 rounded-xl border bg-card p-4 sm:p-6"
                key={key}
              >
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">
                    {t("routing." + key)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t("hotRules.entryHint")}
                  </p>
                </div>
                {fields.map((name) => {
                  if (
                    name === "regions" &&
                    !regionalServices.some((s) => s === key)
                  )
                    return null;
                  return (
                    <div key={name} className="min-w-0 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={"rules-" + name}>
                          {t("hotRules." + name)}
                        </Label>
                        {name !== "regions" && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatNumber(sets[key][name].length)}
                          </span>
                        )}
                      </div>
                      <Textarea
                        id={"rules-" + name}
                        disabled={command.isPending}
                        value={draft[key][name]}
                        onChange={(event) => {
                          setActivated(false);
                          setDraft({
                            ...draft,
                            [key]: {
                              ...draft[key],
                              [name]: event.target.value,
                            },
                          });
                          command.reset();
                        }}
                        spellCheck={false}
                        className={cn(
                          "font-mono text-sm",
                          name === "regions"
                            ? "min-h-10 max-h-40 py-2"
                            : name === "domains"
                              ? "field-sizing-fixed h-64 md:h-72"
                              : "field-sizing-fixed h-24 min-h-24",
                        )}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export function RoutingRulesPage() {
  const query = useCircleQuery("/routing-rules", routingRulesSchema);
  return (
    <QueryView query={query} layout="form">
      {query.data && (
        <RulesEditor current={query.data} reload={() => void query.refetch()} />
      )}
    </QueryView>
  );
}
