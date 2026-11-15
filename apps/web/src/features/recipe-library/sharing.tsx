import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { recipeSharingSchema, okSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { ConfirmAction } from "../../components/confirm-action";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
export function RecipeSharing({
  id,
  version,
}: {
  id: string;
  version: number;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery(`/recipes/${id}/sharing`, recipeSharingSchema),
    command = useCircleCommand(okSchema);
  const [action, setAction] = useState<{
    kind: "publish" | "withdraw";
    revision: number;
  } | null>(null);
  const data = query.isError ? undefined : query.data;
  // A confirmation applies to one observed revision. Failed reads and changed
  // versions require a fresh explicit confirmation instead of reopening it.
  useEffect(() => { setAction(null); }, [query.isError, query.data?.revision, id, version]);
  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">{t("assetSharing.title")}</h3>
      <QueryView query={query}>
        {data && (
          <>
            <p className="text-sm">
              {data.published_version === null
                ? t("assetSharing.private")
                : t("assetSharing.published", {
                    version: data.published_version,
                  })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("assetSharing.pinned")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={
                  command.isPending || data.published_version === version
                }
                onClick={() =>
                  setAction({ kind: "publish", revision: data.revision })
                }
              >
                {t("assetSharing.publish", { version })}
              </Button>
              {data.published_version !== null && (
                <Button
                  variant="outline"
                  disabled={command.isPending}
                  onClick={() =>
                    setAction({ kind: "withdraw", revision: data.revision })
                  }
                >
                  {t("assetSharing.withdraw")}
                </Button>
              )}
            </div>
            <ConfirmAction
              open={action !== null}
              onOpenChange={(open) => {
                if (!open) setAction(null);
              }}
              variant="default"
              title={t(
                action?.kind === "withdraw"
                  ? "assetSharing.withdraw"
                  : "assetSharing.publish",
                { version },
              )}
              description={t(
                action?.kind === "withdraw"
                  ? "assetSharing.withdrawHint"
                  : "assetSharing.publishHint",
                { version },
              )}
              onConfirm={async () => {
                try {
                  await command.mutateAsync({
                    path: `/recipes/${id}/sharing`,
                    method: "PUT",
                    revision: action!.revision,
                    input: {
                      published_version:
                        action?.kind === "withdraw" ? null : version,
                    },
                  });
                } catch (error) {
                  setAction(null);
                  void query.refetch();
                  throw error;
                }
              }}
            />
          </>
        )}
      </QueryView>
      <Feedback error={command.error} />
    </section>
  );
}
