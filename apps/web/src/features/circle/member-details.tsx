import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  publicMemberSchema,
  sourcesResponseSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager } from "./common";
import { MemberShareCount } from "./member-share-count";
import { MemberGroups } from "./member-groups";
import { MemberAvatar } from "../../components/member-avatar";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "../../components/ui/sheet";
type Member = z.infer<typeof publicMemberSchema>;
export function MemberDetails({
  member,
  close,
  restoreFocus,
  self = false,
}: {
  member: Pick<Member, "id" | "display_name">;
  close: () => void;
  restoreFocus: () => void;
  self?: boolean;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery("/members/" + member.id, publicMemberSchema);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent
        showCloseButton={false}
        className="w-full sm:max-w-xl overflow-y-auto p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        {(!query.data || query.isError) && (
          <SheetHeader className="p-0">
            <SheetTitle>{member.display_name}</SheetTitle>
            <SheetDescription>
              {t(self ? "sessions.previewHint" : "circle.directoryHint")}
            </SheetDescription>
            <SheetClose asChild>
              <Button variant="ghost">{t("common.close")}</Button>
            </SheetClose>
          </SheetHeader>
        )}
        <QueryView query={query}>
          {query.data && !query.isError && (
            <MemberProfile member={query.data} self={self} />
          )}
        </QueryView>
      </SheetContent>
    </Sheet>
  );
}
function MemberProfile({ member, self }: { member: Member; self: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <SheetHeader className="p-0">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <MemberAvatar member={member} className="size-12 shrink-0" />
            <div className="min-w-0">
              <SheetTitle className="break-words">
                {member.display_name}
              </SheetTitle>
              <Badge variant="secondary">{t("auth." + member.role)}</Badge>
            </div>
          </div>
          <SheetClose asChild>
            <Button variant="ghost">{t("common.close")}</Button>
          </SheetClose>
        </div>
        <SheetDescription>
          {t(self ? "sessions.previewHint" : "circle.directoryHint")}
        </SheetDescription>
      </SheetHeader>
      {member.bio && (
        <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
          {member.bio}
        </p>
      )}
      <MemberGroups groups={member.groups} />
      {!self && <MemberShares member={member} />}
    </>
  );
}
function MemberShares({ member }: { member: Member }) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    query = useCircleQuery(
      "/sources?" +
        new URLSearchParams({
          owner_id: member.id,
          view: "visible_shared",
          ...(cursor ? { cursor } : {}),
        }),
      sourcesResponseSchema,
    );
  return (
    <>
      <div className="space-y-2">
        <h3>{t("shell.visibleShares")}</h3>
        <MemberShareCount count={member.visible_share_count} />
      </div>
      <QueryView query={query}>
        {query.data?.items.length ? (
          query.data.items.map((source) => (
            <div
              key={source.id}
              className="grid gap-3 rounded-lg border border-border p-4"
            >
              <strong>{source.name}</strong>
              <p>
                {t("subscriptions.nodeCount", { count: source.nodes.length })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to={"/subscriptions/new?source=" + source.id}>
                    {t("shell.useSource")}
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to={"/sources/" + source.id}>
                    {t("shell.viewSource")}
                  </Link>
                </Button>
              </div>
            </div>
          ))
        ) : (
          <p>{t("shell.noVisibleShares")}</p>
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
