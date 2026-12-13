import { useState } from "react";
import { Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  managedMemberDetailSchema,
  managedMembersResponseSchema,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { useCircleQuery } from "./hooks";
import { Pager, QueryView } from "./common";

function SelectedMember({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    "/admin/members/" + encodeURIComponent(id),
    managedMemberDetailSchema,
  );
  return !query.isError && query.data?.display_name
    ? query.data.display_name
    : t("adminAudit.selectedMember");
}

export function AuditMemberFilter({ id, onChange }: {
  id: string;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      <Button variant="outline" className="h-auto min-h-11 whitespace-normal text-start" onClick={() => setOpen(true)}>
        <Users className="size-4" aria-hidden="true" />
        {id ? <SelectedMember id={id} /> : t("adminAudit.chooseMember")}
      </Button>
      {id && (
        <Button variant="ghost" className="min-h-11" onClick={() => onChange("")}>
          {t("adminAudit.clearMember")}
        </Button>
      )}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t("adminAudit.chooseMember")}
        description={t("adminAudit.chooseMemberHint")}
      >
        {open && <MemberResults select={(next) => {
          onChange(next);
          setOpen(false);
        }} />}
      </Modal>
    </div>
  );
}

function MemberResults({ select }: { select: (id: string) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    "/admin/members?" + new URLSearchParams({ q: name.trim() }),
    managedMembersResponseSchema,
    cursor,
  );
  return (
    <div className="grid gap-3">
      <Input
        aria-label={t("circle.searchMembers")}
        placeholder={t("circle.searchMembers")}
        value={name}
        maxLength={80}
        onChange={(event) => {
          setName(event.target.value);
          setCursor("");
        }}
      />
      <QueryView query={query}>
        <div className="grid max-h-56 gap-1 overflow-y-auto">
          {query.data?.items.map((member) => (
            <Button key={member.id} variant="ghost" onClick={() => select(member.id)}
              className="h-auto min-h-11 flex-col items-start whitespace-normal text-start [overflow-wrap:anywhere]">
              <span>{member.display_name}</span>
              <span className="text-xs text-muted-foreground">{member.email || t("auth." + member.role)}</span>
            </Button>
          ))}
          {!query.data?.items.length && <p>{t("circle.empty")}</p>}
        </div>
        <Pager cursor={cursor} next={query.data?.next_cursor} onChange={setCursor} />
      </QueryView>
    </div>
  );
}
