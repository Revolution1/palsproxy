import { Plus, X } from "lucide-react";
import { sourceState } from "./availability";
import { MoreLinks, useLinkedSubscriptions } from "./linked-subscriptions";
import { SourceCard } from "./card";
import { useContext, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  subscriptionSourceLimit,
  trafficSchema,
  sourcesResponseSchema,
  type Source,
} from "@palsproxy/contracts";
import { ActorContext, useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Heading } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { FilterSelect } from "../../components/list-filters";
import { SourceFilters } from "./source-filters";
import { syncPollInterval } from "./sync-status";
import { UseSource } from "./use-source";
import { SourceEditor } from "./editor";
import { SourceDetail } from "./detail";
export function SourceLibrary() {
  const { t } = useTranslation();
  const actor = useContext(ActorContext);
  const [search, setSearch] = useSearchParams();
  const { id: selected } = useParams();
  const cursor = search.get("cursor") ?? "";
  const view = ["mine", "friends"].includes(search.get("view") ?? "")
    ? search.get("view")!
    : "all";
  const filtered =
    view !== "all" || ["q", "kind", "status"].some((key) => search.has(key));
  const params = new URLSearchParams();
  for (const key of ["q", "kind", "status"])
    if (search.get(key)) params.set(key, search.get(key)!);
  const status = search.get("status");
  const local = ["available", "attention", "paused"].includes(status ?? "");
  if (local) params.set("status", "active");
  params.set("view", view);
  const links = useLinkedSubscriptions(!selected || selected === "new");
  const query = useCircleQuery(
    "/sources?" + params,
    sourcesResponseSchema,
    cursor,
    (data) => {
      const intervals =
        data?.items
          .map(syncPollInterval)
          .filter((n): n is number => n !== false) ?? [];
      return intervals.length ? Math.min(...intervals) : false;
    },
    { enabled: !selected || selected === "new" },
  );
  const [selection, setSelection] = useState<Map<string, Source>>(
    () => new Map(),
  );
  const [using, setUsing] = useState(false);
  const [singleSource, setSingleSource] = useState<Source | null>(null);
  const visible = query.data?.items.filter((source) => {
    const { usable, attention } = sourceState(source);
    if (status === "available") return usable;
    if (status === "attention") return attention;
    if (status === "paused") return source.distribution_paused;
    return true;
  });
  const chosen = [...selection.values()].map(
    (item) => query.data?.items.find((s) => s.id === item.id) ?? item,
  );
  const blocked = chosen.some((item) => !sourceState(item).usable);
  const filter = (key: string, value: string) =>
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("cursor");
        if (value && (key === "q" || value !== "all")) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: key === "q" },
    );
  const setCursor = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("cursor", value);
      else next.delete("cursor");
      return next;
    });
  const navigate = useNavigate();
  const setSelected = (id: string | null) =>
    navigate(
      (id ? "/sources/" + id : "/sources") + (search.size ? "?" + search : ""),
    );
  const setCreating = (open: boolean) =>
    navigate(
      (open ? "/sources/new" : "/sources") + (search.size ? "?" + search : ""),
    );
  const ids = query.data?.items
    .filter((s) => s.kind === "managed")
    .map((s) => s.id)
    .join(",");
  const traffic = useCircleQuery(
    "/traffic?source_ids=" + (ids ?? ""),
    trafficSchema,
    "",
    undefined,
    { enabled: !!ids && !selected, refetchOnWindowFocus: "always" },
  );
  if (selected && selected !== "new")
    return (
      <SourceDetail
        key={selected}
        id={selected}
        close={() => setSelected(null)}
      />
    );
  return (
    <>
      <Heading
        title={t("sources.title")}
        help={t("sources.hint")}
        description={t("sourceCards.guide")}
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {t("sources.add")}
          </Button>
        }
      />
      <div className="mb-4">
        <SourceFilters
          name={search.get("q") ?? ""}
          view={view}
          onName={(value) => filter("q", value)}
          onView={(value) => filter("view", value)}
          onClear={
            filtered
              ? () =>
                  setSearch((previous) => {
                    const next = new URLSearchParams(previous);
                    for (const key of ["q", "kind", "status", "view", "cursor"])
                      next.delete(key);
                    return next;
                  })
              : undefined
          }
        >
          <FilterSelect
            label={t("sources.kind")}
            value={search.get("kind") ?? "all"}
            onChange={(event) => filter("kind", event.target.value)}
          >
            <option value="all">{t("sourceLibrary.allKinds")}</option>
            <option value="subscription_url">
              {t("listFilters.upstream")}
            </option>
            <option value="manual">{t("listFilters.manual")}</option>
            <option value="managed">{t("sources.managed")}</option>
          </FilterSelect>
          <FilterSelect
            label={t("circle.status")}
            value={status ?? "all"}
            onChange={(event) => filter("status", event.target.value)}
          >
            <option value="all">{t("sourceLibrary.allStates")}</option>
            <option value="available">{t("libraryUX.available")}</option>
            <option value="attention">{t("libraryUX.attention")}</option>
            <option value="paused">
              {t("sourceLifecycle.distributionPaused")}
            </option>
            <option value="archived">{t("sources.archived")}</option>
          </FilterSelect>
        </SourceFilters>
      </div>
      {selection.size > 0 && (
        <div className="sticky top-[72px] z-[5] rounded-lg border bg-background p-3 flex flex-wrap items-center gap-2 mb-3 shadow-sm">
          <span>{t("sourceLibrary.selected", { count: selection.size })}</span>
          <div className="flex max-h-20 min-w-40 flex-1 flex-wrap gap-1 overflow-auto">
            {chosen.map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                size="sm"
                aria-label={t("libraryUX.remove", { name: item.name })}
                onClick={() => {
                  const next = new Map(selection);
                  next.delete(item.id);
                  setSelection(next);
                }}
              >
                <span className="max-w-44 truncate">{item.name}</span>
                <X aria-hidden />
              </Button>
            ))}
          </div>
          {blocked ? (
            <span role="alert" className="text-sm text-warning">
              {t("libraryUX.unavailable")}
            </span>
          ) : (
            <>
              <Button asChild>
                <Link
                  to={
                    "/subscriptions/new?" +
                    new URLSearchParams({
                      sources: [...selection.keys()].join(","),
                    })
                  }
                >
                  {t("subscriptions.create")}
                </Link>
              </Button>
              <Button variant="outline" onClick={() => setUsing(true)}>
                {t("sourceLibrary.addExisting")}
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={() => setSelection(new Map())}>
            {t("sourceLibrary.clearSelection")}
          </Button>
        </div>
      )}
      <section>
        <QueryView query={query} layout="list">
          {local && (cursor || query.data?.next_cursor) && (
            <p className="hint">{t("libraryUX.page")}</p>
          )}
          <MoreLinks links={links} />
          <div className="source-grid source-lines divide-y rounded-lg border empty:hidden!">
            {!!visible?.length && (
              <div className="source-line source-heading bg-muted/50 text-xs font-medium text-muted-foreground">
                {[
                  "sources.name",
                  "circle.status",
                  "sources.nodes",
                  "sources.visibility",
                  "libraryUX.quota",
                  "libraryUX.linked",
                  "libraryUX.actions",
                ].map((k) => (
                  <span key={k}>{t(k)}</span>
                ))}
              </div>
            )}
            {visible?.map((source) => (
              <SourceCard
                traffic={
                  traffic.isError
                    ? null
                    : traffic.data?.items.find((x) => x.id === source.id)
                }
                key={source.id}
                source={source}
                links={links}
                mine={source.owner_id === actor}
                selected={selection.has(source.id)}
                selectionFull={selection.size >= subscriptionSourceLimit}
                onOpen={() => setSelected(source.id)}
                onUse={() => setSingleSource(source)}
                onSelect={(checked) =>
                  setSelection((previous) => {
                    const next = new Map(previous);
                    if (checked) next.set(source.id, source);
                    else next.delete(source.id);
                    return next;
                  })
                }
              />
            ))}
          </div>
          {!visible?.length && (
            <p role="status" className="text-sm text-muted-foreground">
              {t(filtered ? "listFilters.noSources" : "sources.empty")}
              {!filtered && (
                <Button asChild variant="link">
                  <Link to="/circle">{t("libraryUX.findFriends")}</Link>
                </Button>
              )}
            </p>
          )}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
      </section>
      {selected === "new" && <SourceEditor close={() => setCreating(false)} />}
      {singleSource && (
        <UseSource
          sources={[singleSource]}
          close={() => setSingleSource(null)}
        />
      )}
      {using && (
        <UseSource
          sources={chosen}
          existingOnly
          close={() => setUsing(false)}
        />
      )}
    </>
  );
}
