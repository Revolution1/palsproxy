import { useContext, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { groupsResponseSchema } from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { ActorContext } from "./hooks";
import { Feedback } from "./common";
import {
  ListFilters,
  FilterSelect,
  FilterSearch,
} from "../../components/list-filters";
import { Button } from "../../components/ui/button";

export function DirectoryFilters({
  name,
  group,
  onChange,
  onClear,
  children,
}: {
  children?: ReactNode;
  onClear?: () => void;
  name: string;
  group: string;
  onChange: (key: "q" | "group_id", value: string) => void;
}) {
  const { t } = useTranslation();
  const actor = useContext(ActorContext);
  const groups = useInfiniteQuery({
    queryKey: ["circle", actor, "directory-groups"],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      api(
        "/api/v1/groups" +
          (pageParam ? "?cursor=" + encodeURIComponent(pageParam) : ""),
        groupsResponseSchema,
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const options = groups.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="mb-4 space-y-3">
      <ListFilters onClear={onClear}>
        <FilterSearch
          label={t("listFilters.nickname")}
          value={name}
          maxLength={80}
          aria-label={t("circle.searchMembers")}
          onChange={(event) => onChange("q", event.target.value)}
        />
        <FilterSelect
          label={t("listFilters.group")}
          value={group || "all"}
          aria-label={t("circle.filterGroup")}
          onChange={(event) =>
            onChange(
              "group_id",
              event.target.value === "all" ? "" : event.target.value,
            )
          }
        >
          <option value="all">{t("circle.allGroups")}</option>
          {group && !options.some((item) => item.id === group) && (
            <option value={group}>{t("circle.selectedGroup")}</option>
          )}
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {item.status === "archived" ? " · " + t("circle.archived") : ""}
            </option>
          ))}
        </FilterSelect>
        {children}
      </ListFilters>
      {groups.isPending && (
        <p className="hint" role="status">
          {t("common.loading")}
        </p>
      )}
      {groups.isError && (
        <div className="rounded-lg border p-3 space-y-2">
          <p className="text-sm">{t("circle.groupsLoadFailed")}</p>
          <Feedback error={groups.error} />
          <Button
            variant="outline"
            disabled={groups.isFetching}
            onClick={() =>
              void (groups.isFetchNextPageError
                ? groups.fetchNextPage()
                : groups.refetch())
            }
          >
            {t("common.retry")}
          </Button>
        </div>
      )}
      {groups.hasNextPage && !groups.isFetchNextPageError && (
        <Button
          variant="outline"
          disabled={groups.isFetchingNextPage}
          onClick={() => void groups.fetchNextPage()}
        >
          {t("circle.moreGroups")}
        </Button>
      )}
    </div>
  );
}
