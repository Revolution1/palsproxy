import { useState } from "react";
import { useTranslation } from "react-i18next";
import { trafficSchema, type Traffic } from "@palsproxy/contracts";
import { SelectField } from "../components/fields";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
} from "../components/ui/table";
import { formatBytes } from "../lib/format-bytes";
import { QueryView } from "./circle/common";
import { useCircleQuery } from "./circle/hooks";

const total = (x: Traffic["day"]) => BigInt(x.up) + BigInt(x.down);
export function TrafficSummary({
  item,
  compact = false,
}: {
  item: Traffic;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const bytes = (n: bigint) => formatBytes(String(n), i18n.language);
  const allowance = (n: bigint) =>
    (Number(n) / 1e9).toLocaleString(i18n.language, {
      maximumFractionDigits: 2,
    }) + " GB";
  const q = item.quota;
  const remaining = q ? BigInt(q.limit) - BigInt(q.used) : 0n;
  return (
    <div className={compact ? "grid gap-1 text-xs" : "grid gap-2 text-sm"}>
      <div
        className={
          compact ? "flex flex-wrap gap-x-3" : "flex flex-wrap gap-x-5 gap-y-1"
        }
      >
        {(["day", "month"] as const).map((key) => (
          <span key={key} className="text-muted-foreground">
            {t("traffic." + key)}{" "}
            <strong className="text-foreground">
              {bytes(total(item[key]))}
            </strong>
          </span>
        ))}
        {!compact && (
          <span className="text-muted-foreground">
            {item.owner
              ? t("traffic.active", {
                  value: item.active.toLocaleString(i18n.language),
                })
              : t("traffic.mine")}
          </span>
        )}
      </div>
      {!item.reported && (
        <p className={compact ? "m-0!" : "hint"}>{t("traffic.noReports")}</p>
      )}
      {q && (
        <div className="grid gap-1 text-xs text-muted-foreground">
          <span>
            {q.partial
              ? t("traffic.partial")
              : t(remaining < 0n ? "traffic.over" : "traffic.left", {
                  value: allowance(remaining < 0n ? -remaining : remaining),
                  limit: allowance(BigInt(q.limit)),
                  day: q.reset_day,
                })}
          </span>
          {!q.partial && (
            <progress
              aria-label={t("traffic.quota")}
              className="h-2 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-foreground [&::-moz-progress-bar]:bg-foreground"
              value={Number(q.used)}
              max={Number(q.limit)}
            />
          )}
        </div>
      )}
    </div>
  );
}
const periods = ["day", "month", "lifetime"] as const;
export function TrafficPanel({ target }: { target: string }) {
  const query = useCircleQuery(
    "/traffic?" + target,
    trafficSchema,
    "",
    () => 60_000,
    { refetchOnWindowFocus: "always" },
  );
  const item = query.data?.items[0];
  return (
    <QueryView query={query}>
      {!query.isError && item && (
        <Breakdown
          key={item.id}
          item={item}
          server={target.startsWith("machine_id=")}
        />
      )}
    </QueryView>
  );
}
function Breakdown({ item, server }: { item: Traffic; server: boolean }) {
  const { t, i18n } = useTranslation();
  const [node, setNode] = useState("all"),
    [member, setMember] = useState("all"),
    [period, setPeriod] = useState<(typeof periods)[number]>("month");
  const subscriptions = item.subscriptions?.filter(
    (r) =>
      (node === "all" || node === r.node) &&
      (member === "all" || member === r.member) &&
      total(r[period]) > 0n,
  );
  const groups = new Map<string, { name: string; up: bigint; down: bigint }>();
  let sum = 0n;
  for (const r of item.rows) {
    if (node !== "all" && node !== r.node) continue;
    const x = r[period];
    if (!x || !total(x)) continue;
    const group = groups.get(r.member) ?? { name: r.display, up: 0n, down: 0n };
    group.up += BigInt(x.up);
    group.down += BigInt(x.down);
    sum += total(x);
    groups.set(r.member, group);
  }
  const rows = [...groups]
    .filter(([id]) => member === "all" || id === member)
    .sort(([, a], [, b]) => Number(b.up + b.down - a.up - a.down));
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 2,
  });
  return (
    <section className="min-w-0 space-y-4">
      <h3>{t(item.owner ? "traffic.title" : "traffic.mine")}</h3>
      <TrafficSummary item={item} />
      <p className="hint">{t("traffic.hint")}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <SelectField
          aria-label={t("traffic.period")}
          value={period}
          onChange={(e) => setPeriod(e.target.value as typeof period)}
        >
          {periods.map((k) => (
            <option key={k} value={k}>
              {t("traffic." + k)}
            </option>
          ))}
        </SelectField>
        <SelectField
          aria-label={t(
            server ? "machineUsage.node" : "machineUsage.sourceNode",
          )}
          value={node}
          onChange={(e) => setNode(e.target.value)}
        >
          <option value="all">
            {t(server ? "machineUsage.allEndpoints" : "traffic.nodes")}
          </option>
          {[...new Map(item.rows.map((r) => [r.node, r.name]))].map(
            ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ),
          )}
        </SelectField>
        {item.owner && (
          <SelectField
            aria-label={t("machineUsage.member")}
            value={member}
            onChange={(e) => setMember(e.target.value)}
          >
            <option value="all">{t("traffic.members")}</option>
            {[...new Map(item.rows.map((r) => [r.member, r.display]))].map(
              ([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ),
            )}
          </SelectField>
        )}
      </div>
      {!rows.length ? (
        <p className="hint">{t("traffic.empty")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "machineUsage.member",
                "traffic.upload",
                "traffic.download",
                "traffic.total",
                ...(item.owner ? ["traffic.share"] : []),
              ].map((k) => (
                <TableHead key={k}>{t(k)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([id, r]) => (
              <TableRow key={id}>
                <TableCell>{r.name}</TableCell>
                {[r.up, r.down, r.up + r.down].map((n, i) => (
                  <TableCell key={i}>
                    {formatBytes(String(n), i18n.language)}
                  </TableCell>
                ))}
                {item.owner && (
                  <TableCell>
                    {percent.format(Number(r.up + r.down) / Number(sum))}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {!!subscriptions?.length && (
        <>
          <h3>{t("subscriptions.byAccess")}</h3>
          <p className="hint">{t("subscriptions.accessHint")}</p>
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  "machineUsage.node",
                  "machineUsage.member",
                  "subscriptions.accessLabel",
                  "traffic.upload",
                  "traffic.download",
                  "traffic.total",
                ].map((k) => (
                  <TableHead key={k}>{t(k)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {subscriptions.map((r) => (
                <TableRow key={r.reference}>
                  <TableCell>{r.node_name}</TableCell>
                  <TableCell>{r.display}</TableCell>
                  <TableCell>
                    {r.name}{" "}
                    <span className="font-mono text-xs">#{r.reference}</span>
                  </TableCell>
                  {[r[period].up, r[period].down, String(total(r[period]))].map(
                    (n, i) => (
                      <TableCell key={i}>
                        {formatBytes(n, i18n.language)}
                      </TableCell>
                    ),
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  );
}
