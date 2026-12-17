import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import {
  diagnosticFilters,
  diagnosticPageSchema,
  diagnosticQuerySchema,
  type DiagnosticPage,
  type DiagnosticQuery,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
import { api, ApiError } from "../../lib/api";
import { siteDateTimeFormat } from "../../i18n";
import { AgentLogList } from "./agent-log-list";

const errors: Record<string, string> = {
  diagnostics_channel_unavailable: "disconnected",
  diagnostics_timeout: "timeout",
  request_timeout: "timeout",
  diagnostics_busy: "busy",
  diagnostics_changed: "changed",
  diagnostics_offline: "offline",
  diagnostics_unavailable: "unavailable",
  forbidden: "denied",
  authentication_required: "denied",
  not_found: "denied",
  rate_limited: "limited",
};

// Do not cache log pages, retry in the background, or refetch on tab focus.
function useDiagnostics(id: string, heartbeatOnly: boolean) {
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    page: DiagnosticPage;
    query: DiagnosticQuery;
  }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [last, setLast] = useState<DiagnosticQuery>();
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    setResult(undefined);
    setLast(undefined);
    setError("");
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }
  async function run(input: DiagnosticQuery, wait = heartbeatOnly) {
    const parsed = diagnosticQuerySchema.safeParse({
      ...input,
      wait_for_agent: wait,
    });
    reset();
    if (!parsed.success) {
      setError("invalid");
      return;
    }
    const controller = new AbortController();
    setLast(parsed.data);
    active.current = controller;
    setPending(true);
    try {
      const page = await api(
        "/api/v1/machines/" + id + "/diagnostics",
        diagnosticPageSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
          timeoutMs: wait ? 95000 : 12000,
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      if (page.unavailable) setError("storage");
      else setResult({ page, query: parsed.data });
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof ApiError ? (errors[e.code] ?? "failed") : "failed",
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }
  return { result, error, pending, run, cancel, reset, last };
}

export function AgentDiagnostics({
  id,
  connected,
  version,
}: {
  id: string;
  connected: boolean;
  version?: string;
}) {
  const { t, i18n } = useTranslation();
  const [range, setRange] = useState("1");
  const [filter, setFilter] = useState<DiagnosticQuery["filter"]>("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const { result, error, pending, run, cancel, reset, last } = useDiagnostics(
    id,
    version === "0.1.0-rc.4",
  );
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const old = /^0\.1\.0-rc\.[123]$/.test(version ?? "");
  function search() {
    const until =
      range === "custom"
        ? Date.parse(end) / 1000
        : Math.floor(Date.now() / 1000) + 1;
    const from =
      range === "custom"
        ? Date.parse(start) / 1000
        : until - Number(range) * 3600;
    void run({ filter, from, until });
  }
  return (
    <section
      className="panel flex min-w-0 flex-col gap-3"
      aria-label={t("diagnostics.title")}
    >
      <h2>{t("diagnostics.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("diagnostics.hint")}</p>
      {!connected || old ? (
        <p role="status" className="text-sm text-warning">
          {t(old ? "diagnostics.old" : "diagnostics.offline")}
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={range}
              disabled={pending}
              onValueChange={(v) => {
                reset();
                setRange(v);
              }}
            >
              <SelectTrigger
                className="w-auto"
                aria-label={t("machineTraffic.range")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 6, 24].map((h) => (
                  <SelectItem key={h} value={String(h)}>
                    {t("machineTraffic.hours", { count: h })}
                  </SelectItem>
                ))}
                <SelectItem value="custom">
                  {t("diagnostics.custom")}
                </SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter}
              disabled={pending}
              onValueChange={(v) => {
                reset();
                setFilter(v as DiagnosticQuery["filter"]);
              }}
            >
              <SelectTrigger
                className="w-auto"
                aria-label={t("diagnostics.filter")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {diagnosticFilters.map((f) => (
                  <SelectItem key={f} value={f}>
                    {t("diagnostics.filters." + f)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {pending ? (
              <Button
                key="cancel"
                type="button"
                variant="outline"
                onClick={cancel}
              >
                {t("diagnostics.cancel")}
              </Button>
            ) : (
              <Button key="search" type="submit">
                <Search aria-hidden />
                {t("diagnostics.search")}
              </Button>
            )}
          </div>
          {range === "custom" && (
            <div className="flex flex-wrap items-end gap-3">
              <Label className="max-w-full flex-col items-start">
                {t("diagnostics.start")}
                <Input
                  required
                  disabled={pending}
                  type="datetime-local"
                  value={start}
                  onChange={(e) => {
                    reset();
                    setStart(e.target.value);
                  }}
                />
              </Label>
              <Label className="max-w-full flex-col items-start">
                {t("diagnostics.end")}
                <Input
                  required
                  disabled={pending}
                  type="datetime-local"
                  value={end}
                  onChange={(e) => {
                    reset();
                    setEnd(e.target.value);
                  }}
                />
              </Label>
              <p className="text-xs text-muted-foreground">
                {t("diagnostics.zone", {
                  zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
                })}
              </p>
            </div>
          )}
        </form>
      )}
      {pending && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(last?.wait_for_agent ? "diagnostics.wait" : "diagnostics.reading")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t("diagnostics." + error)}
        </p>
      )}
      {last &&
        connected &&
        !pending &&
        ["disconnected", "timeout"].includes(error) && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void run(last)}>
              {t("diagnostics.retry")}
            </Button>
            {!last.wait_for_agent && (
              <Button onClick={() => void run(last, true)}>
                {t("diagnostics.fallback")}
              </Button>
            )}
          </div>
        )}
      {result && (
        <>
          <p className="text-sm tabular-nums text-muted-foreground">
            {date.format(result.query.from * 1000)} –{" "}
            {date.format(result.query.until * 1000)} ·{" "}
            {date.resolvedOptions().timeZone}
          </p>
          {result.page.items.length === 0 ? (
            <p role="status" className="text-sm">
              {t("diagnostics.empty")}
            </p>
          ) : (
            <AgentLogList logs={result.page.items} machineId={id} />
          )}
          {result.page.next && connected && (
            <Button
              variant="outline"
              className="self-start"
              onClick={() =>
                void run({ ...result.query, before: result.page.next! })
              }
            >
              {t("diagnostics.older")}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
