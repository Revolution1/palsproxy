import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  z,
  subscriptionSchema,
  subscriptionsResponseSchema,
  recipeVersionContentSchema,
  recipesResponseSchema,
} from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Pager, QueryView } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { readPlan, planFor, type Plan } from "./local-routing";
import { resolveSourceIds } from "./plan-reuse";

export function CopySource({
  subscriptions,
  initial,
  exclude,
  children,
  dns,
}: {
  subscriptions: boolean;
  initial?: string;
  exclude?: string;
  children?: (plan: Plan) => ReactNode;
  dns?: (value?: import("@palsproxy/contracts").ClientDns) => ReactNode;
}) {
  const { t } = useTranslation();
  const [cursor, page] = useState("");
  const [choice, choose] = useState(initial ?? "");
  const recipes = useCircleQuery(
    "/recipes?kind=template",
    recipesResponseSchema,
    cursor,
    undefined,
    { enabled: !subscriptions },
  );
  const subs = useCircleQuery(
    "/subscriptions",
    subscriptionsResponseSchema,
    cursor,
    undefined,
    { enabled: subscriptions },
  );
  const [id, version] = choice.split(":");
  const valid = z.uuid().safeParse(id).success;
  const donor = useCircleQuery(
    "/subscriptions/" + id,
    subscriptionSchema,
    "",
    undefined,
    { enabled: subscriptions && valid },
  );
  const data =
    subscriptions && valid && !donor.isError ? donor.data : undefined;
  const ref = subscriptions
    ? data?.template
    : valid && /^[1-9]\d{0,8}$/.test(version)
      ? { recipe_id: id, version: Number(version) }
      : undefined;
  const content = useCircleQuery(
    "/recipes/" + ref?.recipe_id + "/versions/" + ref?.version,
    recipeVersionContentSchema,
    "",
    undefined,
    { enabled: !!ref && !dns },
  );
  const base =
    ref && !content.isError
      ? readPlan(content.data?.bundle.payload)
      : undefined;
  const source = data ? planFor(data, base) : base;
  const plan = data && source ? resolveSourceIds(source, data.inputs) : source;
  const label = t(subscriptions ? "copyFlow.other" : "rulePacks.template");
  const listing = subscriptions ? subs : recipes;
  const items = subscriptions
    ? subs.data?.items
        .filter((s) => s.id !== exclude)
        .map((s) => ({ id: s.id, name: s.name }))
    : recipes.data?.items.map((r) => ({
        id: r.id + ":" + r.version,
        name: r.name + " · v" + r.version,
      }));
  const view =
    plan && children ? (
      children(plan)
    ) : (
      <p role="status" className="text-sm">
        {t("copyFlow.noPlan")}
      </p>
    );
  return (
    <>
      <QueryView query={listing}>
        {!!items?.length || valid ? (
          <SelectField
            aria-label={label}
            value={choice || "-"}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="-" disabled>
              {label}
            </option>
            {valid && !items?.some((it) => it.id === choice) && (
              <option value={choice}>
                {data?.name ?? content.data?.name ?? label}
              </option>
            )}
            {items?.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(subscriptions ? "copyFlow.none" : "rulePacks.empty")}
          </p>
        )}
        {(cursor || listing.data?.next_cursor) && (
          <Pager
            cursor={cursor}
            next={listing.data?.next_cursor}
            onChange={(v) => {
              choose("");
              page(v);
            }}
          />
        )}
      </QueryView>
      {valid && !listing.isError && (
        <div className="grid min-w-0 gap-3" key={choice}>
          {subscriptions && (
            <QueryView query={donor}>
              {data && (dns ? dns(data.routing?.dns) : !ref ? view : null)}
            </QueryView>
          )}
          {ref && !dns && <QueryView query={content}>{view}</QueryView>}
        </div>
      )}
    </>
  );
}
