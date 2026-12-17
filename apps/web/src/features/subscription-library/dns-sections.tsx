import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Pencil, Trash2, Network, ArrowRight } from "lucide-react";
import {
  dnsPattern,
  type DnsProfile,
  type ClientDns,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import {
  Field,
  Tick,
  Pick,
  ServerEdit,
  RuleEdit,
  type Setting,
} from "./dns-fields";
import {
  dnsMatches,
  splitList,
  lanDomains,
  suffix,
  advancedDns,
} from "./dns-model";
import { domainMatch, type Plan, type Candidate, usage } from "./local-routing";

const columns = "grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3";
export function DnsGeneral({ p, set, plan }: Setting) {
  const { t } = useTranslation();
  const [old, edit] = useState<string>();
  const keys = Object.keys(p.servers);
  const inherit: [string, string] = ["-", t("dnsUI.inherit")];
  const proxy = p["proxy-server"];
  return (
    <>
      <div className={columns}>
        <Pick
          title={t("dnsUI.mode")}
          options={["fake-ip", "redir-host"]}
          value={p.mode}
          onChange={(mode) => {
            if (mode === "fake-ip") set({ ...p, mode });
            else {
              const { "fake-ip-range": _, ...rest } = p;
              set({
                ...rest,
                mode: "redir-host",
                rules: p.rules.map(({ "fake-ip": _, ...r }) => r),
              });
            }
          }}
        />
        <Pick
          title={t("dnsUI.default")}
          options={keys}
          value={p.default}
          onChange={(v) => set({ ...p, default: v })}
        />
        <Pick
          title={t("dnsUI.ipv6")}
          options={[
            ["-", t("dnsUI.auto")],
            ["yes", t("dnsUI.yes")],
            ["no", t("dnsUI.no")],
          ]}
          value={p.ipv6 === undefined ? "-" : p.ipv6 ? "yes" : "no"}
          onChange={(v) =>
            set({ ...p, ipv6: v === "-" ? undefined : v === "yes" })
          }
        />
        <Pick
          title={t("dnsUI.proxy")}
          options={[inherit, ...keys]}
          value={proxy ?? "-"}
          onChange={(v) =>
            set({ ...p, "proxy-server": v === "-" ? undefined : v })
          }
        />
        <Pick
          title={t("dnsUI.directResolver")}
          options={[inherit, ...keys]}
          value={p.direct ?? "-"}
          onChange={(v) => set({ ...p, direct: v === "-" ? undefined : v })}
        />
        <Field title={t("dnsUI.bootstrap")}>
          <Input
            aria-label={t("dnsUI.bootstrap")}
            placeholder="223.5.5.5, 119.29.29.29"
            defaultValue={p.bootstrap?.join(", ") ?? ""}
            onChange={(e) =>
              set({
                ...p,
                bootstrap: e.target.value.trim()
                  ? splitList(e.target.value)
                  : undefined,
              })
            }
          />
        </Field>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("dnsUI.bootstrapHint")}{" "}
        {p.mode === "fake-ip" &&
          (p["fake-ip-range"] || p.rules.some((r) => r["fake-ip"] === false)) &&
          t("dnsUI.modeHint")}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <strong>
          {t("dnsUI.servers")} · {keys.length}
        </strong>
        <Button
          size="sm"
          type="button"
          variant="outline"
          disabled={keys.length >= 16}
          onClick={() => edit("")}
        >
          <Plus />
          {t("dnsUI.addServer")}
        </Button>
      </div>
      <div className="divide-y rounded-xl border">
        {Object.entries(p.servers).map(([k, s]) => {
          const n = p.rules.filter((r) => r.server === k).length;
          const used =
            n > 0 ||
            [p.default, proxy, p.direct, p.fallback?.server].includes(k);
          const group = plan?.groups.find((g) => g.id === s.via);
          return (
            <div
              className="grid min-w-0 items-center gap-2 p-3 md:grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)_minmax(6rem,1fr)_auto]"
              key={k}
            >
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <strong>{k}</strong>
                <div className="text-xs text-muted-foreground">
                  {[
                    p.default === k ? t("dnsUI.default") : "",
                    proxy === k ? t("dnsUI.proxy") : "",
                    p.direct === k ? t("dnsUI.directResolver") : "",
                    p.fallback?.server === k ? t("dnsUI.fallback") : "",
                    n ? t("dnsUI.count", { n }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <div className="min-w-0 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                {s.nameservers.map((v, i) => (
                  <div key={i}>{v}</div>
                ))}
              </div>
              <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
                <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                {!s.via || s.via === "DIRECT"
                  ? t("dnsUI.direct")
                  : s.via === "RULES"
                    ? t("dnsUI.viaRules")
                    : (group?.name ?? t("dnsUI.lost"))}
              </span>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("dnsUI.editServer") + " · " + k}
                  onClick={() => edit(k)}
                >
                  <Pencil />
                  {t("dnsUI.edit")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={used}
                  title={used ? t("dnsUI.inUse") : undefined}
                  aria-label={t("composer.delete") + " · " + k}
                  onClick={() => {
                    const { [k]: _, ...servers } = p.servers;
                    set({ ...p, servers });
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {old !== undefined && (
        <ServerEdit
          old={old}
          p={p}
          set={set}
          plan={plan}
          close={() => edit(undefined)}
        />
      )}
    </>
  );
}

export function DnsRules({ p, set }: Setting) {
  const { t } = useTranslation();
  const [edit, open] = useState<{ index: number; addon?: string }>();
  const [query, search] = useState("");
  const [notice, message] = useState("");
  const addLan = () => {
    const seen = new Set(p.rules.map(dnsPattern));
    const domains = lanDomains.filter((d) => !seen.has("+." + d));
    const system = Object.keys(p.servers).find((k) =>
      p.servers[k].nameservers.includes("system"),
    );
    let k = "local";
    for (let i = 2; Object.hasOwn(p.servers, k); i++) k = "local" + i;
    if (domains.length)
      set({
        ...p,
        servers: system
          ? p.servers
          : { ...p.servers, [k]: { nameservers: ["system"] } },
        rules: [
          ...domains.map((d) => suffix(d, system ?? k, p.mode === "fake-ip")),
          ...p.rules,
        ],
      });
    message(
      t("dnsUI.inserted", {
        n: domains.length,
        skip: lanDomains.length - domains.length,
      }),
    );
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">{t("dnsUI.addons")}</strong>
        {["lan", "tailscale", "company", "gfw"].map((addon) => (
          <Button
            key={addon}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              message("");
              search("");
              if (addon === "lan") addLan();
              else open({ index: p.rules.length, addon });
            }}
          >
            <Plus />
            {t("dnsUI." + addon)}
          </Button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-0 flex-1 basis-52"
          aria-label={t("dnsUI.search")}
          placeholder={t("dnsUI.search")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          onClick={() => open({ index: p.rules.length })}
        >
          <Plus />
          {t("dnsUI.addRule")}
        </Button>
      </div>
      <div className="divide-y rounded-xl border">
        {p.rules.map((r, i) => {
          const pattern = dnsPattern(r);
          if (
            ![pattern, r.server]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase())
          )
            return null;
          return (
            <div
              key={i}
              className="grid min-w-0 items-center gap-1 p-3 [overflow-wrap:anywhere] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(7rem,1fr)_auto]"
            >
              <span className="font-mono text-sm">{pattern}</span>
              <strong>{r.server}</strong>
              <span className="text-xs text-muted-foreground">
                {t(r["fake-ip"] === false ? "dnsUI.realIP" : "dnsUI.auto")}
              </span>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("dnsUI.editRule") + " · " + pattern}
                  onClick={() => open({ index: i })}
                >
                  <Pencil />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("composer.delete") + " · " + pattern}
                  onClick={() =>
                    set({ ...p, rules: p.rules.filter((_, n) => n !== i) })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          );
        })}
        <div className="flex justify-between gap-1 bg-muted/30 p-3 [overflow-wrap:anywhere]">
          <span>{t("dnsUI.other")}</span>
          <strong>{p.default}</strong>
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("dnsUI.priority")}
      </p>
      {edit && (
        <RuleEdit {...edit} p={p} set={set} close={() => open(undefined)} />
      )}
    </>
  );
}
export function DnsAdvanced({ p, set }: Setting) {
  const { t } = useTranslation();
  const f = p.fallback;
  const [domains, write] = useState("");
  const [hosts, text] = useState(
    Object.entries(p.hosts ?? {})
      .map(([n, v]) => n + " " + v)
      .join("\n"),
  );
  const list = splitList(domains.toLowerCase()).map((d) =>
    d.replace(/^\+\./, ""),
  );
  const addReal = () => {
    const rules = [...p.rules];
    for (const d of list) {
      const index = rules.findIndex((r) => r["domain-suffix"] === d);
      if (index < 0) rules.push(suffix(d, p.default, true));
      else rules[index] = { ...rules[index], "fake-ip": false };
    }
    set({ ...p, rules });
    write("");
  };
  return (
    <>
      {p.mode === "fake-ip" && (
        <div className="grid gap-3">
          <strong>Fake-IP</strong>
          <Field title={t("dnsUI.range")}>
            <Input
              aria-label={t("dnsUI.range")}
              placeholder="198.18.0.1/16"
              value={p["fake-ip-range"] ?? ""}
              onChange={(e) =>
                set({ ...p, "fake-ip-range": e.target.value || undefined })
              }
            />
          </Field>
          <div className="flex flex-wrap gap-1">
            {p.rules.map(
              (r, i) =>
                r["fake-ip"] === false && (
                  <Button
                    key={i}
                    size="sm"
                    type="button"
                    variant="secondary"
                    className="h-auto max-w-full whitespace-normal break-all"
                    onClick={() =>
                      set({
                        ...p,
                        rules: p.rules.map((x, j) =>
                          i === j ? { ...x, "fake-ip": undefined } : x,
                        ),
                      })
                    }
                  >
                    {dnsPattern(r)} ×
                  </Button>
                ),
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              className="min-w-0 flex-1 basis-48"
              aria-label={t("dnsUI.exclusions")}
              placeholder={t("dnsUI.exclusions")}
              value={domains}
              onChange={(e) => write(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              disabled={!list.length}
              onClick={addReal}
            >
              {t("dnsUI.realIP")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("dnsUI.exclusionHint")}
          </p>
        </div>
      )}
      <div className={columns}>
        <Pick
          title={t("dnsUI.fallback")}
          value={f?.server ?? "-"}
          options={[
            ["-", t("dnsUI.no")],
            ...Object.keys(p.servers).filter((n) => n !== p.default),
          ]}
          onChange={(v) =>
            set({
              ...p,
              fallback:
                v === "-"
                  ? undefined
                  : {
                      geoip: true,
                      country: "CN",
                      domains: [],
                      ipcidr: [],
                      ...f,
                      server: v,
                    },
            })
          }
        />
        <Pick
          title={t("dnsUI.cache")}
          options={[["-", t("dnsUI.auto")], "lru", "arc"]}
          value={p["cache-algorithm"] ?? "-"}
          onChange={(v) =>
            set({
              ...p,
              "cache-algorithm":
                v === "arc" ? "arc" : v === "lru" ? "lru" : undefined,
            })
          }
        />
      </div>
      {f && (
        <p className="text-xs text-muted-foreground">
          {t("dnsUI.fallbackHint")}
        </p>
      )}
      {f && (
        <div className={columns}>
          <Tick
            label={t("dnsUI.geoip")}
            value={f.geoip}
            change={(v) => set({ ...p, fallback: { ...f, geoip: v } })}
          />
          <Field title={t("dnsUI.country")}>
            <Input
              maxLength={2}
              aria-label={t("dnsUI.country")}
              value={f.country}
              onChange={(e) =>
                set({
                  ...p,
                  fallback: { ...f, country: e.target.value.toUpperCase() },
                })
              }
            />
          </Field>
          {(["domains", "ipcidr"] as const).map((k) => (
            <Field key={k} title={t("dnsUI." + k)}>
              <Input
                aria-label={t("dnsUI." + k)}
                defaultValue={f[k].join(", ")}
                onChange={(e) =>
                  set({
                    ...p,
                    fallback: { ...f, [k]: splitList(e.target.value) },
                  })
                }
              />
            </Field>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-4">
        <Tick
          label={t("dnsUI.systemHosts")}
          value={p["use-system-hosts"] ?? true}
          change={(v) =>
            set({ ...p, "use-system-hosts": v ? undefined : false })
          }
        />
        <Tick
          label={t("dnsUI.h3")}
          value={!!p["prefer-h3"]}
          change={(v) => set({ ...p, "prefer-h3": v || undefined })}
        />
      </div>
      <Field title={t("dnsUI.hosts")}>
        <Textarea
          aria-label={t("dnsUI.hosts")}
          value={hosts}
          placeholder="nas.home.arpa 192.168.1.10"
          onChange={(e) => {
            const v = e.target.value;
            text(v);
            const rows = v
              .trim()
              .split(/\n/)
              .map((l) => l.trim().split(/\s+/))
              .filter((l) => l[0]);
            const next = Object.fromEntries(
              rows.map((row) => [row[0], row.slice(1).join(" ")]),
            );
            set({
              ...p,
              hosts: rows.length
                ? {
                    ...next,
                    ...(Object.keys(next).length < rows.length
                      ? { "": "" }
                      : {}),
                  }
                : undefined,
            });
          }}
        />
      </Field>
    </>
  );
}
export function DnsTrace({
  value,
  plan,
  nodes,
  domain,
}: {
  value?: ClientDns;
  plan?: Plan;
  nodes: Candidate[];
  domain?: string;
}) {
  const { t } = useTranslation();
  const [input, write] = useState("");
  const host = (domain ?? input).trim().toLowerCase().replace(/\.$/, "");
  const p = advancedDns(value);
  const hit = dnsMatches(p, host);
  const s = p.servers[hit.server];
  const index = plan ? domainMatch(plan.rules, host) : -1;
  const i = index < 0 ? (plan?.rules.length ?? 0) - 1 : index;
  const rule = plan?.rules[i];
  const routeUnknown =
    !plan ||
    plan.rules
      .slice(0, i)
      .some((r) => r.type !== "DOMAIN" && r.type !== "DOMAIN-SUFFIX");
  const policy = rule?.policy;
  const group = plan?.groups.find(
    (g) => policy?.kind === "group" && g.id === policy.id,
  );
  const via = s?.via;
  const unknown = t("dnsUI.runtime");
  const result = [
    [
      t("dnsUI.match"),
      !value
        ? unknown
        : hit.staticHost
          ? "Hosts"
          : hit.rule
            ? dnsPattern(hit.rule)
            : hit.unknown
              ? unknown
              : t("dnsUI.default"),
    ],
    [
      t("dnsUI.resolver"),
      hit.staticHost
        ? p.hosts?.[host]
        : !value || !s || (hit.unknown && !hit.rule)
          ? unknown
          : hit.server + " · " + s.nameservers.join(" / "),
    ],
    [
      t("dnsUI.via"),
      hit.staticHost
        ? t("dnsUI.noQuery")
        : !value || !s || (hit.unknown && !hit.rule)
          ? unknown
          : via === "RULES"
            ? t("dnsUI.viaRules")
            : s.nameservers[0] === "system"
              ? t("dnsUI.system")
              : !via || via === "DIRECT"
                ? t("dnsUI.direct")
                : (plan?.groups.find((g) => g.id === via)?.name ??
                  t("dnsUI.lost")),
    ],
    [
      "Fake-IP",
      !value
        ? unknown
        : p.mode === "redir-host" || hit.real
          ? t("dnsUI.realIP")
          : hit.unknown &&
              p.rules.some(
                (r) => r["fake-ip"] === false && (r.geosite || r["rule-set"]),
              )
            ? unknown
            : t("dnsUI.yes"),
    ],
    [
      t("dnsUI.route"),
      !host || routeUnknown || !rule
        ? unknown
        : "#" +
          (i + 1) +
          " " +
          rule.type +
          " → " +
          (group
            ? group.name +
              " · " +
              t("composer." + group.type) +
              " · " +
              t("copyFlow.hits", {
                n: usage(plan!, nodes).groups.get(group.id)?.size ?? 0,
              })
            : policy?.kind === "builtin"
              ? policy.name
              : policy?.kind === "node"
                ? (nodes.find((n) => n.ref === policy.ref)?.name ?? unknown)
                : unknown),
    ],
  ];
  return (
    <div className="grid min-w-0 content-start gap-3 rounded-xl border bg-muted/20 p-4 text-sm [overflow-wrap:anywhere]">
      {domain === undefined && (
        <>
          <strong className="flex items-center gap-2">
            <Network className="size-4" />
            {t("dnsUI.trace")}
          </strong>
          <Input
            type="search"
            value={input}
            aria-label={t("dnsUI.test")}
            placeholder="www.example.com"
            onChange={(e) => write(e.target.value)}
          />
        </>
      )}
      {host && (
        <dl className="grid min-w-0 gap-2">
          {result.map(([label, v]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="m-0">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {host &&
          value &&
          !hit.staticHost &&
          !hit.rule &&
          hit.unknown &&
          t("dnsUI.otherwise", { name: p.default })}{" "}
        {t("dnsUI.traceHint")}
      </p>
    </div>
  );
}
