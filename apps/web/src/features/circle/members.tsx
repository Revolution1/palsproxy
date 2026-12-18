import {StatusBadge} from "../../components/status-badge";
import { ChevronRight } from "lucide-react";
import { AdminMemberDetails } from "./admin-member-details";
import { Link } from "react-router-dom";
import { formatDate } from "../../i18n";
import { DirectoryFilters } from "./directory-filters";
import { useSearchUpdate } from "../../lib/use-search-update";
import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  membersResponseSchema,
  managedMembersResponseSchema,
  type z,
  type managedMemberSchema,
} from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager, Feedback, queryAccessDenied } from "./common";
import { Button } from "../../components/ui/button";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
import { FilterSelect } from "../../components/list-filters";
export function Members({
  manager = false,
  owner = false,
}: {
  manager?: boolean;
  owner?: boolean;
}) {
  const { t } = useTranslation(),
    [editing, setEditing] = useState<z.infer<
      typeof managedMemberSchema
    > | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const detailTriggerId = useRef<string | null>(null);
  const detailTriggers = useRef(new Map<string, HTMLButtonElement>());
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("cursor") ?? "";
  const name = search.get("q") ?? "";
  const group = search.get("group_id") ?? "";
  const role = search.get("role") ?? "";
  const status = search.get("status") ?? "";
  const filters = new URLSearchParams();
  if (manager && role) filters.set("role", role);
  if (manager && status) filters.set("status", status);
  if (name.trim()) filters.set("q", name.trim());
  if (group) filters.set("group_id", group);
  const setCursor = (value: string) =>
    updateSearch((next) => {
      if (value) next.set("cursor", value);
      else next.delete("cursor");
    });
  const query = useCircleQuery<
    | z.infer<typeof managedMembersResponseSchema>
    | z.infer<typeof membersResponseSchema>
  >(
    (manager ? "/admin/members" : "/members") + "?" + filters,
    manager ? managedMembersResponseSchema : membersResponseSchema,
    cursor,
  );
  const canManage = manager && !queryAccessDenied(query);
  useEffect(() => {
    if (!canManage) setEditing(null);
  }, [canManage]);
  return (
    <section className={manager ? "space-y-6" : "panel"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {manager ? (
            <h1>{t("circle.memberAdmin")}</h1>
          ) : (
            <h2>{t("circle.members")}</h2>
          )}
          <p className="mt-2 text-muted-foreground">
            {t(manager ? "circle.adminHint" : "circle.directoryHint")}
          </p>
        </div>
        {manager && (
          <Button asChild>
            <Link to="/admin/invites">{t("auth.inviteTitle")}</Link>
          </Button>
        )}
      </div>
      <DirectoryFilters
        name={name}
        group={group}
        onChange={(key, value) =>
          updateSearch((next) => {
            if (value) next.set(key, value);
            else next.delete(key);
            next.delete("cursor");
          }, true)
        }
        onClear={filters.size ? () => updateSearch((next) => {
          for (const key of ["q", "group_id", "role", "status", "cursor"]) next.delete(key);
        }) : undefined}
      >
        {manager && (
          <>
            <FilterSelect
              label={t("auth.role")}
              value={role || "all"}
              onChange={(event) =>
                updateSearch((next) => {
                  if (event.target.value === "all") next.delete("role");
                  else next.set("role", event.target.value);
                  next.delete("cursor");
                })
              }
            >
              <option value="all">{t("memberAdmin.allRoles")}</option>
              {["owner", "admin", "member"].map((value) => (
                <option key={value} value={value}>
                  {t("auth." + value)}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect
              label={t("circle.status")}
              value={status || "all"}
              onChange={(event) =>
                updateSearch((next) => {
                  if (event.target.value === "all") next.delete("status");
                  else next.set("status", event.target.value);
                  next.delete("cursor");
                })
              }
            >
              <option value="all">{t("memberAdmin.allStates")}</option>
              {["active", "suspended", "pending_verification"].map((value) => (
                <option key={value} value={value}>
                  {t("circle." + value)}
                </option>
              ))}
            </FilterSelect>
          </>
        )}
      </DirectoryFilters>
      <QueryView query={query}>
        <Table className="admin-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t("circle.name")}</TableHead>
              <TableHead>{t("auth.role")}</TableHead>
              {manager && (
                <>
                  <TableHead className="hidden sm:table-cell">{t("common.email")}</TableHead>
                  <TableHead>{t("circle.status")}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t("memberAdmin.joined")}</TableHead>
                </>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data?.items.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                  <div className="flex flex-col items-start">
                    {!manager && <span className="break-words font-medium">{m.display_name}</span>}
                    {manager && "email" in m && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-auto px-0 text-left whitespace-normal [overflow-wrap:anywhere]"
                        ref={(node) => {
                          if (node) detailTriggers.current.set(m.id, node);
                          else detailTriggers.current.delete(m.id);
                        }}
                        onClick={() => {
                          setDetailError(null);
                          detailTriggerId.current = m.id;
                          setEditing(m as z.infer<typeof managedMemberSchema>);
                        }}
                      >
                        {m.display_name}<span className="sr-only"> {t("memberAdmin.viewDetails")}</span>
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </TableCell>
                <TableCell>{t("auth." + m.role)}</TableCell>
                {manager && "email" in m && (
                  <>
                    <TableCell className="hidden sm:table-cell">{String(m.email)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <StatusBadge tone={m.status==="active"?"success":m.status==="suspended"?"error":"warning"}>{t("circle."+String(m.status))}</StatusBadge>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {formatDate(Date.parse(m.created_at) / 1000)}
                    </TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!query.data?.items.length && <p role="status">{t(filters.size ? "circle.noMatchingMembers" : "circle.empty")}</p>}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
      <Feedback error={detailError} />
      {canManage && editing && (
        <AdminMemberDetails
          key={editing.id}
          id={editing.id}
          owner={owner}
          close={() => setEditing(null)}
          onAccessDenied={(error) => {
            setDetailError(error);
            setEditing(null);
          }}
          restoreFocus={() => {
            if (detailTriggerId.current)
              detailTriggers.current.get(detailTriggerId.current)?.focus();
          }}
        />
      )}
    </section>
  );
}
