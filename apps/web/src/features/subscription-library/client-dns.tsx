import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Globe,
  BookmarkPlus,
  Layers,
  Check,
  Trash2,
} from "lucide-react";
import {
  dnsProfileSchema,
  recommendedDns,
  dnsCompatibility,
  clientDnsSchema,
  type ClientDns,
  type DnsProfile,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import {
  dnsYaml,
  parseDnsYaml,
} from "@palsproxy/subscriptions/subscription-yaml";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Input } from "../../components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { CopySource } from "./copy-source";
import { DnsGeneral, DnsRules, DnsAdvanced, DnsTrace } from "./dns-sections";
import { advancedDns, dnsPreset, dnsPresets, dnsChoices } from "./dns-model";
import { resolvers, resolverKey } from "./profile-presets";
import { useSavedDns } from "./dns-saved";
import type { Plan, Candidate } from "./local-routing";

export function LocalDnsList({
  choose,
}: {
  choose: (id: string, name: string, p: DnsProfile) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const local = useSavedDns();
  const [deleting, ask] = useState("");
  if (!local.items.length) return null;
  return (
    <div className="grid gap-2">
      <strong>{t("dnsUI.mine")}</strong>
      {local.items.map((v) => (
        <div className="flex flex-wrap items-center gap-2" key={v.id}>
          <span className="mr-auto break-all">
            {v.name} · {v.profile.mode}
          </span>
          {choose(v.id, v.name, v.profile)}
          <Button
            variant="ghost"
            type="button"
            size="sm"
            aria-label={t("composer.delete") + " " + v.name}
            onClick={() => {
              if (deleting === v.id) {
                local.update((items) => items.filter((i) => i.id !== v.id));
                ask("");
              } else ask(v.id);
            }}
          >
            {deleting === v.id ? t("dnsUI.confirmDelete") : <Trash2 />}
          </Button>
        </div>
      ))}
      {local.failed && <p role="alert">{t("dnsUI.storageError")}</p>}
    </div>
  );
}
function label(
  value: ClientDns | undefined,
  t: ReturnType<typeof useTranslation>["t"],
) {
  return typeof value === "object"
    ? value.mode + " · " + t("dnsUI.count", { n: value.rules.length })
    : resolverKey(value) === "custom"
      ? value
      : t("clientDns." + resolverKey(value));
}
export default function DnsEditor({
  value,
  initial,
  exclude,
  plan,
  nodes,
  target,
  close,
  apply,
  disabled,
}: {
  value?: ClientDns;
  initial?: string;
  exclude?: string;
  plan?: Plan;
  nodes: Candidate[];
  target: SubscriptionTarget;
  close: () => void;
  apply: (v?: ClientDns) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const local = useSavedDns();
  const start = initial?.startsWith("local-")
    ? local.items.find((it) => it.id === initial.slice(6))?.profile
    : undefined;
  const [next, select] = useState<ClientDns | undefined>(
    () =>
      start ??
      (initial && initial !== "other" && !initial.startsWith("local-")
        ? dnsPreset(initial)
        : value),
  );
  const [menu, open] = useState(
    initial === "other"
      ? "copy"
      : initial?.startsWith("local-") && !start
        ? "presets"
        : "",
  );
  const [name, rename] = useState("");
  const [notice, message] = useState("");
  const [tab, show] = useState("general");
  const [source, code] = useState("");
  const [rewrite, refresh] = useState(0);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  const yaml =
    tab === "yaml"
      ? source.trim()
        ? parseDnsYaml(source)
        : { dns: undefined }
      : undefined;
  const current = yaml && "dns" in yaml ? yaml.dns : next;
  const recommended = current === "recommended";
  const structured = recommended || typeof current === "object";
  const p = advancedDns(current, target);
  const parsed = dnsProfileSchema.safeParse(p);
  const problem = parsed.success ? undefined : parsed.error.issues[0];
  const issue =
    yaml && "error" in yaml
      ? yaml.error
      : problem
        ? problem.message.startsWith("dns_")
          ? problem.message
          : "dns_yaml"
        : undefined;
  const compatibility = (format: string) =>
    structured && !issue
      ? dnsCompatibility(
          recommended ? recommendedDns(format) : p,
          format,
          plan?.groups ?? [],
        )
      : undefined;
  const incompatible = compatibility(target);
  const dirty = JSON.stringify(current) !== JSON.stringify(value) || !!issue;
  const guard = useUnsavedChanges(dirty);
  const exit = () => (dirty ? open("discard") : close());
  const set = (v: ClientDns | undefined) => {
    select(v);
    message("");
  };
  const choose = (v?: ClientDns) => {
    set(v);
    show("general");
    open("");
    refresh((n) => n + 1);
  };
  const [custom, ip] = useState(
    typeof value === "string" && resolverKey(value) === "custom" ? value : "",
  );
  const allowed =
    clientDnsSchema.safeParse(custom).success &&
    custom !== "recommended" &&
    custom !== "system" &&
    custom !== "cloudflare-doh";

  const args = { p, plan, set };
  const yamlText = () => (next === undefined ? "" : dnsYaml(next));
  const other = menu === "copy";
  const canApply = !issue && !incompatible && !disabled;
  return (
    <section
      ref={top}
      aria-label={t("dnsUI.title")}
      className="panel grid min-w-0 scroll-mt-24 gap-5 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t("dnsUI.back")}
          onClick={exit}
        >
          <ArrowLeft />
        </Button>
        <div className="mr-auto">
          <h2 className="flex items-center gap-2">
            <Globe className="size-5" />
            {t("dnsUI.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {label(current, t)}
            {structured
              ? " · " +
                t("dnsUI.serverCount", { n: Object.keys(p.servers).length })
              : ""}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!structured || !!issue || !!incompatible}
          onClick={() => {
            rename("");
            open("save");
          }}
        >
          <BookmarkPlus />
          {t("reuse.save")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => open("presets")}
        >
          <Layers />
          {t("dnsUI.presets")}
        </Button>
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (tab === "yaml") {
            if (issue) return;
            select(current);
          }
          if (v === "yaml") code(yamlText());
          show(v);
        }}
      >
        <TabsList
          variant="line"
          className="h-auto max-w-full flex-wrap justify-start"
        >
          {["general", "rules", "advanced", "yaml"].map((k) => (
            <TabsTrigger
              key={k}
              value={k}
              disabled={tab === "yaml" && !!issue && k !== "yaml"}
              className="min-h-10 px-2!"
            >
              {t("dnsUI." + k)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {notice && <p role="status">{notice}</p>}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,25%)]">
        <div key={rewrite} className="grid min-w-0 gap-4">
          {recommended && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs leading-5 text-muted-foreground">
              <p className="min-w-0 flex-1 basis-56">
                {t("clientDns.recommendedHint")} {t("dnsUI.customizeHint")}
              </p>
              {tab === "yaml" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => code(dnsYaml(p))}
                >
                  {t("dnsUI.expandYaml")}
                </Button>
              )}
            </div>
          )}
          {!structured && tab !== "yaml" && (
            <div className="grid gap-2 rounded-xl border bg-muted/20 p-4">
              <strong>{t("dnsUI.simple")}</strong>
              <p className="text-muted-foreground">{t("dnsUI.expandHint")}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => choose("recommended")}
                >
                  {t("clientDns.recommended")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => set(p)}
                >
                  {t("dnsUI.expand")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => open("copy")}
                >
                  {t("copyFlow.dnsFrom")}
                </Button>
              </div>
            </div>
          )}
          {tab === "yaml" ? (
            <>
              <p className="text-xs text-muted-foreground">
                {t("dnsUI.yamlHint")}
              </p>
              <Textarea
                aria-label="DNS YAML"
                placeholder="dns: system"
                spellCheck={false}
                value={source}
                onChange={(e) => code(e.target.value)}
                className="h-[48dvh] min-h-80 field-sizing-fixed! overflow-auto font-mono text-sm"
              />
              <Button
                type="button"
                variant="outline"
                className="justify-self-start"
                onClick={() => {
                  code(yamlText());
                  show("general");
                }}
              >
                {t("dnsUI.resetYaml")}
              </Button>
            </>
          ) : tab === "general" ? (
            structured ? (
              <DnsGeneral {...args} />
            ) : (
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {Object.keys(resolvers).map((k) => (
                  <Button
                    key={k}
                    type="button"
                    variant={
                      resolverKey(next as string | undefined) === k
                        ? "secondary"
                        : "outline"
                    }
                    className="h-auto min-h-16 items-start justify-start whitespace-normal text-left"
                    onClick={() => choose(dnsPreset(k))}
                  >
                    <span>
                      {t("clientDns." + k)}
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">
                        {t("clientDns." + k + "Hint")}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            )
          ) : tab === "rules" ? (
            <DnsRules {...args} />
          ) : (
            <DnsAdvanced {...args} />
          )}
          {tab === "general" && !structured && (
            <div className="flex gap-2">
              <Input
                aria-label={t("clientDns.address")}
                value={custom}
                placeholder={t("clientDns.address")}
                onChange={(e) => ip(e.target.value)}
              />
              <Button
                type="button"
                disabled={!allowed}
                variant="outline"
                onClick={() => choose(custom)}
              >
                {t("clientDns.custom")}
              </Button>
            </div>
          )}
        </div>
        <aside className="grid min-w-0 gap-4">
          {!issue && (
            <DnsTrace
              value={recommended ? p : current}
              nodes={nodes}
              plan={plan}
            />
          )}
          <div className="grid min-w-0 gap-2 rounded-xl border p-4">
            <strong>{t("dnsUI.compat")}</strong>
            {["clash-meta", "sing-box", "surge"].map((id, i) => {
              const why = compatibility(id);
              return (
                <div className="grid min-w-0 gap-1 text-xs" key={id}>
                  <span className="flex items-center gap-2">
                    {["Mihomo", "sing-box", "Surge"][i]}
                    {target === id ? " · " + t("dnsUI.current") : ""}
                    {!why && !issue && <Check className="ml-auto size-3.5" />}
                  </span>
                  {why && (
                    <span className="text-muted-foreground">
                      {t("errors." + why)}
                    </span>
                  )}
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">
              {t("dnsUI.compatHint")}
            </p>
          </div>
        </aside>
      </div>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t bg-background py-3">
        <div className="mr-auto min-w-0 flex-1 basis-full sm:basis-48 text-xs text-muted-foreground">
          {issue || incompatible ? (
            <p role="alert" className="text-destructive">
              {t("errors." + (issue ?? incompatible))}{" "}
              {yaml && "path" in yaml ? yaml.path : problem?.path.join(".")}
            </p>
          ) : (
            t("dnsUI.pending")
          )}
        </div>
        <Button type="button" variant="outline" onClick={exit}>
          {t("interaction.cancel")}
        </Button>
        <Button
          type="button"
          disabled={!dirty || !canApply}
          onClick={() => guard.saved(() => apply(current))}
        >
          {t("clientDns.apply")}
        </Button>
      </div>
      <Dialog
        open={!!menu}
        onOpenChange={(v) => {
          if (!v) open("");
        }}
      >
        <DialogContent className="max-h-[86dvh] overflow-auto sm:max-w-xl [&>*]:min-w-0">
          {menu === "save" ? (
            <>
              <DialogTitle>{t("reuse.save")}</DialogTitle>
              <DialogDescription>{t("dnsUI.localHelp")}</DialogDescription>
              <Input
                value={name}
                aria-label={t("reuse.name")}
                placeholder={t("reuse.name")}
                maxLength={60}
                onChange={(e) => rename(e.target.value)}
              />
              {local.failed && <p role="alert">{t("dnsUI.storageError")}</p>}
              <DialogFooter>
                <Button
                  type="button"
                  disabled={
                    !name.trim() ||
                    local.items.some((it) => it.name === name.trim())
                  }
                  onClick={() => {
                    if (
                      local.update((items) => [
                        ...items,
                        {
                          id: crypto.randomUUID(),
                          name: name.trim(),
                          profile: p,
                        },
                      ])
                    ) {
                      open("");
                      message(t("dnsUI.saved"));
                    }
                  }}
                >
                  {t("dnsUI.localSave")}
                </Button>
              </DialogFooter>
            </>
          ) : menu === "discard" ? (
            <>
              <DialogTitle>{t("dnsUI.discard")}</DialogTitle>
              <DialogDescription>{t("dnsUI.discardHelp")}</DialogDescription>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => open("")}
                >
                  {t("dnsUI.keep")}
                </Button>
                <Button type="button" onClick={() => guard.saved(close)}>
                  {t("dnsUI.leave")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogTitle>{t("dnsUI.presets")}</DialogTitle>
              <DialogDescription>{t("dnsUI.presetHint")}</DialogDescription>
              <Button
                type="button"
                variant="outline"
                onClick={() => open(other ? "presets" : "copy")}
              >
                {t("copyFlow.dnsFrom")}
              </Button>
              {other ? (
                <CopySource
                  subscriptions
                  exclude={exclude}
                  dns={(v) => (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => choose(v)}
                    >
                      {t("copyFlow.pickDns", { name: label(v, t) })}
                    </Button>
                  )}
                />
              ) : (
                <>
                  <LocalDnsList
                    choose={(id, name, p) => (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => choose(p)}
                      >
                        {t("dnsUI.use")}
                      </Button>
                    )}
                  />
                  <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                    {dnsChoices.map((k) => {
                      const base = (dnsPresets as readonly string[]).includes(k)
                        ? "dnsUI."
                        : "clientDns.";
                      return (
                        <Button
                          key={k}
                          type="button"
                          variant="outline"
                          className="h-auto min-h-16 items-start justify-start whitespace-normal py-3 text-left"
                          onClick={() => choose(dnsPreset(k))}
                        >
                          <span>
                            {t(base + k)}
                            <span className="mt-1 block text-xs font-normal leading-5 text-muted-foreground">
                              {t(base + k + "Hint")}
                            </span>
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
