import { Link } from "react-router-dom";
import { EgressLogs, formatElapsed } from "./egress-history";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpToLine, ClipboardList, Copy, Plus } from "lucide-react";
import {
  egressListSchema,
  egressResultSchema,
  maxRefreshEgresses,
} from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { ConfirmAction } from "../../components/confirm-action";
import {
  bundledAgent,
  installCommand,
} from "../machine-library/install-command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { formatDate, formatNumber, formatErrorCode } from "../../i18n";
import { Feedback, QueryView } from "./common";
import { useCircleCommand, useCircleQuery } from "./hooks";

const path = "/admin/refresh-egresses";
export function RefreshEgresses() {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState("");
  const command = useCircleCommand(egressResultSchema, { gcTime: 0 });
  const pair = command.data?.pairing;
  const query = useCircleQuery(path, egressListSchema, "", (data) => {
    if (
      pair &&
      Date.now() < pair.expires_at * 1000 &&
      !data?.items.find((item) => item.id === pair.id)?.paired
    )
      return 3000;
    return data?.items.length ? 15000 : false;
  });
  const paired =
    pair && query.data?.items.find((p) => p.id === pair.id)?.paired;
  const pending = command.isPending;
  const peers = query.data?.items;
  const full = (peers?.length ?? 0) >= maxRefreshEgresses;
  const online = peers?.filter((p) => p.online).length ?? 0;
  const limit = t("egress.limit", { max: formatNumber(maxRefreshEgresses) });
  return (
    <section id="refresh-egresses" className="min-w-0 space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("egress.title")}
            </h1>
            {peers && peers.length > 0 && (
              <Badge variant={online ? "secondary" : "warning"}>
                {t("egress.summary", {
                  online: formatNumber(online),
                  total: formatNumber(peers.length),
                })}
              </Badge>
            )}
          </div>
          <Dialog
            open={adding}
            onOpenChange={(open) => {
              if (pending) return;
              if (open) {
                setName("");
                setInvalid("");
                if (command.error) command.reset();
              }
              setAdding(open);
            }}
          >
            <DialogTrigger asChild>
              <Button
                type="button"
                size="sm"
                disabled={pending || full}
                aria-describedby={full ? "egress-limit" : undefined}
              >
                <Plus aria-hidden />
                {t("egress.add")}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("egress.add")}</DialogTitle>
                <DialogDescription>{t("egress.addHelp")}</DialogDescription>
              </DialogHeader>
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (pending || full) return;
                  const value = name.trim();
                  if (!value || peers?.some((p) => p.name === value)) {
                    setInvalid(value ? "egress.duplicate" : "egress.required");
                    e.currentTarget.querySelector("input")?.focus();
                    return;
                  }
                  command.mutate(
                    { path, input: { action: "add", name: value } },
                    { onSuccess: () => setAdding(false) },
                  );
                }}
              >
                <div className="space-y-2">
                  <Label htmlFor="egress-name">{t("egress.name")}</Label>
                  <Input
                    id="egress-name"
                    maxLength={64}
                    autoComplete="off"
                    value={name}
                    placeholder={t("egress.example")}
                    aria-required="true"
                    aria-invalid={!!invalid}
                    aria-describedby={invalid ? "egress-error" : undefined}
                    onChange={(e) => {
                      setName(e.target.value);
                      setInvalid("");
                      if (command.error) command.reset();
                    }}
                  />
                  {invalid && (
                    <p
                      id="egress-error"
                      role="alert"
                      className="text-sm text-error"
                    >
                      {t(invalid)}
                    </p>
                  )}
                  {full && <p role="alert">{limit}</p>}
                  <Feedback error={command.error} />
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setAdding(false)}
                  >
                    {t("siteSettings.cancel")}
                  </Button>
                  <Button
                    type="submit"
                    loading={pending}
                    disabled={pending || full}
                  >
                    {t("egress.generate")}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
          {t("egress.intro")}{" "}
          <Link
            className="ml-1 inline-flex items-center gap-1 align-text-bottom font-medium text-foreground hover:underline"
            to="/admin/audit?object=egress"
          >
            <ClipboardList size={15} aria-hidden />
            {t("egress.changes")}
          </Link>
        </p>
        {full && (
          <p id="egress-limit" className="text-sm text-warning">
            {limit}
          </p>
        )}
      </header>
      {!adding && <Feedback error={command.error} />}
      {pair && !paired && (
        <Pairing key={pair.id} pair={pair} dismiss={command.reset} />
      )}
      <QueryView query={query} layout="form">
        {query.data?.items.length === 0 && (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {t("egress.empty")}
          </p>
        )}
        <div className="divide-y rounded-xl border bg-card px-5 pb-4 empty:hidden xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] xl:gap-x-4">
          {query.data?.items.map((peer, i) => {
            const action = (action: string) => ({
              path,
              input: { action, id: peer.id },
            });
            const status = !peer.enabled
              ? "disabled"
              : peer.online
                ? "online"
                : peer.paired
                  ? "offline"
                  : "waiting";
            return (
              <div
                key={peer.id}
                className="grid min-w-0 items-center gap-3 py-4 last:pb-0 sm:grid-cols-2 xl:col-span-full xl:grid-cols-subgrid xl:gap-x-4"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="break-all text-sm">{peer.name}</strong>
                    <Badge variant="outline">
                      {t(i ? "egress.backup" : "egress.primary")}
                    </Badge>
                    <Badge variant={peer.online ? "success" : "secondary"}>
                      {t("egress." + status)}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {peer.connected_at
                      ? t("egress.connected", {
                          time: formatDate(peer.connected_at),
                        })
                      : t(peer.paired ? "egress.paired" : "egress.unpaired")}
                  </p>
                </div>
                <LastFetch peer={peer} />
                <div className="flex flex-wrap items-center gap-1 sm:col-span-2 xl:col-span-1 xl:justify-end">
                  <EgressLogs id={peer.id} name={peer.name} />
                  {i > 0 && peer.enabled && (
                    <Button
                      disabled={pending}
                      variant="outline"
                      size="sm"
                      onClick={() => command.mutate(action("promote"))}
                    >
                      <ArrowUpToLine />
                      {t("egress.promote")}
                    </Button>
                  )}
                  <Button
                    disabled={pending}
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      command.mutate(
                        action(peer.enabled ? "disable" : "enable"),
                      )
                    }
                  >
                    {t(peer.enabled ? "egress.disable" : "egress.enable")}
                  </Button>
                  {(["rotate", "remove"] as const).map((k) => (
                    <ConfirmAction
                      key={k}
                      disabled={pending}
                      title={t("egress." + k) + " · " + peer.name}
                      confirmLabel={t("egress." + k)}
                      description={t("egress." + k + "Hint")}
                      onConfirm={() => command.mutateAsync(action(k))}
                      error={<Feedback error={command.error} />}
                      trigger={
                        <Button
                          disabled={pending}
                          size="sm"
                          variant="ghost"
                          className={k === "remove" ? "text-destructive" : ""}
                        >
                          {t("egress." + k)}
                        </Button>
                      }
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </QueryView>
    </section>
  );
}

function LastFetch({
  peer,
}: {
  peer: ReturnType<typeof egressListSchema.parse>["items"][number];
}) {
  const { t, i18n } = useTranslation();
  const last = peer.last_attempt;
  const duration = last && formatElapsed(last.elapsed_ms, i18n.language);
  return (
    <div className="min-w-0 space-y-1 text-sm">
      {last && (
        <p className={last.error ? "text-error" : undefined}>
          {t(last.error ? "egress.failed" : "egress.succeeded", { duration })}
        </p>
      )}
      {last?.error && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {formatDate(last.at)} · {formatErrorCode(last.error)}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {peer.last_success_at
          ? t("egress.success", { time: formatDate(peer.last_success_at) })
          : t("egress.none")}
      </p>
    </div>
  );
}

function Pairing({
  pair,
  dismiss,
}: {
  pair: NonNullable<ReturnType<typeof egressResultSchema.parse>["pairing"]>;
  dismiss: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<"install" | "code" | "failed">();
  const [downloader, setDownloader] = useState<"wget" | "curl">("wget");
  const alternative = downloader === "wget" ? "curl" : "wget";
  const [reveal, setReveal] = useState(false);
  const [expired, setExpired] = useState(false);
  const deadline = pair.expires_at * 1000;
  useEffect(() => {
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [deadline]);
  const origin = location.origin;
  const quick =
    bundledAgent && /^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(origin);
  const install = quick
    ? installCommand(origin, pair.code, "egress", downloader)
    : "";
  async function copy(kind: "install" | "code") {
    if (Date.now() >= deadline) return setExpired(true);
    try {
      await navigator.clipboard.writeText(
        kind === "install" ? install : pair.code,
      );
      setCopied(kind);
    } catch {
      if (kind === "code") setReveal(true);
      setCopied("failed");
    }
  }

  if (expired) return <p role="status">{t("egress.expired")}</p>;
  const manual = (
    <div className="space-y-2">
      {bundledAgent && (
        <div className="flex flex-wrap gap-3 underline">
          {["amd64", "arm64"].map((arch) => (
            <a
              key={arch}
              href={`/downloads/egress/pp-egress-linux-${arch}`}
              download="pp-egress"
            >
              Linux {arch}
            </a>
          ))}
          <a href="/downloads/egress/SHA256SUMS">SHA256SUMS</a>
        </div>
      )}
      <p>{t("egress.command")}</p>
      <code className="block select-all break-all">
        ./pp-egress -site {origin} -config pp-egress-{pair.expires_at}.json
      </code>
    </div>
  );
  return (
    <div className="min-w-0 space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
      {quick ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="egress-install">{t("egress.installTitle")}</Label>
            <Button
              variant="link"
              size="xs"
              onClick={() => {
                setDownloader(alternative);
                setCopied(undefined);
              }}
            >
              {t("egress.switchDownload", { tool: alternative })}
            </Button>
          </div>
          <p>{t("egress.installHint")}</p>
          <Textarea
            id="egress-install"
            className="break-all bg-background font-mono text-xs md:text-xs"
            readOnly
            spellCheck={false}
            autoComplete="off"
            value={install}
            onFocus={(event) => event.currentTarget.select()}
          />
        </>
      ) : location.protocol === "https:" ? (
        manual
      ) : (
        <p>{t("egress.https")}</p>
      )}
      <p className="text-muted-foreground">
        {t(quick ? "egress.installWarning" : "egress.code", {
          time: formatDate(pair.expires_at),
        })}
      </p>
      {reveal && (
        <code className="block select-all break-all rounded border bg-background p-2">
          {pair.code}
        </code>
      )}
      <div className="flex flex-wrap gap-2">
        {quick && (
          <Button size="sm" onClick={() => copy("install")}>
            <Copy />
            {t(
              copied === "install" ? "machines.copied" : "machines.copyInstall",
            )}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => copy("code")}>
          <Copy />
          {t(copied === "code" ? "machines.copied" : "egress.copyCode")}
        </Button>
        {(!quick || reveal) && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={reveal}
            onClick={() => setReveal(!reveal)}
          >
            {t(reveal ? "egress.hide" : "egress.show")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={dismiss}>
          {t("egress.dismiss")}
        </Button>
      </div>
      {copied === "failed" && <p role="alert">{t("machines.copyFailed")}</p>}
      {quick && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="link" size="sm" className="px-0">
              {t("egress.manual")}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>{manual}</CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
