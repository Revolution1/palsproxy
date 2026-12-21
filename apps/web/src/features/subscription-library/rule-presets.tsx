import { Tick } from "./dns-fields";
import { Input } from "../../components/ui/input";
import { advancedDns, tailnetDns } from "./dns-model";
import { useDnsLink } from "./dns-link";
import type { ClientDns, DnsProfile } from "@palsproxy/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Network, RefreshCw, Route, ShieldCheck, Layers } from "lucide-react";
import { CopySource } from "./copy-source";
import { formatNumber } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogContent,
  DialogFooter,
} from "../../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { type Plan, type Policy, type Rule } from "./local-routing";
import {
  insertConditions,
  rulePresets,
  presetKeys,
  type Preset,
} from "./profile-presets";

type Props = {
  smart?: boolean;
  initial?: string;
  exclude?: string;
  plan: Plan;
  singBox: boolean;
  dns?: ClientDns;
  apply: (rules: Rule[], index: number, dns?: DnsProfile) => void;
};
const icons = {
  lan: Network,
  loop: ShieldCheck,
  tailscale: Route,
  gfw: RefreshCw,
};

export function RulePresets({
  disabled,
  ...props
}: Props & { disabled: boolean }) {
  const { t } = useTranslation();
  const [open, show] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => show(true)}
      >
        <Layers />
        {t("rulePacks.title")}
      </Button>
      <Dialog open={open} onOpenChange={show}>
        {open && <Picker {...props} close={() => show(false)} />}
      </Dialog>
    </>
  );
}
type Condition = Parameters<typeof insertConditions>[1][number];
export function Picker(props: Props & { close: () => void }) {
  const { t } = useTranslation();
  const [tab, changeTab] = useState(
    props.initial === "other"
      ? "other"
      : props.initial?.includes(":")
        ? "library"
        : "common",
  );
  const [preset, choose] = useState<Preset>(
    presetKeys.find((k) => k === props.initial) ?? "lan",
  );
  return (
    <DialogContent className="max-h-[90dvh] min-w-0 overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
      <div className="grid gap-1">
        <DialogTitle>{t("rulePacks.title")}</DialogTitle>
        <DialogDescription>
          {t(props.smart ? "reuse.fromSimple" : "rulePacks.hint")}
        </DialogDescription>
      </div>
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="common">{t("rulePacks.common")}</TabsTrigger>
          <TabsTrigger value="library">{t("copyFlow.mine")}</TabsTrigger>
          <TabsTrigger value="other">{t("copyFlow.other")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "common" ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {presetKeys.map((k) => {
              const Icon = icons[k];
              return (
                <Button
                  key={k}
                  variant="outline"
                  type="button"
                  aria-pressed={preset === k}
                  onClick={() => choose(k)}
                  className="h-auto min-w-0 flex-wrap justify-start gap-2 px-3 py-2.5 text-left whitespace-normal aria-pressed:border-foreground aria-pressed:bg-muted"
                >
                  <Icon aria-hidden />
                  {t("rulePacks." + k)}
                  <span className="ml-auto text-xs font-normal text-muted-foreground">
                    {k === "gfw"
                      ? t("rulePacks.daily")
                      : formatNumber(rulePresets[k].length)}
                  </span>
                </Button>
              );
            })}
          </div>
          <p className="text-sm text-muted-foreground">
            {t("rulePacks." + preset + "Hint")}
          </p>
          <Insert
            {...props}
            key={preset}
            tailscale={preset === "tailscale"}
            conditions={rulePresets[preset]}
            initial={preset === "gfw" ? undefined : "DIRECT"}
          />
        </>
      ) : (
        <CopySource
          key={tab}
          subscriptions={tab === "other"}
          exclude={props.exclude}
          initial={
            tab === "library" && props.initial?.includes(":")
              ? props.initial
              : undefined
          }
        >
          {(plan) => <FromLibrary {...props} source={plan} />}
        </CopySource>
      )}
    </DialogContent>
  );
}

function FromLibrary(props: Props & { source: Plan; close: () => void }) {
  const { t } = useTranslation();
  const [scope, setScope] = useState("");
  const plan = props.source;
  const buckets = new Map<
    string,
    { name: string; conditions: Condition[]; initial?: string }
  >();
  for (const rule of plan?.rules ?? []) {
    if (rule.type === "MATCH") continue;
    const p = rule.policy;
    const key = JSON.stringify(p);
    if (!buckets.has(key))
      buckets.set(key, {
        name:
          p.kind === "builtin"
            ? p.name
            : p.kind === "group"
              ? (plan!.groups.find((g) => g.id === p.id)?.name ?? p.id)
              : t("rulePacks.fixed", { n: buckets.size + 1 }),
        initial: p.kind === "builtin" ? p.name : undefined,
        conditions: [],
      });
    const { policy: _policy, comment: _comment, ...match } = rule;
    buckets.get(key)!.conditions.push(match);
  }
  const current = buckets.get(scope);
  return (
    <>
      {!buckets.size ? (
        <p className="text-sm">{t("rulePacks.noRules")}</p>
      ) : (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="pack-scope">{t("rulePacks.scope")}</Label>
            <SelectField
              id="pack-scope"
              value={current ? scope : "-"}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="-" disabled>
                {t("rulePacks.scope")}
              </option>
              {[...buckets].map(([key, b]) => (
                <option key={key} value={key}>
                  {b.name} · {formatNumber(b.conditions.length)}
                </option>
              ))}
            </SelectField>
          </div>
          {current && <Insert {...props} key={scope} {...current} />}
        </>
      )}
    </>
  );
}
function Insert({
  dns,
  conditions,
  tailscale,
  initial,
  plan,
  singBox,
  apply,
  close,
}: Props & { conditions: Condition[]; tailscale?: boolean; initial?: string; close: () => void }) {
  const { t } = useTranslation();
  const [outlet, setOutlet] = useState(initial ?? "#" + plan.groups[0].id);
  const hasGeo = plan.rules.some(r => r.type === "GEOIP");
  const [position, setPosition] = useState(
    conditions.some(c => c.type === "RULE-SET" && c.value === "gfwlist")
      ? hasGeo ? "geoip" : "last" : "first",
  );
  const [sync, setSync] = useState(true);
  const [tailnet, setTailnet] = useState("");
  const policy: Policy = outlet.startsWith("#")
    ? { kind: "group", id: outlet.slice(1) }
    : { kind: "builtin", name: outlet as "DIRECT" | "REJECT" };
  const { added, rules, index } = insertConditions(
    plan.rules,
    conditions,
    policy,
    position === "geoip" ? "geoip" : position === "first",
  );
  const problem =
    rules.length > 2000
      ? "reuse.limit"
      : singBox && added.some((r) => r.type === "GEOIP")
        ? "errors.sing_box_unsupported_geoip"
        : undefined;
  const link = useDnsLink(dns, added);
  const local = tailscale && outlet === "DIRECT";
  const profile = local && sync ? tailnetDns(advancedDns(dns), tailnet) : undefined;
  const invalid = local ? sync && !profile : link.invalid;
  const dnsOnly = !!profile && JSON.stringify(profile) !== JSON.stringify(dns) && !added.length;
  const remote = added.some(
    (r) => r.type === "RULE-SET" && r.value === "gfwlist",
  );
  return (
    <>
      <div className="min-h-20 max-h-36 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs">
        {(added.length ? added : conditions).map(
          (r, i) =>
            r.type !== "MATCH" && (
              <div className="break-all py-0.5" key={i}>
                {r.type},{r.value}
              </div>
            ),
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pack-outlet">{t("composer.outlet")}</Label>
          <SelectField
            id="pack-outlet"
            value={outlet}
            onChange={(e) => setOutlet(e.target.value)}
          >
            <option value="DIRECT">DIRECT</option>
            <option value="REJECT">REJECT</option>
            {plan.groups.map((g) => (
              <option key={g.id} value={"#" + g.id}>
                {g.name}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pack-position">{t("rulePacks.position")}</Label>
          <SelectField
            id="pack-position"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          >
            <option value="first">{t("rulePacks.first")}</option>
            {hasGeo && <option value="geoip">{t("rulePacks.beforeGeo")}</option>}
            <option value="last">{t("rulePacks.last")}</option>
          </SelectField>
        </div>
      </div>
      {local ? (
        <div className="grid gap-1">
          <Tick label={t("rulePacks.magicDns")} value={sync} change={setSync} />
          {sync && <>
            <Label htmlFor="pack-tailnet">{t("rulePacks.tailnet")}</Label>
            <Input id="pack-tailnet" value={tailnet} placeholder="example.ts.net"
              aria-invalid={invalid} onChange={e => setTailnet(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("rulePacks.tailnetHint")}</p>
            {invalid && <p role="alert" className="text-sm text-destructive">{t("rulePacks.tailnetError")}</p>}
          </>}
        </div>
      ) : link.control}
      {remote &&
        JSON.stringify(policy) ===
          JSON.stringify(plan.rules.at(-1)?.policy) && (
          <p className="text-sm text-muted-foreground">{t("rulePacks.same")}</p>
        )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {t(problem)}
        </p>
      )}
      <DialogFooter className="flex-wrap sm:items-center">
        {conditions.length > added.length && (
          <span role="status" className="mr-auto text-xs text-muted-foreground">
            {t("rulePacks.skip", { count: conditions.length - added.length })}
          </span>
        )}
        <Button type="button" variant="outline" onClick={close}>
          {t("interaction.cancel")}
        </Button>
        <Button
          type="button"
          disabled={(!added.length && !dnsOnly) || !!problem || invalid}
          onClick={() => {
            apply(rules, index, local ? profile : link.dns);
            close();
          }}
        >
          {dnsOnly ? t("rulePacks.dnsOnly") : t("rulePacks.add", { count: added.length })}
        </Button>
      </DialogFooter>
    </>
  );
}
