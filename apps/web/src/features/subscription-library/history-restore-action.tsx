import {siteDateTimeFormat} from "../../i18n";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToastStack } from "../../components/arc/toast-stack/toast-stack";
import {
  subscriptionRestoreResultSchema,
  type subscriptionRestorePreviewSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { isUnconfirmedMutation } from "../../lib/api";
import { ConfirmAction } from "../../components/confirm-action";
import { Button } from "../../components/ui/button";

export function HistoryRestoreAction({
  preview,
  onState,
  onRestored,
}: {
  preview: z.infer<typeof subscriptionRestorePreviewSchema>;
  onState: (value: { pending: boolean; uncertain: boolean }) => void;
  onRestored: (revision: number) => void;
}) {
  const { toast } = useToastStack();
  const { t, i18n } = useTranslation(),
    mutation = useCircleCommand(subscriptionRestoreResultSchema);
  const [expired, setExpired] = useState(false);
  const uncertain = isUnconfirmedMutation(mutation.error);
  const stale = !!mutation.error && !uncertain;
  useEffect(() => {
    onState({ pending: mutation.isPending, uncertain });
  }, [mutation.isPending, uncertain, onState]);
  useEffect(
    () => () => onState({ pending: false, uncertain: false }),
    [onState],
  );
  useEffect(() => {
    const delay = new Date(preview.expires_at!).getTime() - Date.now();
    setExpired(delay <= 0);
    const timer = setTimeout(() => setExpired(true), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [preview.expires_at]);
  return (
    <div className="grid gap-3 border-t border-border pt-4">
      <p className="text-sm text-muted-foreground">
        {t("historyRestore.hint")}
      </p>
      {uncertain && (
        <p role="status" className="text-sm">
          {t("historyRestore.uncertain")}
        </p>
      )}
      {(expired || stale) && !uncertain && (
        <p role="status" className="text-sm">
          {t("historyRestore.refreshRequired")}
        </p>
      )}
      <ConfirmAction
        variant="default"
        title={t("historyRestore.title")}
        confirmLabel={t(uncertain ? "historyRestore.retry" : "historyRestore.title")}
        description={t("historyRestore.confirm", {
          name: preview.historical.name,
        })}
        disabled={mutation.isPending || (!uncertain && (expired || stale))}
        trigger={
          <Button
            type="button"
            className="justify-self-start"
            disabled={mutation.isPending || (!uncertain && (expired || stale))}
          >
            {t(uncertain ? "historyRestore.retry" : "historyRestore.title")}
          </Button>
        }
        error={
          <>
            <Feedback error={mutation.error} />
            {uncertain && (
              <p className="text-sm">{t("historyRestore.uncertain")}</p>
            )}
            {stale && (
              <p className="text-sm">{t("historyRestore.refreshRequired")}</p>
            )}
          </>
        }
        onConfirm={async () => {
          const result = await mutation.mutateAsync({
            path: `/subscriptions/${preview.subscription_id}/history/${preview.history_id}/restore`,
            input: { preview_token: preview.preview_token },
            revision: preview.current_revision,
          });
          toast({
            type: "success",
            title: t("historyRestore.success", { revision: result.revision }),
          });
          onRestored(result.revision);
        }}
      />
      <p className="text-xs text-muted-foreground">
        {t("historyRestore.expires", {
          time: siteDateTimeFormat(i18n.language, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }).format(new Date(preview.expires_at!)),
        })}
      </p>
    </div>
  );
}
