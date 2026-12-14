import { useSearchUpdate } from "../../lib/use-search-update";
import { readSourceSelection } from "../../lib/source-selection";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Plus, ArrowRight, Link2 } from "lucide-react";
import { Heading, Empty } from "../../components/ui/common";
import { SubscriptionCard } from "./card";
import { SelectField } from "../../components/fields";
import { useSearchParams } from "react-router-dom";
import { useNavigate, useParams } from "react-router-dom";
import { ResourcePage } from "../../components/resource-page";
import { SubscriptionDetail } from "./detail";
import { useTranslation } from "react-i18next";
import { sourcesResponseSchema, subscriptionsResponseSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { SubscriptionEditor } from "./editor";
import { Button } from "../../components/ui/button";
import { UrlSearchInput as Input } from "../../components/url-search-input";

export function SubscriptionLibrary() {
  const { t } = useTranslation();
  const { id } = useParams();
  const location = useLocation();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  if (location.pathname.startsWith("/profiles/") && id)
    return <Navigate replace to={"/subscriptions/" + id + location.search} />;
  if (id === "new" && readSourceSelection(search, "create").error)
    return (
      <ResourcePage
        title={t("forms.invalidSelection")}
        description={t("subscriptions.createHint")}
        backTo="/subscriptions"
      >
        <p role="alert">{t("errors.invalid_input")}</p>
      </ResourcePage>
    );
  if (id === "new")
    return (
      <ResourcePage
        title={t("subscriptions.create")}
        description={t("subscriptions.createHint")}
        backTo="/subscriptions"
      >
        <SubscriptionEditor
          initial={
            readSourceSelection(search, "create").ids.length
              ? {
                  name: "",
                  inputs: readSourceSelection(search, "create").ids.map(
                    (source_id) => ({
                      source_id,
                      required: false,
                      selector: { mode: "all" as const },
                    }),
                  ),
                }
              : undefined
          }
          onSaved={(value) =>
            navigate("/subscriptions/" + value, {
              replace: true,
              state: { created: true },
            })
          }
        />
      </ResourcePage>
    );
  if (id) return <SubscriptionDetail key={id} id={id} />;
  return <SubscriptionList />;
}

function SubscriptionList() {
  const { t } = useTranslation();
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("cursor") ?? "";
  const params = new URLSearchParams();
  for (const key of ["q", "status"])
    if (search.get(key)) params.set(key, search.get(key)!);
  const filtered = params.size > 0;
  const query = useCircleQuery(
    "/subscriptions?" + params,
    subscriptionsResponseSchema,
    cursor,
    undefined,
    { staleTime: 10_000 },
  );
  const items = query.data?.items ?? [];
  const firstSubscription = !!query.data && !items.length && !filtered && !cursor;
  const filter = (key: string, value: string) => updateSearch((next) => {
    next.delete("cursor");
    if (value && value !== "all") next.set(key, value);
    else next.delete(key);
  }, key === "q");
  const setCursor = (value: string) => updateSearch((next) => {
    if (value) next.set("cursor", value);
    else next.delete("cursor");
  });
  return (
    <>
      <Heading
        title={t("subscriptions.title")}
        help={t("subscriptions.hint")}
        description={t("subscriptions.hint")}
        action={!firstSubscription && (
          <Button asChild>
            <Link to="/subscriptions/new">
              <Plus size={16} />
              {t("subscriptions.create")}
            </Link>
          </Button>
        )}
      />
      {!firstSubscription && (
        <div className="toolbar subscription-list-toolbar">
          <Input
            className="max-w-sm"
            aria-label={t("shell.searchSubscriptions")}
            placeholder={t("shell.searchSubscriptions")}
            maxLength={80}
            value={search.get("q") ?? ""}
            onChange={(e) => filter("q", e.target.value)}
          />
          <div className="w-full sm:w-40">
            <SelectField
              aria-label={t("subscriptionList.status")}
              value={search.get("status") ?? "all"}
              onChange={(event) => filter("status", event.target.value)}
            >
              <option value="all">{t("subscriptionList.allStatuses")}</option>
              <option value="active">{t("subscriptions.active")}</option>
              <option value="paused">{t("subscriptions.paused")}</option>
            </SelectField>
          </div>
          <Button asChild variant="ghost">
            <Link to="/sources">
              {t("shell.browseSources")}
              <ArrowRight size={16} />
            </Link>
          </Button>
        </div>
      )}
      <QueryView query={query} layout="list">
        {query.data?.total !== undefined && (
          <p role="status" className="subscription-list-total text-sm text-muted-foreground">
            {t("subscriptionList.total", { count: query.data.total })}
          </p>
        )}
        <div className="subscription-grid">
          {items.map((item) => (
            <SubscriptionCard key={item.id} item={item} />
          ))}
        </div>
        {firstSubscription && <FirstSubscription />}
        {!firstSubscription && !items.length && (
          <Empty
            title={t(filtered ? "shell.noMatches" : "subscriptions.empty")}
          >
            {filtered && (
              <Button variant="outline" onClick={() => updateSearch((next) => { for (const key of [...next.keys()]) next.delete(key); })}>
                {t("subscriptionList.clear")}
              </Button>
            )}
            <Button asChild>
              <Link to="/subscriptions/new"><Plus aria-hidden="true" /> {t("subscriptions.create")}</Link>
            </Button>
          </Empty>
        )}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </>
  );
}


function FirstSubscription() {
  const { t } = useTranslation();
  const sources = useCircleQuery(
    "/sources?view=all&status=active",
    sourcesResponseSchema,
  );
  const hasReadySource = sources.data?.items.some((source) =>
    source.nodes.length > 0 && source.managed_ready !== false && !source.distribution_paused,
  );
  const hasNoSources =
    sources.isSuccess && sources.data.items.length === 0 && !sources.data.next_cursor;
  const hint = hasReadySource
    ? "subscriptionList.readyHint"
    : hasNoSources
      ? "subscriptionList.noSourcesHint"
      : "subscriptionList.firstHint";
  return (
    <section className="grid justify-items-start gap-3 rounded-xl border bg-card p-5 sm:p-8">
      <span className="rounded-lg bg-muted p-2.5">
        <Link2 className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-xl font-semibold">{t("subscriptionList.firstTitle")}</h2>
      <p className="text-sm text-muted-foreground">
        {t(hint)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={hasNoSources ? "/sources/new" : "/subscriptions/new"}>
            <Plus aria-hidden="true" />
            {t(hasNoSources ? "sources.add" : "subscriptions.create")}
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={hasNoSources ? "/sources?view=friends" : "/sources"}>{t("shell.browseSources")}</Link>
        </Button>
      </div>
    </section>
  );
}
