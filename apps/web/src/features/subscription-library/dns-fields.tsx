import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CheckField, SelectField } from "../../components/fields";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../components/ui/dialog";
import {
  dnsProfileSchema,
  dnsEndpoint,
  type DnsProfile,
  type DnsRule,
} from "@palsproxy/contracts";
import { dnsAddresses, splitList, setDnsServer } from "./dns-model";
import type { Plan } from "./local-routing";

export type Setting = {
  p: DnsProfile;
  set: (p: DnsProfile) => void;
  plan?: Plan;
};
export function Field({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <span className="text-sm font-medium">{title}</span>
      {children}
    </div>
  );
}
export function Pick({
  title,
  value,
  options,
  onChange,
}: {
  title: string;
  value: string;
  options: (string | [string, string])[];
  onChange: (s: string) => void;
}) {
  return (
    <Field title={title}>
      <SelectField
        aria-label={title}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => {
          const [id, label] = typeof o === "string" ? [o, o] : o;
          return (
            <option value={id} key={id}>
              {label}
            </option>
          );
        })}
      </SelectField>
    </Field>
  );
}
export function Tick({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (b: boolean) => void;
}) {
  return (
    <label className="flex! min-h-9 cursor-pointer items-center gap-2 text-sm">
      <CheckField
        checked={value}
        aria-label={label}
        onChange={(e) => change(e.target.checked)}
      />
      {label}
    </label>
  );
}
function EditDialog({
  title,
  hint,
  close,
  save,
  children,
}: {
  title: string;
  hint: string;
  close: () => void;
  save?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[88dvh] overflow-auto [&>*]:min-w-0">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{hint}</DialogDescription>
        {children}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!save}
            onClick={() => {
              save?.();
              close();
            }}
          >
            {t("composer.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function ServerEdit({
  p,
  set,
  plan,
  old,
  close,
}: Setting & { old: string; close: () => void }) {
  const { t } = useTranslation();
  const [name, rename] = useState(old);
  const [text, write] = useState(p.servers[old]?.nameservers.join("\n") ?? "");
  const [via, route] = useState(p.servers[old]?.via ?? "DIRECT");
  const nameservers = [...new Set(splitList(text))];
  const next = setDnsServer(p, old, name.trim(), { nameservers, via });
  const validName =
    dnsProfileSchema.shape.servers.keyType.safeParse(name.trim()).success &&
    (old === name.trim() || !Object.hasOwn(p.servers, name.trim()));
  const system = nameservers.includes("system");
  const valid =
    validName &&
    nameservers.length &&
    nameservers.length <= 6 &&
    nameservers.every((n) => n.length <= 320 && dnsEndpoint(n)) &&
    (!system || (via === "DIRECT" && nameservers.length === 1));
  const missing =
    via !== "RULES" &&
    via !== "DIRECT" &&
    !plan?.groups.some((g) => g.id === via);
  return (
    <EditDialog
      title={t(old ? "dnsUI.editServer" : "dnsUI.addServer")}
      hint={t("dnsUI.serverHelp")}
      close={close}
      save={valid && !missing ? () => set(next) : undefined}
    >
      <Field title={t("dnsUI.serverName")}>
        <Input
          aria-label={t("dnsUI.serverName")}
          value={name}
          maxLength={48}
          onChange={(e) => rename(e.target.value)}
        />
      </Field>
      {name && !validName && <p role="alert">{t("dnsUI.nameError")}</p>}
      <Field title={t("dnsUI.addresses")}>
        <Textarea
          className="font-mono text-sm"
          rows={4}
          placeholder={"https://1.1.1.1/dns-query\ntls://8.8.8.8"}
          aria-label={t("dnsUI.addresses")}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-1">
        {Object.entries(dnsAddresses).map(([k, n]) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            key={k}
            disabled={nameservers.includes(n)}
            onClick={() => {
              write(
                system || k === "system" ? n : [...nameservers, n].join("\n"),
              );
              if (k === "system") route("DIRECT");
            }}
          >
            + {t("dnsUI." + k)}
          </Button>
        ))}
      </div>
      <Pick
        title={t("dnsUI.via")}
        options={[
          ["DIRECT", t("dnsUI.direct")],
          ["RULES", t("dnsUI.viaRules")],
          ...(missing ? [[via, t("dnsUI.lost")] as [string, string]] : []),
          ...(plan?.groups ?? []).map(
            (g) => [g.id, g.name] as [string, string],
          ),
        ]}
        value={via}
        onChange={route}
      />
      <p className="text-xs text-muted-foreground">
        {t(via === "DIRECT" ? "dnsUI.directHint" : "dnsUI.viaHint")}
      </p>
      {text.trim() && !valid && validName && (
        <p role="alert" className="text-sm text-destructive">
          {t(system ? "errors.dns_system" : "errors.dns_address")}
        </p>
      )}
    </EditDialog>
  );
}
export function RuleEdit({
  p,
  set,
  index,
  addon,
  close,
}: Setting & { index: number; addon?: string; close: () => void }) {
  const { t } = useTranslation();
  const r = p.rules[index];
  const [kind, type] = useState(
    r?.domain
      ? "domain"
      : r?.geosite
        ? "geosite"
        : r?.["rule-set"] || addon === "gfw"
          ? "rule-set"
          : "domain-suffix",
  );
  const [text, write] = useState(
    r?.domain ?? r?.["domain-suffix"] ?? r?.geosite ?? "",
  );
  const [name, pick] = useState(
    r?.server ??
      (addon === "company"
        ? "@corp"
        : addon === "tailscale" || addon === "lan"
          ? (Object.keys(p.servers).find((k) =>
              p.servers[k].nameservers.includes("system"),
            ) ?? "@local")
          : p.default),
  );
  const [real, filter] = useState(
    r?.["fake-ip"] === false || (!!addon && addon !== "gfw"),
  );
  const [ip, setIp] = useState("");
  const list = [
    ...new Set(
      splitList(text.toLowerCase()).map((n) =>
        n.replace(/^\+\./, "").replace(/\.$/, ""),
      ),
    ),
  ];
  const extra = addon === "tailscale" || addon === "lan" || addon === "company";
  const auto = name === "@local" || name === "@corp";
  const base = name === "@local" ? "system" : "office";
  let fresh = base;
  for (let i = 2; Object.hasOwn(p.servers, fresh); i++) fresh = base + i;
  const server = auto ? fresh : name;
  const add = (kind === "rule-set" ? ["gfwlist"] : list).map(
    (v) =>
      ({
        [kind]: v,
        server,
        ...(p.mode === "fake-ip" && real && { "fake-ip": false as const }),
      }) as DnsRule,
  );
  const candidate = {
    ...p,
    servers: auto
      ? {
          ...p.servers,
          [fresh]: {
            nameservers: name === "@local" ? ["system"] : splitList(ip),
          },
        }
      : p.servers,
    rules: [
      ...p.rules.slice(0, index),
      ...add,
      ...p.rules.slice(index + (r ? 1 : 0)),
    ],
  };
  const parsed = dnsProfileSchema.safeParse(candidate);
  const tailOk =
    addon !== "tailscale" ||
    list.every((v) => v.endsWith(".ts.net") && v.length > 7);
  const title = t(
    addon ? "dnsUI." + addon : r ? "dnsUI.editRule" : "dnsUI.addRule",
  );
  return (
    <EditDialog
      title={title}
      hint={t(addon ? "dnsUI." + addon + "Help" : "dnsUI.matchHelp")}
      close={close}
      save={
        tailOk && parsed.success && add.length
          ? () => set(parsed.data)
          : undefined
      }
    >
      {!addon && (
        <Pick
          title={t("dnsUI.kind")}
          options={["domain-suffix", "domain", "geosite", "rule-set"].map(
            (k) => [k, t("dnsUI." + k)] as [string, string],
          )}
          value={kind}
          onChange={type}
        />
      )}
      {kind !== "rule-set" && (
        <Field title={t("dnsUI.pattern")}>
          <Textarea
            aria-label={t("dnsUI.pattern")}
            value={text}
            placeholder={
              addon === "tailscale"
                ? "example.ts.net"
                : kind === "geosite"
                  ? "cn"
                  : "corp.example.com"
            }
            onChange={(e) => write(e.target.value)}
          />
        </Field>
      )}
      <Pick
        title={t("dnsUI.resolver")}
        options={[
          ...Object.keys(p.servers),
          ...(extra
            ? [["@local", t("dnsUI.newSystem")] as [string, string]]
            : []),
          ...(addon === "company"
            ? [["@corp", t("dnsUI.newCorp")] as [string, string]]
            : []),
        ]}
        value={name}
        onChange={pick}
      />
      {name === "@corp" && (
        <Input
          aria-label={t("dnsUI.addresses")}
          placeholder="10.0.0.53"
          value={ip}
          onChange={(e) => setIp(e.target.value)}
        />
      )}
      {p.mode === "fake-ip" && (
        <Tick label={t("dnsUI.realIP")} value={real} change={filter} />
      )}
      {!tailOk && <p role="alert">{t("dnsUI.tailError")}</p>}
      {!parsed.success && !!add.length && (
        <p className="text-sm text-destructive" role="alert">
          {parsed.error.issues[0].message.startsWith("dns_")
            ? t("errors." + parsed.error.issues[0].message)
            : t("dnsUI.ruleError")}
        </p>
      )}
    </EditDialog>
  );
}
