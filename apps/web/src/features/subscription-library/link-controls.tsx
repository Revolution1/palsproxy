import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Copy, Eye, QrCode } from "lucide-react";
import { subscriptionLinkSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { api, ApiError } from "../../lib/api";
import { Feedback } from "../circle/common";

const LinkQR = lazy(() => import("./link-qr"));

export function SubscriptionLinkControls({
  id,
  revision,
  linkId,
  disabled = false,
  expanded = false,
}: {
  id: string;
  revision?: number;
  linkId?: string;
  disabled?: boolean;
  expanded?: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const request = useRef<AbortController | null>(null);
  const [disclosure, setDisclosure] = useState<{
    url: string;
    mode: "text" | "qr";
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  const mutation = useMutation({
    // Return no secret data to the mutation cache. Each action rechecks current access.
    mutationFn: async (action: "copy" | "text" | "qr") => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setDisclosure(null);
      setCopied(false);
      setFallback(false);
      const result = await api(
        linkId
          ? `/api/v1/subscriptions/${id}/links/${encodeURIComponent(linkId)}/secret`
          : `/api/v1/subscriptions/${id}/link`,
        subscriptionLinkSchema,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (
        result.status === "paused" ||
        (revision !== undefined && result.revision !== revision)
      ) {
        void client.invalidateQueries({ queryKey: ["circle"] });
        throw new ApiError("revision_conflict", "Subscription changed.");
      }
      if (action !== "copy") {
        setDisclosure({ url: result.url, mode: action });
        return;
      }
      try {
        await navigator.clipboard.writeText(result.url);
        if (!controller.signal.aborted) setCopied(true);
      } catch {
        if (!controller.signal.aborted) {
          setDisclosure({ url: result.url, mode: "text" });
          setFallback(true);
        }
      }
    },
  });
  const unavailable = disabled || mutation.isPending;
  return (
    <div className="grid min-w-0 gap-3">
      {expanded && !disclosure && (
        <p className="text-sm text-muted-foreground">
          {t("subscriptionOverview.hiddenLink")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={unavailable}
          onClick={() => mutation.mutate("copy")}
        >
          <Copy size={15} />
          {t(copied ? "subscriptions.copied" : "subscriptions.copyLink")}
        </Button>
        {expanded && (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={unavailable}
              onClick={() => mutation.mutate("text")}
            >
              <Eye size={15} />
              {t("subscriptionOverview.showLink")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={unavailable}
              onClick={() => mutation.mutate("qr")}
            >
              <QrCode size={15} />
              {t("subscriptionOverview.qr")}
            </Button>
          </>
        )}
      </div>
      {copied && (
        <p role="status" className="sr-only">
          {t("subscriptions.copied")}
        </p>
      )}
      {disclosure?.mode === "text" && (
        <div className="grid gap-2 min-w-0">
          {fallback && <p role="status">{t("subscriptions.copyFallback")}</p>}
          <Input
            readOnly
            aria-label={t("subscriptions.link")}
            value={disclosure.url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            type="button"
            variant="ghost"
            className="justify-self-start"
            onClick={() => {
              setDisclosure(null);
              setFallback(false);
            }}
          >
            {t("subscriptionOverview.hideLink")}
          </Button>
        </div>
      )}
      <Dialog
        open={disclosure?.mode === "qr"}
        onOpenChange={(open) => {
          if (!open) setDisclosure(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{t("subscriptionOverview.qr")}</DialogTitle>
          <DialogDescription>
            {t("subscriptionOverview.qrHint")}
          </DialogDescription>
          {disclosure?.mode === "qr" && (
            <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
              <LinkQR
                url={disclosure.url}
                title={t("subscriptionOverview.qr")}
              />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
      <Feedback error={mutation.error} />
    </div>
  );
}
