import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  dnsConnectionsSchema,
  recipesResponseSchema,
  groupsResponseSchema,
  membersResponseSchema,
  sourcesResponseSchema,
  subscriptionsResponseSchema,
  machinesResponseSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager } from "./common";
import { CheckField } from "../../components/fields";
export function ResourcePicker({
  kind,
  selected,
  onChange,
  disabled,
}: {
  kind:
    | "dns-connections"
    | "recipes"
    | "groups"
    | "members"
    | "sources"
    | "subscriptions"
    | "machines";
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState("");
  const query = useCircleQuery<
    | z.infer<typeof dnsConnectionsSchema>
    | z.infer<typeof recipesResponseSchema>
    | z.infer<typeof groupsResponseSchema>
    | z.infer<typeof membersResponseSchema>
    | z.infer<typeof sourcesResponseSchema>
    | z.infer<typeof subscriptionsResponseSchema>
    | z.infer<typeof machinesResponseSchema>
  >(
    "/" + kind,
    kind === "dns-connections"
      ? dnsConnectionsSchema
      : kind === "recipes"
        ? recipesResponseSchema
        : kind === "machines"
          ? machinesResponseSchema
          : kind === "subscriptions"
            ? subscriptionsResponseSchema
            : kind === "sources"
              ? sourcesResponseSchema
              : kind === "groups"
                ? groupsResponseSchema
                : membersResponseSchema,
    cursor,
  );
  return (
    <div className="rounded-lg border p-3">
      <p>
        {t(
          kind === "dns-connections"
            ? "keyResources.dns_connections"
            : kind === "recipes"
              ? "recipes.allowed"
              : kind === "machines"
                ? "machines.allowed"
                : kind === "subscriptions"
                  ? "circle.allowedSubscriptions"
                  : kind === "sources"
                    ? "sources.title"
                    : kind === "groups"
                      ? "circle.allowedGroups"
                      : "circle.allowedMembers",
        )}
      </p>
      <QueryView query={query}>
        <div className="grid gap-2">
          {query.data?.items.map((item) => (
            <label className="flex items-center gap-2" key={item.id}>
              <CheckField
                checked={selected.includes(item.id)}
                disabled={
                  disabled ||
                  (!selected.includes(item.id) && selected.length >= 100)
                }
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  )
                }
              />
              {"name" in item ? item.name : item.display_name}
            </label>
          ))}
        </div>
        {!query.data?.items.length && (
          <p className="hint">{t("circle.empty")}</p>
        )}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </div>
  );
}
