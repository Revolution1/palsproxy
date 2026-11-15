import { useState } from "react";
import { useTranslation } from "react-i18next";
import { invitationResponseSchema } from "@palsproxy/contracts";
import { useCircleCommand } from "./hooks";
import { Feedback } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Modal } from "../../components/ui/common";

export function InvitationReveal({id, close}: {id: string; close: () => void}) {
  const {t} = useTranslation();
  const command = useCircleCommand(invitationResponseSchema, {gcTime: 0});
  const [copied, setCopied] = useState(false);
  return <Modal open title={t("inviteAdmin.reveal")} description={t("inviteAdmin.recoveryHint")} onOpenChange={open => {if(!open) {command.reset();close();}}}>
    <div className="space-y-4">
      <Feedback error={command.error} />
      {!command.data ? <Button disabled={command.isPending} onClick={() => command.mutate({path: "/invitations/" + id + "/reveal"})}>{t(command.isPending ? "common.working" : "inviteAdmin.reveal")}</Button> : <>
        <Input aria-label={t("inviteAdmin.link")} value={command.data.url} readOnly />
        <Button onClick={async () => {try {await navigator.clipboard.writeText(command.data!.url);setCopied(true);}catch {setCopied(false);}}}>{t(copied ? "common.copied" : "common.copy")}</Button>
      </>}
    </div>
  </Modal>;
}
