import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Copy, Eye, QrCode } from "lucide-react";
import { LinkCompatibility } from "./format-compatibility";
import { OutputFormat, outputLabel } from "./output-format";
import {
  subscriptionLinkSchema,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Modal } from "../../components/ui/common";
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
  header,
}: {
  id: string;
  revision?: number;
  linkId?: string;
  initialTarget?: SubscriptionTarget;
  disabled?: boolean;
  expanded?: boolean;
  children?: React.ReactNode;
  header?: (show: () => void, unavailable: boolean) => React.ReactNode;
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
      aria-haspopup="dialog"
      onClick={() => mutation.mutate("text")}
    >
      <Eye size={15} />
      {t("subscriptionOverview.showLink")}
    </Button>
  );
  return (
    <div className={expanded ? "grid min-w-0 gap-3" : "subscription-controls"}>
      {header?.(() => mutation.mutate("text"), unavailable)}
      <div className={header ? "subscription-import" : "contents"}>
        <OutputFormat
          inline={!!header}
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
          className={
            header
              ? "subscription-import-actions"
              : expanded
                ? "flex flex-wrap gap-2"
                : "subscription-buttons"
          }
        >
          <Button
            type="button"
            disabled={unavailable}
            aria-label={
              header && !copied
                ? t("detail.copy", {
                    format: outputLabel(target, t("configurationPreview.auto")),
                  })
                : undefined
            }
            onClick={() => mutation.mutate("copy")}
          >
            <Copy size={15} />
            {copied
              ? t("subscriptions.copied")
              : header
                ? t("detail.copyShort")
                : t(
                    expanded
                      ? "subscriptions.copyLink"
                      : "subscriptionList.copy",
                  )}
          </Button>
          {children}
          {expanded && (
            <>
              {!header && showLink}
              <Button
                type="button"
                variant="outline"
                disabled={unavailable}
                aria-haspopup="dialog"
                aria-label={t("subscriptionOverview.qr")}
                onClick={() => mutation.mutate("qr")}
              >
                <QrCode size={15} />
                {t(header ? "detail.qrShort" : "subscriptionOverview.qr")}
              </Button>
            </>
          )}
        </div>
      </div>
      {copied && (
        <p role="status" className={expanded ? "text-sm" : "sr-only"}>
          {t(expanded ? "detail.next" : "subscriptions.copied")}
        </p>
      )}
      {!disabled && copied && <LinkCompatibility id={id} target={target} />}
      {!disabled && disclosure && (
        <Modal
          open
          title={t(
            disclosure.mode === "qr"
              ? "subscriptionOverview.qr"
              : "subscriptions.link",
          )}
          description={t(
            disclosure.mode === "qr"
              ? "subscriptionOverview.qrHint"
              : fallback
                ? "subscriptions.copyFallback"
                : "subscriptionOverview.linkHint",
          )}
          onOpenChange={(open) => {
            if (!open) setDisclosure(null);
          }}
        >
          <LinkCompatibility id={id} target={target} />
          {disclosure.mode === "qr" ? (
            <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
              <LinkQR
                url={disclosure.url}
                title={t("subscriptionOverview.qr")}
              />
            </Suspense>
          ) : (
            <>
              <Input
                readOnly
                aria-label={t("subscriptions.link")}
                value={disclosure.url}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                type="button"
                variant="outline"
                className="justify-self-end"
                onClick={() => setDisclosure(null)}
              >
                {t("subscriptionOverview.hideLink")}
              </Button>
            </>
          )}
        </Modal>
      )}
      <Feedback error={mutation.error} />
    </div>
  );
}
