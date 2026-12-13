import { useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  subscriptionFilename,
  subscriptionFullConfigurationSchema,
  type z,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { ConfirmAction } from "../../components/confirm-action";
import { Feedback } from "../circle/common";
export type FullConfiguration = z.infer<
  typeof subscriptionFullConfigurationSchema
>;

export function FullConfigurationActions({
  id,
  name,
  target,
  onReveal,
  revealed,
}: {
  id: string;
  name: string;
  target: SubscriptionTarget;
  onReveal: (value: FullConfiguration | null) => void;
  revealed: boolean;
}) {
  const { t } = useTranslation();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const mutation = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: (signal: AbortSignal) =>
      api(
        `/api/v1/subscriptions/${id}/configuration`,
        subscriptionFullConfigurationSchema,
        {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        },
      ),
  });
  const run = async (download: boolean) => {
    onReveal(null);
    mutation.reset();
    const controller = new AbortController();
    request.current = controller;
    const result = await mutation.mutateAsync(controller.signal);
    if (controller.signal.aborted) return;
    if (!download) {
      onReveal(result);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([result.format === "conf" ? result.conf : result.format === "json" ? result.json : result.yaml], { type: result.format === "conf" ? "text/plain;charset=utf-8" : result.format === "json" ? "application/json;charset=utf-8" : "text/yaml;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = subscriptionFilename(name, result.format);
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    mutation.reset();
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {[false, true].map((download) => (
        <ConfirmAction
          key={String(download)}
          variant="default"
          title={t(
            download
              ? "configurationPreview.download"
              : "configurationPreview.reveal",
          )}
          description={t("configurationPreview.confirmFull")}
          disabled={mutation.isPending}
          trigger={
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
            >
              {t(
                download
                  ? "configurationPreview.download"
                  : "configurationPreview.reveal",
              )}
            </Button>
          }
          onConfirm={() => run(download)}
          error={<Feedback error={mutation.error} />}
        />
      ))}
      {revealed && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            onReveal(null);
            mutation.reset();
          }}
        >
          {t("configurationPreview.hide")}
        </Button>
      )}
    </div>
  );
}
