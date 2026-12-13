import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipeDeletionSchema, z } from "@palsproxy/contracts";
import { ConfirmAction } from "../../components/confirm-action";
import { Button } from "../../components/ui/button";
import { isUnconfirmedMutation } from "../../lib/api";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { RecipeDependencyList } from "./dependencies";
export function DeleteRecipe({ id }: { id: string }) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  return (
    <section className="rounded-lg border border-border p-4 flex flex-col gap-3">
      <h3 className="font-medium">{t("assetDeletion.title")}</h3>
      <p className="text-sm text-muted-foreground">{t("assetDeletion.hint")}</p>
      <div>
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Trash2 aria-hidden="true" /> {t("assetDeletion.review")}
        </Button>
      </div>
      {open && <DeletionReview id={id} close={() => setOpen(false)} />}
    </section>
  );
}
export function DeleteRecipeVersion({
  id,
  version,
}: {
  id: string;
  version: number;
}) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {t("assetDeletion.versionTitle", { version })}
      </Button>
      {open && (
        <DeletionReview
          id={id}
          version={version}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
function DeletionReview({
  id,
  close,
  version,
}: {
  id: string;
  close: () => void;
  version?: number;
}) {
  const { t, i18n } = useTranslation(),
    navigate = useNavigate();
  const path = `/recipes/${id}` + (version ? `/versions/${version}` : "");
  const query = useCircleQuery(path + `/deletion`, recipeDeletionSchema),
    command = useCircleCommand(
      z.object({
        ok: z.literal(true),
        remaining_version: z.number().int().positive().optional(),
      }),
    );
  const [submitted, setSubmitted] = useState<number | null>(null),
    [uncertain, setUncertain] = useState(false);
  const [review, setReview] = useState<z.infer<
    typeof recipeDeletionSchema
  > | null>(null);
  const [needsReview, setNeedsReview] = useState(false);
  useEffect(() => {
    if (!review && query.data && !query.isFetching && !query.isError)
      setReview(query.data);
  }, [review, query.data, query.isFetching, query.isError]);
  const data = query.isError ? undefined : review;
  return (
    <ConfirmAction
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={
        version
          ? t("assetDeletion.versionTitle", { version })
          : t("assetDeletion.title")
      }
      confirmLabel={uncertain ? t("common.retry") : undefined}
      description={t(
        version ? "assetDeletion.versionWarning" : "assetDeletion.warning",
      )}
      disabled={
        !uncertain && (!data?.can_delete || query.isFetching || needsReview)
      }
      error={
        <div className="space-y-3">
          {!uncertain && (
            <QueryView query={query}>
              {data && (
                <div className="flex flex-col gap-3 text-sm">
                  <p>
                    {t(
                      version
                        ? "assetDeletion.oneVersion"
                        : "assetDeletion.versions",
                      {
                        version,
                        count: new Intl.NumberFormat(i18n.language).format(
                          data.version_count,
                        ),
                      },
                    )}
                  </p>
                  {data.has_subscriptions && (
                    <>
                      <p role="alert">
                        {t(
                          version
                            ? "assetDeletion.versionBound"
                            : "assetDeletion.bound",
                        )}
                      </p>
                      <div className="max-h-48 overflow-y-auto rounded-md border border-border p-3">
                        <h4 className="mb-3 font-medium">
                          {t("assetVersions.dependencies")}
                        </h4>
                        <RecipeDependencyList id={id} version={version} />
                      </div>
                    </>
                  )}
                  {data.published_version !== null && (
                    <p role="alert">
                      {t(
                        version
                          ? "assetDeletion.versionShared"
                          : "assetDeletion.shared",
                      )}
                    </p>
                  )}
                  {version && data.version_count === 1 && (
                    <p role="alert">{t("assetDeletion.lastVersion")}</p>
                  )}
                  {data.can_delete && <p>{t(version ? "assetDeletion.versionReady" : "assetDeletion.ready")}</p>}
                </div>
              )}
            </QueryView>
          )}
          {!uncertain && (
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={async () => {
                const result = await query.refetch();
                if (!result.isError && result.data) {
                  setReview(result.data);
                  setNeedsReview(false);
                  command.reset();
                }
              }}
            >
              {t("common.retry")}
            </Button>
          )}
          <Feedback error={command.error} />
          {uncertain && <p role="alert">{t("assetDeletion.uncertain")}</p>}
        </div>
      }
      onConfirm={async () => {
        const revision = uncertain ? submitted : data?.revision;
        if (!revision) return;
        setSubmitted(revision);
        try {
          const result = await command.mutateAsync({
            path,
            method: "DELETE",
            revision,
          });
          navigate(
            version
              ? `/recipes/${id}/versions/${result.remaining_version}?tab=versions`
              : "/recipes",
            { replace: true },
          );
        } catch (error) {
          if (isUnconfirmedMutation(error)) setUncertain(true);
          else {
            setUncertain(false);
            setNeedsReview(true);
            void query.refetch();
          }
          throw error;
        }
      }}
    />
  );
}
