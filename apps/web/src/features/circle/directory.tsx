import { ArrowUpRight, FolderTree, Share2, Users } from "lucide-react";
import { MyShares } from "./my-shares";
import { MemberShareCount } from "./member-share-count";
import { MemberGroups } from "./member-groups";
import { MemberDetails } from "./member-details";
import { useSearchUpdate } from "../../lib/use-search-update";
import { DirectoryFilters } from "./directory-filters";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  membersResponseSchema,
  type publicMemberSchema,
  type z,
} from "@palsproxy/contracts";
import { Heading } from "../../components/ui/common";
import { MemberAvatar } from "../../components/member-avatar";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { useCircleQuery } from "./hooks";
import { QueryView, Pager } from "./common";
import { Groups } from "./groups";
export function CircleDirectory({ manager }: { manager: boolean }) {
  const { t } = useTranslation();
  const { search, updateSearch } = useSearchUpdate();
  const cursor = search.get("cursor") ?? "";
  const name = search.get("q") ?? "";
  const group = search.get("group_id") ?? "";
  const setCursor = (value: string) =>
    updateSearch((next) => {
      if (value) next.set("cursor", value);
      else next.delete("cursor");
    });
  const changeFilter = (key: "q" | "group_id", value: string) =>
    updateSearch((next) => {
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete("cursor");
    }, true);
  const filters = new URLSearchParams();
  if (name.trim()) filters.set("q", name.trim());
  if (group) filters.set("group_id", group);
  const memberTrigger = useRef<HTMLButtonElement | null>(null);
  const [person, setPerson] = useState<z.infer<
    typeof publicMemberSchema
  > | null>(null);
  const query = useCircleQuery(
    "/members?" + filters,
    membersResponseSchema,
    cursor,
  );
  return (
    <>
      <Heading
        title={t("circle.title")}
        description={t("listFilters.circleHint")}
        help={t("circle.directoryHint")}
      />
      <Tabs
        className="min-w-0 gap-4"
        value={
          ["groups", "shares"].includes(search.get("tab") ?? "")
            ? search.get("tab")!
            : "members"
        }
        onValueChange={(tab) => updateSearch((next) => next.set("tab", tab))}
      >
        <TabsList aria-label={t("circle.title")} variant="line" className="h-auto flex-wrap justify-start">
          <TabsTrigger value="members">
            <Users aria-hidden="true" /> {t("circle.members")}
          </TabsTrigger>
          <TabsTrigger value="groups">
            <FolderTree aria-hidden="true" /> {t("circle.groups")}
          </TabsTrigger>
          <TabsTrigger value="shares">
            <Share2 aria-hidden="true" /> {t("shell.myShares")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="members">
          <DirectoryFilters
            name={name} group={group} onChange={changeFilter}
            onClear={name || group ? () => updateSearch((next) => {
              for (const key of ["q", "group_id", "cursor"]) next.delete(key);
            }, true) : undefined}
          />
          <QueryView query={query}>
            {query.data?.items.length === 0 && (
              <p
                role="status"
                className="rounded-lg border p-6 text-sm text-muted-foreground"
              >
                {t("circle.noMatchingMembers")}
              </p>
            )}
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {query.data?.items.map((member) => (
                <article className="panel flex flex-col gap-4" key={member.id}>
                  <div className="flex items-center gap-3">
                    <MemberAvatar member={member} className="size-12" />
                    <div className="min-w-0">
                      <h2 className="break-words">{member.display_name}</h2>
                      <Badge variant="secondary">
                        {t("auth." + member.role)}
                      </Badge>
                    </div>
                  </div>
                  {member.bio && (
                    <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {member.bio}
                    </p>
                  )}
                  <MemberGroups groups={member.groups} />
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                    <MemberShareCount count={member.visible_share_count} />
                    <Button
                      variant="outline"
                      onClick={(event) => {
                        memberTrigger.current = event.currentTarget;
                        setPerson(member);
                      }}
                    >
                      {t("shell.viewMember")} <ArrowUpRight aria-hidden="true" />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <Pager
              cursor={cursor}
              next={query.data?.next_cursor}
              onChange={setCursor}
            />
          </QueryView>
        </TabsContent>
        <TabsContent value="groups">
          <Groups manager={manager} />
        </TabsContent>
        <TabsContent value="shares">
          <MyShares />
        </TabsContent>
      </Tabs>
      {person && (
        <MemberDetails
          key={person.id}
          member={person}
          close={() => setPerson(null)}
          restoreFocus={() => memberTrigger.current?.focus()}
        />
      )}
    </>
  );
}
