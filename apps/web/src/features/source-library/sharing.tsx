import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sourceSharingProposalSchema,
  sourceSharingPreviewSchema,
  distributionStatusSchema,
  okSchema,
  type Source,
  type DistributionStatus,
  type SourceSharingProposal,
  type SourceSharingPreview,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { api, ApiError } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { SharingFields } from "./forms";
import { PolicyFields } from "./policy-fields";
import { AccountBudgetTools } from "./distribution";
import { formatNumber } from "../../i18n";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";

export function SourceSharingSettings({
  source,
  readReady,
}: {
  source: Source;
  readReady: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section className="source-sharing-settings grid gap-5 max-w-3xl">
      <div>
        <h2>{t("sourceDetail.sharing")}</h2>
        <p className="hint">{t("sharingSettings.hint")}</p>
        {source.kind==="managed"&&<p className="text-sm text-muted-foreground">{t("chachaPorts.sharingHint")}</p>}
      </div>
      {source.kind === "managed" ? (
        <SharingForm source={source} policy={null} readReady={readReady} />
      ) : (
        <WithPolicy source={source} readReady={readReady} />
      )}
    </section>
  );
}
function WithPolicy({
  source,
  readReady,
}: {
  source: Source;
  readReady: boolean;
}) {
  const query = useCircleQuery(
    `/sources/${source.id}/distribution`,
    distributionStatusSchema,
  );
  return (
    <QueryView query={query}>
      {query.data && (
        <SharingForm
          source={source}
          policy={query.data}
          readReady={readReady && !query.isFetching && !query.isError}
        />
      )}
    </QueryView>
  );
}
function SharingForm({
  source,
  policy,
  readReady,
}: {
  source: Source;
  policy: DistributionStatus | null;
  readReady: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const values: SourceSharingProposal = {
    sharing: source.sharing,
    distribution: policy
      ? {
          revision: policy.revision,
          policy: {
            enabled: policy.enabled,
            max_unique_ips: policy.max_unique_ips,
            window_seconds: policy.window_seconds,
          },
        }
      : null,
  };
  const state = useVersionedForm({
    readReady,
    values,
    revision: source.revision,
    dependencyVersion: policy ? `${policy.id}:${policy.revision}` : "managed",
    schema: sourceSharingProposalSchema,
  });
  const value = state.form.watch(),
    save = useCircleCommand(okSchema);
  const [review, setReview] = useState<{
    data: SourceSharingPreview;
    signature: string;
  } | null>(null);
  const [settling, setSettling] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(policy?.enabled ?? false);
  const preview = useMutation({
    mutationFn: (input: SourceSharingProposal) =>
      api(
        `/api/v1/sources/${source.id}/sharing/preview`,
        sourceSharingPreviewSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      ),
  });
  const visible =
    review && review.signature === JSON.stringify(value) && !state.stale
      ? review.data
      : null;
  // The write receipt releases the draft guard. Wait for the existing reads
  // before enabling another edit, so both policy and source revisions are current.
  const waitForCurrentReads = () => client.refetchQueries(
    { queryKey: ["circle"], fetchStatus: "fetching" }, { cancelRefetch: false },
  );
  const pending = preview.isPending || save.isPending || settling;
  const changesPolicy = JSON.stringify(value.distribution?.policy) !== JSON.stringify(values.distribution?.policy);
  return (
    <>
      <form
        className="grid gap-5"
        noValidate
        onSubmit={state.form.handleSubmit(
          async (input) => {
            if (state.stale || !readReady) return;
            save.reset();
            setReview(null);
            if (!changesPolicy) {
              setSettling(true);
              try {
                await save.mutateAsync({
                  path: `/sources/${source.id}/sharing`,
                  method: "PUT",
                  revision: state.revision,
                  input: { ...input, distribution: null },
                });
                state.accept(input);
                await waitForCurrentReads();
              } catch (error) {
                state.report(error);
              } finally {
                setSettling(false);
              }
              return;
            }
            try {
              const data = await preview.mutateAsync(input);
              if (data.revision !== state.revision)
                throw new ApiError("revision_conflict", "");
              setReview({ data, signature: JSON.stringify(input) });
            } catch (error) {
              state.report(error);
              if (
                error instanceof ApiError &&
                error.code === "revision_conflict"
              )
                void client.invalidateQueries({ queryKey: ["circle"] });
            }
          },
          (errors) => {
            if (errors.distribution) setAdvancedOpen(true);
          },
        )}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={() => {
            if (!readReady) return;
            state.keepDraft();
            if (policy && value.distribution)
              state.form.setValue("distribution.revision", policy.revision, {
                shouldDirty: true,
              });
            setReview(null);
          }}
          disabled={pending || !readReady}
        />
        <fieldset
          disabled={pending}
          className="grid gap-4 rounded-lg border p-4 min-w-0"
        >
          <legend className="px-1 text-sm font-medium">
            {t("sharingSettings.audience")}
          </legend>
          <SharingFields
            sharing={value.sharing}
            onChange={(sharing) =>
              state.form.setValue("sharing", sharing, {
                shouldDirty: true,
                shouldValidate: state.form.formState.isSubmitted,
              })
            }
            disabled={pending}
          />
          <FieldError invalid={state.form.formState.errors.sharing} />
        </fieldset>
        {value.distribution && policy && (
          <Collapsible
            open={advancedOpen}
            onOpenChange={setAdvancedOpen}
            className="grid gap-3 rounded-lg border p-4"
          >
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t("sharingSettings.advanced")}
              </Button>
            </CollapsibleTrigger>
            <p className="hint">
              {t("distribution.count", {
                value: formatNumber(policy.active_ip_count),
              })}
            </p>
            <CollapsibleContent className="grid gap-4">
              <fieldset
                className="grid gap-4 rounded-lg border p-4 min-w-0"
                disabled={pending}
              >
                <legend className="px-1 text-sm font-medium">
                  {t("distribution.title")}
                </legend>
                <p className="text-sm">
                  {t("distribution.count", {
                    value: formatNumber(policy.active_ip_count),
                  })}
                </p>
                <p className="hint">{t("distribution.boundary")}</p>
                {!policy.index_ready && (
                  <p role="status">{t("distribution.indexPending")}</p>
                )}
                <p className="hint">
                  {policy.effective_policy.enabled
                    ? t("distribution.effective", {
                        max: formatNumber(
                          policy.effective_policy.max_unique_ips,
                        ),
                        hours: formatNumber(
                          policy.effective_policy.window_seconds / 3600,
                        ),
                      })
                    : t("distribution.effectiveOff")}
                </p>
                <PolicyFields
                  value={value.distribution.policy}
                  onChange={(p) =>
                    state.form.setValue(
                      "distribution",
                      { revision: value.distribution!.revision, policy: p },
                      {
                        shouldDirty: true,
                        shouldValidate: state.form.formState.isSubmitted,
                      },
                    )
                  }
                  disabled={pending}
                  invalid={state.form.formState.errors.distribution?.policy}
                />
              </fieldset>
              <AccountBudgetTools
                sourceId={source.id}
                data={policy}
                disabled={pending || state.dirty || state.stale}
              />
            </CollapsibleContent>
          </Collapsible>
        )}
        <Feedback
          error={preview.error ?? save.error}
          pending={pending}
          success={save.isSuccess}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={pending || !readReady || state.stale || !state.dirty}
          >
            {t(changesPolicy ? "sharingSettings.preview" : "sharingSettings.save")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending || !state.dirty}
            onClick={() =>
              state.discard(() => {
                state.form.reset(values);
                setReview(null);
                preview.reset();
                save.reset();
              })
            }
          >
            {t("interaction.cancelChanges")}
          </Button>
        </div>
      </form>
      {visible && (
        <SharingReview
          data={visible}
          pending={pending || !readReady}
          error={save.error}
          cancel={() => setReview(null)}
          save={async () => {
            setSettling(true);
            try {
              await save.mutateAsync({
                path: `/sources/${source.id}/sharing`,
                method: "PUT",
                revision: visible.revision,
                input: {
                  ...visible.proposal,
                  preview_token: visible.preview_token,
                },
              });
              state.accept({
                ...visible.proposal,
                distribution: visible.proposal.distribution
                  ? {
                      ...visible.proposal.distribution,
                      revision: visible.proposal.distribution.revision + 1,
                    }
                  : null,
              });
              setReview(null);
              await waitForCurrentReads();
            } catch (error) {
              state.report(error);
            } finally {
              setSettling(false);
            }
          }}
        />
      )}
    </>
  );
}
export function SharingReview({
  data,
  pending,
  save,
  cancel,
  error,
}: {
  data: SourceSharingPreview;
  pending: boolean;
  save: () => Promise<void>;
  cancel: () => void;
  error?: unknown;
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("sharingSettings.review")}
      className="source-sharing-review grid gap-4 rounded-lg border p-4"
    >
      <h3>{t("sharingSettings.review")}</h3>
      <p>
        {t("sharingSettings.counts", {
          before: formatNumber(data.before_count),
          after: formatNumber(data.after_count),
        })}
      </p>
      <p className="hint">{t("sharingSettings.countHint")}</p>
      {(["added", "removed"] as const).map((key) => (
        <div key={key}>
          <p className="text-sm font-medium">
            {t(`sharingSettings.${key}`, {
              count: data[(key + "_count") as "added_count" | "removed_count"],
            })}
          </p>
          {data[key].length > 0 && (
            <p className="hint break-words">
              {data[key].map((m) => m.display_name).join(" · ")}
            </p>
          )}
          {data[(key + "_count") as "added_count" | "removed_count"] >
            data[key].length && (
            <p className="hint">{t("sharingSettings.first50")}</p>
          )}
        </div>
      ))}
      {!data.distribution_available && (
        <p role="status" className="hint">
          {t("sharingSettings.unavailable")}
        </p>
      )}
      {data.policy_status && (
        <div className="grid gap-2 text-sm">
          <p>
            {t("sharingSettings.affected", {
              names: data.policy_status.sources.map((s) => s.name).join(" · "),
            })}
          </p>
          <p>
            {data.policy_status.effective_policy.enabled
              ? t("distribution.effective", {
                  max: formatNumber(
                    data.policy_status.effective_policy.max_unique_ips,
                  ),
                  hours: formatNumber(
                    data.policy_status.effective_policy.window_seconds / 3600,
                  ),
                })
              : t("distribution.effectiveOff")}
          </p>
        </div>
      )}
      <p className="hint">{t("sharingSettings.revokeHint")}</p>
      <Feedback error={error} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={
            pending ||
            (error instanceof ApiError &&
              ["revision_conflict", "source_sharing_changed"].includes(
                error.code,
              ))
          }
          onClick={() => void save()}
        >
          {t("sharingSettings.save")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={cancel}
        >
          {t("interaction.keepEditing")}
        </Button>
      </div>
    </section>
  );
}
