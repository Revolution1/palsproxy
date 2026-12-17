import type { OutputInputs, Source } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { CheckField } from "../../components/fields";
import { Label } from "../../components/ui/label";
import type { Member, Plan } from "./local-routing";

function wholeSource(m: Member) {
  return m.kind === "nodes" &&
    !m.tag &&
    !m.region &&
    !m.upstream_group && !m.protocol && !m.name_contains &&
    !m.source_alias
    ? m.source_id
    : undefined;
}

// Drop draft-only references when the user deselects a newly added source.
export function removeAddedSources(plan: Plan, removed: string[], base?: Plan) {
  let changed = false;
  const groups = plan.groups.map((group) => {
    const original = base?.groups.find((g) => g.id === group.id);
    const members = group.members.filter((m) => {
      const id = wholeSource(m);
      return (
        !id ||
        !removed.includes(id) ||
        original?.members.some((v) => wholeSource(v) === id)
      );
    });
    if (members.length === group.members.length) return group;
    changed = true;
    return { ...group, members };
  });
  return changed ? { ...plan, groups } : plan;
}

export function AddedSourceGroups({
  plan,
  inputs,
  sources,
  addedIds,
  onChange,
  disabled,
}: {
  plan: Plan;
  inputs: OutputInputs;
  sources: (Source | undefined)[];
  addedIds: Set<string>;
  onChange: (plan: Plan) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      {inputs.map(({ source_id, source_alias }, index) => {
        const source = sources[index];
        if (!source || !addedIds.has(source_id)) return null;
        return (
          <fieldset
            key={source_id}
            disabled={disabled}
            className="min-w-0 space-y-2 rounded-lg border p-3"
          >
            <legend className="break-all px-1 text-sm font-medium">
              {t("composer.addToGroups", { name: source.name })}
            </legend>
            <p className="text-xs text-muted-foreground">
              {t("composer.followSelection")}
            </p>
            <div className="flex flex-wrap gap-3">
              {plan.groups.map((group) => {
                const direct = group.members.find(
                  (m) => wholeSource(m) === source_id,
                );
                const inherited = group.members.some(
                  (m) =>
                    m.kind === "nodes" &&
                    !m.region &&
                    !m.tag &&
                    !m.upstream_group && !m.protocol && !m.name_contains &&
                    (!m.source_id || m.source_id === source_id) &&
                    (!m.source_alias || m.source_alias === source_alias) &&
                    m !== direct,
                );
                return (
                  <Label key={group.id} className="min-w-0 break-all">
                    <CheckField
                      checked={!!direct || inherited}
                      disabled={
                        disabled ||
                        inherited ||
                        (!direct && group.members.length >= 1000)
                      }
                      onChange={() =>
                        onChange({
                          ...plan,
                          groups: plan.groups.map((g) =>
                            g !== group
                              ? g
                              : {
                                  ...g,
                                  members: direct
                                    ? g.members.filter((m) => m !== direct)
                                    : [
                                        ...g.members,
                                        { kind: "nodes", source_id },
                                      ],
                                },
                          ),
                        })
                      }
                    />
                    {group.name}
                    {inherited && (
                      <span className="text-xs text-muted-foreground">
                        {t("composer.includedByRule")}
                      </span>
                    )}
                  </Label>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}
