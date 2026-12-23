import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { officialRouting, type SmartRouting } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
import { serviceCandidates, type RoutingPreview } from "./routing-preview";

type Service = (typeof officialRouting.services)[number];
const commonServices: Service[] = ["openai", "netflix", "disney", "youtube", "binance"];
const exchanges = new Set<Service>(officialRouting.exchanges);

function CandidateList({
  title,
  nodes,
  close,
}: {
  title: string;
  nodes: RoutingPreview["nodes"];
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase(i18n.language);
  const visible = nodes.filter((node) =>
    node.name.toLocaleLowerCase(i18n.language).includes(query),
  );
  return (
    <Modal
      open
      presentation="drawer"
      title={title}
      description={t("detail.hint")}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <div className="sticky top-0 z-10 bg-background pb-3">
        <Input
          type="search"
          aria-label={t("routing.findNode")}
          placeholder={t("routing.findNode")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <ul className="divide-y text-sm">
        {visible.map((node) => (
          <li
            key={node.ref}
            className="flex items-center justify-between gap-3 py-3"
          >
            <span className="min-w-0 break-words">{node.name}</span>
            {node.region && (
              <span className="text-xs text-muted-foreground">
                {node.region}
              </span>
            )}
          </li>
        ))}
      </ul>
      {!visible.length && <p role="status">{t("routing.noResults")}</p>}
    </Modal>
  );
}

export function RoutingPreferences({
  value = {},
  disabled,
  onChange,
  detail,
  preview,
  pending,
  trial,
  includeExchanges = true,
}: {
  value?: SmartRouting;
  detail?: boolean;
  preview?: RoutingPreview;
  pending?: boolean;
  trial?: ReactNode;
  includeExchanges?: boolean;
  disabled: boolean;
  onChange: (routing: SmartRouting) => void;
}) {
  const { t, i18n } = useTranslation();
  const names = new Intl.DisplayNames(i18n.language, { type: "region" });
  const regions = new Set([
    ...(includeExchanges ? officialRouting.regions : officialRouting.originalRegions),
    ...(preview?.nodes.flatMap(node => node.region ?? []) ?? []),
    ...officialRouting.services.map((key) => value[key]),
  ]);
  const [more, setMore] = useState(false);
  const [inspecting, setInspecting] = useState<Service>();
  function automaticLabel(key: Service, region?: string, fallback?: boolean) {
    if (exchanges.has(key)) {
      if (fallback) return t("routing.exchangeDefault");
      if (region && !value[key])
        return t("routing.exchangeRegion", { region: names.of(region), code: region });
      return t("routing.exchangeAuto");
    }
    return t(["openai", "claude", "gemini", "sensitive"].includes(key)
      ? "routing.stable" : "routing.fast");
  }
  const policy = (key: Service, region?: string, fallback?: boolean) => (
    <SelectField
      id={"routing-" + key}
      value={value[key] ?? "auto"}
      disabled={disabled}
      onChange={(event) => {
        const next = { ...value };
        if (event.target.value === "auto") delete next[key];
        else next[key] = event.target.value;
        onChange(next);
      }}
    >
      <option value="auto">{automaticLabel(key, region, fallback)}</option>
      {[...regions].map(
        (code) =>
          code && (
            <option key={code} value={code}>
              {names.of(code)} ({code})
            </option>
          ),
      )}
    </SelectField>
  );
  if (!detail) {
    const groups: { title: string; keys: readonly Service[]; hint?: string }[] = [
      { title: "plans.ai", keys: ["openai", "claude", "gemini"] },
      { title: "plans.media", keys: ["netflix", "disney", "youtube"] },
      ...(includeExchanges ? [{
        title: "routing.exchanges", keys: officialRouting.exchanges, hint: "routing.exchangeHint",
      }] : []),
      { title: "plans.other", keys: ["sensitive", "gaming"] },
    ];
    return (
      <fieldset className="min-w-0 space-y-3" disabled={disabled}>
        <legend className="mb-1 font-medium">{t("routing.regions")}</legend>
        <p className="text-sm text-muted-foreground">{t("routing.hint")}</p>
        {groups.map((group) => (
          <fieldset key={group.title} className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">
              {t(group.title)}
            </legend>
            {group.hint && <p className="pb-2 text-sm text-muted-foreground">{t(group.hint)}</p>}
            <div className={`grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 ${group.keys.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
              {group.keys.map((key) => (
                <div key={key} className="grid min-w-0 gap-1.5">
                  <Label htmlFor={"routing-" + key}>
                    {t("routing." + key)}
                  </Label>
                  {policy(key)}
                </div>
              ))}
            </div>
          </fieldset>
        ))}
      </fieldset>
    );
  }

  const rows = officialRouting.services.map((key) => ({
    key,
    ...(preview && serviceCandidates(preview, key)),
    visible: commonServices.includes(key) || !!value[key],
  }));
  const blocked = rows.filter((row) => row.nodes?.length === 0);
  const current = rows.find((row) => row.key === inspecting);
  const count = new Intl.NumberFormat(i18n.language);
  const title = (key: Service, total: number, fallback?: boolean) =>
    t(fallback ? "routing.defaultCandidates" : "routing.candidateList", {
      service: t("routing." + key), count: total,
    });
  return (
    <div className="service-routing grid min-w-0 gap-3">
      <Table className="service-table" aria-label={t("routing.regions")}>
        <TableHeader>
          <TableRow>
            <TableHead>{t("routing.service")}</TableHead>
            <TableHead>{t("routing.policy")}</TableHead>
            <TableHead>
              <div className="flex items-center justify-end gap-1">
                {t("routing.candidates")}
                <HelpTip label={t("routing.candidates")}>
                  {t("detail.hint")}
                </HelpTip>
              </div>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows
            .filter((row) => more || row.visible)
            .map(({ key, nodes, fallback }) => (
              <TableRow key={key}>
                <TableCell>
                  <Label htmlFor={"routing-" + key}>
                    {t("routing." + key)}
                  </Label>
                </TableCell>
                <TableCell>{policy(key, nodes?.[0]?.region, fallback)}</TableCell>
                <TableCell>
                  {pending ? (
                    <div role="status">
                      <Skeleton className="ml-auto h-4 w-12" />
                      <span className="sr-only">{t("common.loading")}</span>
                    </div>
                  ) : !nodes ? (
                    "—"
                  ) : nodes.length ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="tabular-nums"
                      aria-label={title(key, nodes.length, fallback)}
                      aria-haspopup="dialog"
                      onClick={() => setInspecting(key)}
                    >
                      {fallback ? (
                        t("routing.defaultGroup", { total: count.format(nodes.length) })
                      ) : (
                        <>
                          {count.format(nodes.length)}
                          <span className="service-count-label">
                            {t(
                              nodes.length === 1
                                ? "routing.countLabelOne"
                                : "routing.countLabel",
                            )}
                          </span>
                        </>
                      )}
                      <ChevronRight aria-hidden />
                    </Button>
                  ) : (
                    <span className="text-sm text-destructive">
                      {t("routing.noCandidates")}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
      {rows.some(row => exchanges.has(row.key) && row.fallback) && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("routing.exchangeFallback")}
        </p>
      )}
      {blocked.length > 0 && (
        <p role="status" className="text-sm text-destructive">
          {t("detail.blocked", {
            services: blocked.map((row) => t("routing." + row.key)).join(" / "),
          })}
        </p>
      )}
      <div className="routing-actions grid min-w-0 grid-cols-[1fr_auto] items-center gap-2">
        {rows.some((row) => !row.visible) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="justify-self-start text-muted-foreground"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <ChevronDown
              aria-hidden
              className={more ? "rotate-180" : undefined}
            />
            {t(more ? "detail.less" : "detail.all")}
          </Button>
        )}
        {trial}
      </div>
      {current?.nodes && (
        <CandidateList
          title={title(current.key, current.nodes.length, current.fallback)}
          nodes={current.nodes}
          close={() => setInspecting(undefined)}
        />
      )}
    </div>
  );
}
