import { useEffect, useState, type ReactNode } from "react";
import { Link2, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { okSchema, sourceSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { SourceCreateEditor } from "../source-library/create";
import { ChangeURL } from "../source-library/editor";
import { SourceSyncStatus, isSyncing, syncPollInterval } from "../source-library/sync-status";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { Feedback, QueryView } from "../circle/common";

export function InlineSourceCreator({
  disabled,
  selectionFull,
  onReady,
  children,
}: {
  children?: ReactNode;
  disabled: boolean;
  selectionFull: boolean;
  onReady: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  return (
    // Dialog forms render in a portal. Their submits must not bubble to the subscription form.
    <div onSubmit={(event) => event.stopPropagation()} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {children}
        <Button
          type="button"
          variant="outline"
          disabled={disabled || selectionFull || savedId !== null}
          onClick={() => setOpen(true)}
        >
          <Plus aria-hidden="true" />{t("sources.add")}
        </Button>
      </div>
      {open && (
        <SourceCreateEditor
          close={() => setOpen(false)}
          onCreated={(source) => {
            setOpen(false);
            setSavedId(source.id);
          }}
        />
      )}
      {savedId && (
        <PendingSource
          id={savedId}
          disabled={disabled}
          selectionFull={selectionFull}
          onReady={(id) => {
            onReady(id);
            setSavedId(null);
          }}
          onDismiss={() => setSavedId(null)}
        />
      )}
    </div>
  );
}

function PendingSource({
  id,
  disabled,
  selectionFull,
  onReady,
  onDismiss,
}: {
  id: string;
  disabled: boolean;
  selectionFull: boolean;
  onReady: (id: string) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const query = useCircleQuery("/sources/" + id, sourceSchema, "", syncPollInterval);
  const refresh = useCircleCommand(okSchema);
  const [changingURL, setChangingURL] = useState(false);
  const source = query.data;
  const ready =
    source &&
    source.status === "active" &&
    !source.distribution_paused &&
    source.nodes.length > 0;
  useEffect(() => {
    if (ready && !disabled && !selectionFull) onReady(id);
  }, [ready, disabled, selectionFull, id, onReady]);
  return (
    <section
      className="rounded-lg border border-border p-3 grid gap-3"
      aria-label={t("inlineSource.saved")}
    >
      <p className="text-sm">
        {t(selectionFull ? "inlineSource.full" : "inlineSource.savedHint")}
      </p>
      <QueryView query={query}>
        {source && (
          <>
            <p className="font-medium break-words">{source.name}</p>
            <SourceSyncStatus source={source} refreshing={refresh.isPending} />
            {source.kind === "subscription_url" && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    disabled ||
                    refresh.isPending ||
                    source.remote?.sync?.state === "running" ||
                    source.refresh_paused ||
                    source.status !== "active"
                  }
                  onClick={() =>
                    refresh.mutate(
                      {
                        path: "/sources/" + id + "/refresh",
                        revision: source.revision,
                      },
                      { onSettled: () => void query.refetch() },
                    )
                  }
                >
                  <RefreshCw aria-hidden="true" />{t("sourceSync.retry")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    disabled ||
                    refresh.isPending ||
                    isSyncing(source) ||
                    source.refresh_paused ||
                    source.status !== "active"
                  }
                  onClick={() => setChangingURL(true)}
                >
                  <Link2 aria-hidden="true" />{t("sources.changeURL")}
                </Button>
              </div>
            )}
            {changingURL && (
              <ChangeURL source={source} close={() => setChangingURL(false)} />
            )}
          </>
        )}
      </QueryView>
      <Feedback error={refresh.error} />
      <Button
        type="button"
        variant="ghost"
        disabled={disabled || refresh.isPending}
        onClick={onDismiss}
      >
        {t("inlineSource.later")}
      </Button>
    </section>
  );
}
