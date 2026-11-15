import { useContext, useRef, useState } from "react";
import { MemberDetails } from "../circle/member-details";
import { Button } from "../../components/ui/button";
import { useTranslation } from "react-i18next";
import type {
  SourceUsageResponse,
  SourceUsageMember,
} from "@palsproxy/contracts";
import { ActorContext } from "../circle/hooks";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../../components/ui/table";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { StopSourceSharing } from "./stop-sharing";
import { formatNumber, formatDate } from "../../i18n";

function Authorization({ member }: { member: SourceUsageMember }) {
  const { t } = useTranslation(),
    route = member.authorization;
  return (
    <div className="grid gap-2">
      <span>{t("sourceUsage.routes." + route.kind)}</span>
      {member.is_excluded && (
        <Badge variant="outline">{t("sourceUsage.excluded")}</Badge>
      )}
      {route.kind === "groups" && (
        <div className="flex flex-wrap gap-1">
          {route.groups.map((group) => (
            <Badge
              variant="outline"
              key={group.id}
              className="max-w-full whitespace-normal break-words"
            >
              {group.name}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
export function SourceUsageMembers({
  data,
  sourceId,
}: {
  data: SourceUsageResponse;
  sourceId: string;
}) {
  const { t } = useTranslation(),
    actor = useContext(ActorContext);
  const [person, setPerson] = useState<{
    id: string;
    display_name: string;
  } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <div className="resource-list">
        <Table className="source-usage-table">
          <TableHeader>
            <TableRow>
              {[
                "member",
                "authorization",
                "bindings",
                "distribution",
                "restriction",
                "actions",
              ].map((key) => (
                <TableHead key={key}>
                  <span className="inline-flex items-center gap-1">
                    {t("sourceUsage.columns." + key)}
                    {["bindings", "distribution", "restriction"].includes(
                      key,
                    ) && (
                      <HelpTip label={t("sourceUsage.columns." + key)}>
                        {t("sourceUsage.columnHelp." + key)}
                      </HelpTip>
                    )}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((row) => (
              <TableRow key={row.member_id}>
                <TableCell data-label={t("usage.member")}>
                  <Button
                    variant="link"
                    className="h-auto p-0 whitespace-normal text-left"
                    onClick={(event) => {
                      trigger.current = event.currentTarget;
                      setPerson({
                        id: row.member_id,
                        display_name: row.display_name,
                      });
                    }}
                  >
                    {row.display_name}
                  </Button>
                  {row.member_id === actor && (
                    <Badge className="ml-2" variant="secondary">
                      {t("sourceUsage.self")}
                    </Badge>
                  )}
                </TableCell>
                <TableCell data-label={t("sourceUsage.columns.authorization")}>
                  <Authorization member={row} />
                </TableCell>
                <TableCell data-label={t("sourceUsage.columns.bindings")}>
                  <div className="grid gap-2">
                    <span>
                      {t(
                        row.active_subscriptions + row.paused_subscriptions > 0
                          ? "sourceUsage.bound"
                          : "sourceUsage.notBound",
                      )}
                    </span>
                    <p className="hint">
                      {t("sourceUsage.subscriptionCounts", {
                        active: formatNumber(row.active_subscriptions),
                        paused: formatNumber(row.paused_subscriptions),
                      })}
                    </p>
                  </div>
                </TableCell>
                <TableCell data-label={t("sourceUsage.columns.distribution")}>
                  <div className="grid gap-2">
                    <span>
                      {row.distribution_count > 0
                        ? t("sourceUsage.downloadCount", {
                            value: formatNumber(row.distribution_count),
                          })
                        : t("usage.never")}
                    </span>
                    {row.last_distributed_at !== null && (
                      <>
                        <p className="hint">
                          {t("sourceUsage.last", {
                            time: formatDate(row.last_distributed_at),
                          })}
                        </p>
                        <HelpTip label={t("sourceUsage.first")}>
                          {t("sourceUsage.firstAt", {
                            time: formatDate(row.first_distributed_at!),
                          })}
                        </HelpTip>
                      </>
                    )}
                  </div>
                </TableCell>
                <TableCell data-label={t("sourceUsage.columns.restriction")}>
                  <div className="grid gap-2">
                    <span>{t("usage." + row.current_access)}</span>
                    <p className="hint">
                      {row.access_reason !== "available"
                        ? t("sourceUsage.reasons." + row.access_reason)
                        : data.summary.node_count === null
                          ? t("sourceUsage.unknownNodes")
                          : data.summary.node_count === 0
                            ? t("sourceUsage.emptyNodes")
                            : data.budget?.capacity === "full"
                              ? t("sourceUsage.newIpRestricted")
                              : data.budget?.capacity === "index_pending"
                                ? t("sourceUsage.indexRestricted")
                                : data.budget === null
                                  ? t("sourceUsage.managedCheck")
                                  : t("sourceUsage.downloadRecheck")}
                    </p>
                  </div>
                </TableCell>
                <TableCell data-label={t("usage.actions")}>
                  {row.member_id !== actor && !row.is_excluded ? (
                    <StopSourceSharing sourceId={sourceId} member={row} />
                  ) : (
                    "—"
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {person && (
        <MemberDetails
          key={person.id}
          member={person}
          close={() => setPerson(null)}
          restoreFocus={() => trigger.current?.focus()}
        />
      )}
    </>
  );
}
