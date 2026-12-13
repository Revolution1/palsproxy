import { CircleMinus, CirclePlus } from "lucide-react";
import { ApiError } from "../../lib/api";
import { useGroupChangePreview } from "./use-group-change-preview";
import { ScrollArea } from "../../components/ui/scroll-area";
import { formatNumber } from "../../i18n";
import { HelpTip } from "../../components/help-tip";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  type groupChangeProposalSchema,
  type z,
} from "@palsproxy/contracts";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { useCircleCommand } from "./hooks";
import { Feedback, QueryView } from "./common";

type Proposal = z.infer<typeof groupChangeProposalSchema>;
export function GroupChangeConfirm({
  id,
  revision,
  input,
  close,
  saved,
  name,
}: {
  id: string;
  revision: number;
  input: Proposal;
  close: () => void;
  saved: () => void;
  name?: string;
}) {
  const { t } = useTranslation();
  const deleting = "action" in input;
  const client = useQueryClient();
  const [invalid, setInvalid] = useState(false);
  const {
    query: preview,
    summary,
    sources,
    stale,
    restart,
    retry,
  } = useGroupChangePreview(id, revision, input);
  const needsRestart = invalid || stale;
  const command = useCircleCommand(okSchema);
  return (
    <Modal
      open
      focusTitle
      title={t(deleting ? "circle.deleteGroup" : "circle.groupImpactTitle")}
      description={t(
        deleting ? "circle.deleteGroupHint" : "circle.groupImpactHint",
      )}
      onOpenChange={(open) => {
        if (!open && !command.isPending) close();
      }}
    >
      <p className="m-0! break-words text-sm font-medium">
        {deleting ? name : input.name} ·{" "}
        {deleting
          ? t("circle.groupWillDelete")
          : t("circle.groupTargetStatus", {
              status: t("circle." + input.status),
            })}
      </p>
      <QueryView
        query={{
          ...preview,
          isError: preview.isError && !stale,
          refetch: retry,
        }}
      >
        {summary && (
          <div className="grid gap-4">
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              {t("circle.groupImpactCounts")}
              <HelpTip label={t("circle.groupImpactCounts")}>
                {t("circle.groupImpactCountsHint")}
              </HelpTip>
            </div>
            <p className="m-0! text-sm">
              {t("circle.groupMemberChange", {
                added: summary.added.length,
                removed: summary.removed.length,
              })}
            </p>
            {summary.added.length > 0 && (
              <p className="m-0! break-words text-sm">
                {t("circle.groupAdded")} ·{" "}
                {summary.added.map((m) => m.display_name).join(", ")}
              </p>
            )}
            {summary.removed.length > 0 && (
              <p className="m-0! break-words text-sm">
                {t("circle.groupRemoved")} ·{" "}
                {summary.removed.map((m) => m.display_name).join(", ")}
              </p>
            )}
            <p className="m-0! text-sm text-muted-foreground">
              {t(
                summary.sources_scope === "visible"
                  ? "circle.groupVisibleImpact"
                  : "circle.groupImpactUnavailable",
                { count: summary.total_sources },
              )}
            </p>
            <ScrollArea
              role="region"
              className={sources.length > 2 ? "h-48 sm:h-64" : undefined}
              aria-label={t("circle.groupImpactSources")}
            >
              <div className="grid gap-3 pr-3">
                {sources.map((source) => (
                  <section
                    key={source.id}
                    className="grid gap-2 rounded-lg border border-border p-3"
                  >
                    <h3 className="[overflow-wrap:anywhere] text-sm font-medium">
                      {source.name}
                    </h3>
                    <dl className="m-0! grid grid-cols-2 gap-2 text-sm">
                      {(["gained", "lost", "retained"] as const).map(
                        (kind) => (
                          <div key={kind}>
                            <dt className="flex items-center gap-1.5 text-muted-foreground">
                              {kind === "gained" && <CirclePlus className="size-3.5" aria-hidden="true" />}
                              {kind === "lost" && <CircleMinus className="size-3.5 text-destructive" aria-hidden="true" />}
                              {t("circle.groupImpact_" + kind)}
                            </dt>
                            <dd className="m-0! font-medium">
                              {formatNumber(source[`${kind}_count`])}
                            </dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </section>
                ))}
              </div>
            </ScrollArea>
            {summary.total_sources > 0 && (
              <p className="text-sm text-muted-foreground">
                {t("circle.groupImpactLoaded", {
                  count: sources.length,
                  total: summary.total_sources,
                })}
              </p>
            )}
            {preview.hasNextPage && !preview.isError && (
              <Button
                type="button"
                variant="outline"
                disabled={
                  preview.isFetching || command.isPending || needsRestart
                }
                onClick={() => void preview.fetchNextPage()}
              >
                {t("circle.groupMoreImpact")}
              </Button>
            )}
          </div>
        )}
      </QueryView>
      {stale && <Feedback error={preview.error} />}
      <Feedback error={command.error} />
      {needsRestart && (
        <Button
          type="button"
          variant="outline"
          disabled={preview.isFetching || command.isPending}
          onClick={() => {
            setInvalid(false);
            command.reset();
            restart();
          }}
        >
          {t("circle.groupRefreshImpact")}
        </Button>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          disabled={command.isPending}
          onClick={close}
        >
          {t("interaction.cancel")}
        </Button>
        <Button
          variant={deleting ? "destructive" : "default"}
          disabled={
            !summary ||
            preview.isFetching ||
            preview.isError ||
            needsRestart ||
            command.isPending
          }
          onClick={async () => {
            try {
              await command.mutateAsync({
                path: "/groups/" + id,
                method: deleting ? "DELETE" : "PATCH",
                revision,
                input: { ...input, preview_token: summary!.preview_token },
              });
              saved();
            } catch (error) {
              setInvalid(
                !deleting ||
                  (error instanceof ApiError &&
                    error.code === "revision_conflict"),
              );
              void client.invalidateQueries({ queryKey: ["circle"] });
            }
          }}
        >
          {t(deleting ? "circle.deleteGroup" : "circle.groupConfirmChange")}
        </Button>
      </div>
    </Modal>
  );
}
