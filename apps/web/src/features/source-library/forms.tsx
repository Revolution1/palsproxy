import { NodeConnectionFields } from "./node-fields";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  groupsResponseSchema,
  membersResponseSchema,
  type SourceEdit,
  type ManualNode,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { SelectField, CheckField } from "../../components/fields";
export const blankNode = (): ManualNode => ({
  name: "",
  protocol: "ss",
  server: "",
  port: 443,
  cipher: "aes-128-gcm",
  password: "",
  udp: true,
});
export const blankEdit = (): Required<SourceEdit> => ({
  name: "",
  status: "active",
  sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
  record: {
    monthly_cost: null,
    currency: "CNY",
    monthly_traffic_gb: null,
    notes: "",
  },
});
export function SharingFields({
  sharing,
  onChange,
  disabled,
}: {
  sharing: SourceEdit["sharing"];
  onChange: (value: SourceEdit["sharing"]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3">
      <Label>{t("sources.visibility")}</Label>
      <SelectField
        aria-label={t("sources.visibility")}
        value={sharing.visibility}
        disabled={disabled}
        onChange={(e) =>
          onChange({
            ...sharing,
            visibility: e.target.value as SourceEdit["sharing"]["visibility"],
            groups: [],
          })
        }
      >
        {["private", "circle", "groups"].map((v) => (
          <option value={v} key={v}>
            {t("sources." + v)}
          </option>
        ))}
      </SelectField>
      {sharing.visibility === "groups" && (
        <GroupApprovals
          sharing={sharing}
          change={onChange}
          disabled={disabled}
        />
      )}
      {sharing.visibility !== "private" && (
        <Exclusions sharing={sharing} change={onChange} disabled={disabled} />
      )}
    </div>
  );
}
function GroupApprovals({
  sharing,
  change,
  disabled,
}: {
  sharing: SourceEdit["sharing"];
  change: (s: SourceEdit["sharing"]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    query = useCircleQuery("/groups", groupsResponseSchema, cursor),
    members = useCircleQuery("/members", membersResponseSchema);
  return (
    <div className="rounded-lg border p-3">
      <p className="hint">{t("sources.approvalHint")}</p>
      {sharing.groups.map((g) => (
        <div key={g.id} className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-sm break-all">
            {query.data?.items.find((current) => current.id === g.id)?.name ??
              g.id}{" "}
            · {t("sources.savedApprovalCount", { count: g.member_ids.length })}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={() =>
              change({
                ...sharing,
                groups: sharing.groups.filter((current) => current.id !== g.id),
              })
            }
          >
            {t("sources.removeGroup")}
          </Button>
        </div>
      ))}
      <QueryView query={query}>
        <div className="grid gap-3">
          {query.data?.items
            .filter((g) => g.status === "active")
            .map((g) => {
              const selected = sharing.groups.find((a) => a.id === g.id),
                approve = () =>
                  change({
                    ...sharing,
                    groups: [
                      ...sharing.groups.filter((a) => a.id !== g.id),
                      {
                        id: g.id,
                        revision: g.revision,
                        member_ids: g.member_ids,
                      },
                    ],
                  });
              return (
                <div key={g.id}>
                  <label className="flex gap-2 items-center">
                    <CheckField
                      disabled={
                        disabled ||
                        !g.member_ids.length ||
                        (!selected && sharing.groups.length >= 20)
                      }
                      checked={!!selected}
                      onChange={(e) =>
                        e.target.checked
                          ? approve()
                          : change({
                              ...sharing,
                              groups: sharing.groups.filter(
                                (a) => a.id !== g.id,
                              ),
                            })
                      }
                    />
                    {g.name} ({g.member_ids.length})
                  </label>
                  <p className="hint break-words">
                    {g.member_ids
                      .map(
                        (id) =>
                          members.data?.items.find((m) => m.id === id)
                            ?.display_name ?? id,
                      )
                      .join(" · ")}
                  </p>
                  {selected && (
                    <p className="hint" role="status">
                      {t("sources.currentApprovalCount", {
                        count: g.member_ids.filter((id) =>
                          selected.member_ids.includes(id),
                        ).length,
                      })}
                      {" · "}
                      {t("sources.pendingApprovalCount", {
                        count: g.member_ids.filter(
                          (id) => !selected.member_ids.includes(id),
                        ).length,
                      })}
                    </p>
                  )}
                  {selected && selected.revision !== g.revision && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={disabled || !g.member_ids.length}
                      onClick={approve}
                    >
                      {t("sources.approveCurrent")}
                    </Button>
                  )}
                </div>
              );
            })}
        </div>
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </div>
  );
}
function Exclusions({
  sharing,
  change,
  disabled,
}: {
  sharing: SourceEdit["sharing"];
  change: (s: SourceEdit["sharing"]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    query = useCircleQuery("/members", membersResponseSchema, cursor);
  return (
    <Collapsible className="rounded-lg border p-3">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          {t("sources.exclusions", {
            count: sharing.excluded_member_ids.length,
          })}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <p className="hint">{t("sources.exclusionHint")}</p>
        <QueryView query={query}>
          {query.data?.items.map((m) => (
            <label key={m.id} className="flex gap-2 items-center py-1">
              <CheckField
                disabled={disabled}
                checked={sharing.excluded_member_ids.includes(m.id)}
                onChange={(e) =>
                  change({
                    ...sharing,
                    excluded_member_ids: e.target.checked
                      ? [...sharing.excluded_member_ids, m.id]
                      : sharing.excluded_member_ids.filter((id) => id !== m.id),
                  })
                }
              />
              {m.display_name}
            </label>
          ))}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
      </CollapsibleContent>
    </Collapsible>
  );
}
export function NodeFields({
  nodes,
  onChange,
  disabled,
  errors,
}: {
  nodes: ManualNode[];
  onChange: (nodes: ManualNode[]) => void;
  disabled: boolean;
  errors?: (Record<string, unknown> | undefined)[];
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      <p className="hint">{t("sources.protocolHint")}</p>
      {nodes.map((node, i) => (
        <fieldset
          className="rounded-lg border p-4 grid gap-3"
          key={i}
          disabled={disabled}
        >
          <legend>{t("sources.nodeIndex", { number: i + 1 })}</legend>
          <NodeConnectionFields
            value={node}
            disabled={disabled}
            errors={errors?.[i]}
            onChange={(value) =>
              onChange(
                nodes.map((n, j) =>
                  j === i
                    ? ({
                        ...value,
                        password: value.password ?? "",
                      } as ManualNode)
                    : n,
                ),
              )
            }
          />
          {nodes.length > 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onChange(nodes.filter((_, j) => i !== j))}
            >
              {t("sources.removeNode")}
            </Button>
          )}
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={disabled || nodes.length >= 100}
        onClick={() => onChange([...nodes, blankNode()])}
      >
        {t("sources.addNode")}
      </Button>
    </div>
  );
}
