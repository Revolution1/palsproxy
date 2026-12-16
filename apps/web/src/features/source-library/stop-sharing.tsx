import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sourceSchema,
  sourceSharingPreviewSchema,
  okSchema,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { SharingReview } from "./sharing";

export function StopSourceSharing({
  sourceId,
  member,
  sourceName,
}: { sourceId: string } & (
  | { member: { member_id: string; display_name: string }; sourceName?: never }
  | { member?: undefined; sourceName: string }
)) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  const preview = useMutation({
    mutationFn: async () => {
      const current = await api(`/api/v1/sources/${sourceId}`, sourceSchema);
      return api(
        `/api/v1/sources/${sourceId}/sharing/preview`,
        sourceSharingPreviewSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sharing: member
              ? {
                  ...current.sharing,
                  excluded_member_ids: [
                    ...new Set([
                      ...current.sharing.excluded_member_ids,
                      member.member_id,
                    ]),
                  ],
                }
              : { ...current.sharing, visibility: "private", groups: [] },
            distribution: null,
          }),
        },
      );
    },
  });
  const save = useCircleCommand(okSchema),
    pending = preview.isPending || save.isPending;
  const load = () => {
    save.reset();
    preview.mutate();
  };
  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        variant="outline"
        onClick={() => {
          setOpen(true);
          load();
        }}
      >
        {t(member ? "sharingSettings.stop" : "sharingSettings.stopAll")}
      </Button>
      {open && (
        <Modal
          open
          onOpenChange={(v) => !v && !pending && setOpen(false)}
          title={t(
            member
              ? "sharingSettings.stopTitle"
              : "sharingSettings.stopAllTitle",
            { name: member?.display_name ?? sourceName },
          )}
          description={t(
            member ? "sharingSettings.stopHint" : "sharingSettings.stopAllHint",
          )}
          className="sm:max-w-xl"
        >
          <Feedback error={preview.error} pending={preview.isPending} />
          {preview.data && (
            <SharingReview
              data={preview.data}
              error={save.error}
              pending={pending}
              cancel={() => setOpen(false)}
              save={async () => {
                try {
                  await save.mutateAsync({
                    path: `/sources/${sourceId}/sharing`,
                    method: "PUT",
                    revision: preview.data.revision,
                    input: {
                      ...preview.data.proposal,
                      preview_token: preview.data.preview_token,
                    },
                  });
                  setOpen(false);
                } catch {
                  /* Keep the impact and explicit retry action visible. */
                }
              }}
            />
          )}
          {(preview.isError || save.isError) && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={load}
            >
              {t("sharingSettings.retryPreview")}
            </Button>
          )}
        </Modal>
      )}
    </>
  );
}
