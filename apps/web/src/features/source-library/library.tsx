import { Plus } from "lucide-react";
import { SourceCard } from "./card";
import { useContext, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { trafficSchema, sourcesResponseSchema, type Source } from "@palsproxy/contracts";
import { ActorContext, useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Heading } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { UrlSearchInput as Input } from "../../components/url-search-input";
import { SelectField } from "../../components/fields";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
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
  const params = new URLSearchParams();
  for (const key of ["q", "kind", "status"])
    if (search.get(key)) params.set(key, search.get(key)!);
  params.set("view", view);
  const query = useCircleQuery(
    "/sources?" + params,
    sourcesResponseSchema,
    cursor,
    (data) => {
      const intervals = data?.items.map(syncPollInterval).filter((n): n is number => n !== false) ?? [];
      return intervals.length ? Math.min(...intervals) : false;
    },
    { enabled: !selected || selected === "new" },
  );
  const [selection, setSelection] = useState<Map<string, Source>>(
    () => new Map(),
  );
  const [using, setUsing] = useState(false);
  const [singleSource, setSingleSource] = useState<string | null>(null);
  const filter = (key: string, value: string) =>
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("cursor");
        if (value && value !== "all") next.set(key, value);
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
  const ids=query.data?.items.filter(s=>s.kind==="managed").map(s=>s.id).join(",");
  const traffic = useCircleQuery(
    "/traffic?source_ids=" + (ids ?? ""), trafficSchema, "", undefined,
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
        description={t("sources.hint")}
        action={
          <Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t("sources.add")}</Button>
        }
      />
      <div className="rounded-lg border bg-muted/30 p-4 mb-6 text-sm">
        {t("sourceCards.guide")}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <Tabs
          value={view}
          onValueChange={(value) => filter("view", value)}
          className="min-w-0"
        >
          <TabsList className="max-w-full overflow-x-auto justify-start">
            {["all", "mine", "friends"].map((value) => (
              <TabsTrigger key={value} value={value}>
                {t("sourceLibrary." + value)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Input
          className="sm:max-w-xs"
          aria-label={t("sourceLibrary.search")}
          placeholder={t("sourceLibrary.search")}
          value={search.get("q") ?? ""}
          onChange={(event) => filter("q", event.target.value)}
          maxLength={80}
        />
      </div>
      <div className="flex flex-wrap gap-3 mb-5">
        <div className="w-full sm:w-44">
          <SelectField
            aria-label={t("sources.kind")}
            value={search.get("kind") ?? "all"}
            onChange={(event) => filter("kind", event.target.value)}
          >
            <option value="all">{t("sourceLibrary.allKinds")}</option>
            <option value="subscription_url">{t("sources.fromURL")}</option>
            <option value="manual">{t("sources.manual")}</option>
            <option value="managed">{t("sources.managed")}</option>
          </SelectField>
        </div>
        <div className="w-full sm:w-44">
          <SelectField
            aria-label={t("circle.status")}
            value={search.get("status") ?? "all"}
            onChange={(event) => filter("status", event.target.value)}
          >
            <option value="all">{t("sourceLibrary.allStates")}</option>
            <option value="active">{t("sources.active")}</option>
            <option value="archived">{t("sources.archived")}</option>
          </SelectField>
        </div>
      </div>
      {selection.size > 0 && (
        <div className="rounded-lg border bg-muted/30 p-3 flex flex-wrap items-center gap-3 mb-4">
          <span>{t("sourceLibrary.selected", { count: selection.size })}</span>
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
          <Button variant="ghost" onClick={() => setSelection(new Map())}>
            {t("sourceLibrary.clearSelection")}
          </Button>
        </div>
      )}
      <section>
        <QueryView query={query} layout="list">
          <div className="source-grid">
            {query.data?.items.map((source) => (
              <SourceCard
                traffic={traffic.isError ? null : traffic.data?.items.find(x => x.id === source.id)}
                key={source.id}
                source={source}
                mine={source.owner_id === actor}
                selected={selection.has(source.id)}
                selectionFull={selection.size >= 50}
                onOpen={() => setSelected(source.id)}
                onUse={() => setSingleSource(source.id)}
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
          {!query.data?.items.length && <p>{t("sources.empty")}</p>}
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
          sourceId={singleSource}
          close={() => setSingleSource(null)}
        />
      )}
      {using && (
        <UseSource
          sourceIds={[...selection.keys()]}
          existingOnly
          close={() => setUsing(false)}
        />
      )}
    </>
  );
}
