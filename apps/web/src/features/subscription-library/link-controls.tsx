import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Copy, Eye, QrCode } from "lucide-react";
import { LinkCompatibility } from "./format-compatibility";
import { OutputFormat } from "./output-format";
import {
  subscriptionLinkSchema,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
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
  initialTarget = "clash-meta",
  disabled = false,
  expanded = false,
  children,
  more,
}: {
  id: string;
  revision?: number;
  linkId?: string;
  initialTarget?: SubscriptionTarget;
  disabled?: boolean;
  expanded?: boolean;
  children?: React.ReactNode;
  more?: (show: React.ReactNode) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const request = useRef<AbortController | null>(null);
  const [disclosure, setDisclosure] = useState<{
    url: string;
    mode: "text" | "qr";
  } | null>(null);
  const [target, setTarget] = useState<SubscriptionTarget>(initialTarget);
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
      const link = new URL(result.url);
      link.searchParams.set("target", target);
      const url = link.toString();
      if (action !== "copy") {
        setDisclosure({ url, mode: action });
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        if (!controller.signal.aborted) setCopied(true);
      } catch {
        if (!controller.signal.aborted) {
          setDisclosure({ url, mode: "text" });
          setFallback(true);
        }
      }
    },
  });
  const unavailable = disabled || mutation.isPending;
  const showLink = (
    <Button
      type="button"
      variant="outline"
      disabled={unavailable}
      onClick={() => mutation.mutate("text")}
    >
      <Eye size={15} />
      {t("subscriptionOverview.showLink")}
    </Button>
  );
  return (
    <div className={expanded ? "grid min-w-0 gap-3" : "subscription-controls"}>
      <OutputFormat
        compact={!expanded}
        value={target}
        disabled={unavailable}
        onChange={(next) => {
          setTarget(next);
          setDisclosure(null);
          setCopied(false);
          setFallback(false);
          mutation.reset();
        }}
      />
      <div
        className={expanded ? "flex flex-wrap gap-2" : "subscription-buttons"}
      >
        <Button
          type="button"
          disabled={unavailable}
          onClick={() => mutation.mutate("copy")}
        >
          <Copy size={15} />
          {copied
            ? t("subscriptions.copied")
            : more
              ? t("detail.copy", {
                  format:
                    target === "clash-meta"
                      ? "Mihomo"
                      : target === "surge"
                        ? "Surge"
                        : target,
                })
              : t(
                  expanded ? "subscriptions.copyLink" : "subscriptionList.copy",
                )}
        </Button>
        {children}
        {expanded && (
          <>
            {!more && showLink}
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
      {more && !copied && (
        <p className="text-sm text-muted-foreground">{t("detail.linkHint")}</p>
      )}
      {copied && (
        <p role="status" className={expanded ? "text-sm" : "sr-only"}>
          {t(expanded ? "detail.next" : "subscriptions.copied")}
        </p>
      )}
      {more && more(showLink)}
      {!disabled && (copied || disclosure?.mode === "text") && (
        <LinkCompatibility id={id} target={target} />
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
          {!disabled && disclosure?.mode === "qr" && (
            <LinkCompatibility id={id} target={target} />
          )}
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
