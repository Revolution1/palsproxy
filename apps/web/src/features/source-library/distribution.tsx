import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  distributionStatusSchema,
  sourcesResponseSchema,
  okSchema,
  type DistributionStatus,
} from "@palsproxy/contracts";
import {
  ActorContext,
  useCircleQuery,
  useCircleCommand,
} from "../circle/hooks";
import { QueryView, Feedback, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { CheckField, SelectField } from "../../components/fields";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
export function AccountBudgetTools({
  sourceId,
  data,
  disabled,
}: {
  sourceId: string;
  data: DistributionStatus;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [merging, setMerging] = useState(false);
  return (
    <Collapsible className="rounded-lg border p-4">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          {t("distribution.shared")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 pt-3">
        <p className="hint">{t("distribution.sharedHint")}</p>
        <ul className="list-disc pl-5 text-sm">
          {data.sources.map((s) => (
            <li key={s.id}>{s.name}</li>
          ))}
        </ul>
        <p className="hint">{t("sharingSettings.mergeHint")}</p>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => setMerging((v) => !v)}
        >
          {t("distribution.merge")}
        </Button>
        {!disabled && merging && (
          <MergePicker sourceId={sourceId} data={data} />
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
function MergePicker({
  sourceId,
  data,
}: {
  sourceId: string;
  data: DistributionStatus;
}) {
  const { t } = useTranslation(),
    actor = useContext(ActorContext),
    [cursor, setCursor] = useState(""),
    [target, setTarget] = useState("none"),
    sources = useCircleQuery("/sources", sourcesResponseSchema, cursor);
  const candidates =
    sources.data?.items.filter(
      (s) => s.owner_id === actor && !data.sources.some((x) => x.id === s.id),
    ) ?? [];
  return (
    <section className="grid gap-3 rounded-lg border p-3">
      <QueryView query={sources}>
        <Label>{t("distribution.target")}</Label>
        <SelectField
          aria-label={t("distribution.target")}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="none">{t("distribution.choose")}</option>
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <Pager
          cursor={cursor}
          next={sources.data?.next_cursor}
          onChange={(c) => {
            setCursor(c);
            setTarget("none");
          }}
        />
        {target !== "none" && (
          <MergeConfirm
            key={target}
            sourceId={sourceId}
            current={data}
            target={target}
          />
        )}
      </QueryView>
    </section>
  );
}
function MergeConfirm({
  sourceId,
  current,
  target,
}: {
  sourceId: string;
  current: DistributionStatus;
  target: string;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery(
      "/sources/" + target + "/distribution",
      distributionStatusSchema,
    ),
    [confirmed, setConfirmed] = useState(false),
    mutation = useCircleCommand(okSchema);
  return (
    <QueryView query={query}>
      {query.data && (
        <div className="grid gap-3">
          <p>
            {t("distribution.mergeWith", {
              names: query.data.sources.map((s) => s.name).join(", "),
            })}
          </p>
          <p className="hint">{t("distribution.mergeHint")}</p>
          <Label className="flex items-start gap-2">
            <CheckField
              aria-label={t("distribution.confirm")}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              disabled={mutation.isPending}
            />
            {t("distribution.confirm")}
          </Label>
          <Feedback error={mutation.error} pending={mutation.isPending} />
          <Button
            type="button"
            disabled={
              !confirmed || mutation.isPending || query.data.id === current.id
            }
            onClick={() =>
              mutation.mutate({
                path: "/sources/" + sourceId + "/distribution/merge",
                revision: current.revision,
                input: {
                  target_source_id: target,
                  target_revision: query.data!.revision,
                },
              })
            }
          >
            {t("distribution.confirmMerge")}
          </Button>
        </div>
      )}
    </QueryView>
  );
}
