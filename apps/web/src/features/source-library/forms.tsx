import { NodeConnectionFields } from "./node-fields";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  groupsResponseSchema,
  membersResponseSchema,
  type SourceEdit,
  type ManualNode,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { GroupPickerEmpty, QueryView, Pager } from "../circle/common";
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
export const blankEdit = (): Required<Omit<SourceEdit, "purposes">> => ({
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
  icon,
  sharing,
  onChange,
  disabled,
}: {
  icon?: ReactNode;
  sharing: SourceEdit["sharing"];
  onChange: (value: SourceEdit["sharing"]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{icon}{t("sources.visibility")}</Label>
      <SelectField
        id={id}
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
        <GroupSelection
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
function GroupSelection({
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
    query = useCircleQuery("/groups", groupsResponseSchema, cursor);
  const activeGroups = query.data?.items.filter(group => group.status === "active");
  const remove = (id: string) =>
    change({ ...sharing, groups: sharing.groups.filter((group) => group.id !== id) });
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <p className="text-sm text-muted-foreground">{t("sources.dynamicGroupsHint")}</p>
      {sharing.groups.filter((group) => !activeGroups?.some((item) => item.id === group.id)).map((group) => (
        <div key={group.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="break-all text-sm">{group.id}</span>
          <Button type="button" variant="ghost" disabled={disabled} onClick={() => remove(group.id)}>
            {t("sources.removeGroup")}
          </Button>
        </div>
      ))}
      <QueryView query={query}>
        {activeGroups?.length === 0 && <GroupPickerEmpty />}
        {activeGroups?.map((group) => {
          const selected = sharing.groups.some((item) => item.id === group.id);
          return (
            <Label key={group.id} className="flex min-h-11 gap-2">
              <CheckField
                disabled={disabled || (!selected && sharing.groups.length >= 20)}
                checked={selected}
                onChange={(event) => {
                  if (!event.target.checked) return remove(group.id);
                  change({
                    ...sharing,
                    groups: [...sharing.groups, { id: group.id }],
                  });
                }}
              />
              <span>{group.name} ({group.member_ids.length})</span>
            </Label>
          );
        })}
        <Pager cursor={cursor} next={query.data?.next_cursor} onChange={setCursor} />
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
