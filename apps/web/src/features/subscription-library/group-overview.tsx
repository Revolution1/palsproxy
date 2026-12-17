import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Network, Plus } from "lucide-react";
import { Button } from "../../components/ui/button";
import { formatNumber } from "../../i18n";
import {
  memberNodes,
  references,
  type usage,
  type Plan,
  type Group,
  type Candidate,
} from "./local-routing";
import { useMemberLabel } from "./group-editor";

type Result = ReturnType<typeof usage>;
export function GroupRail({
  plan,
  selected,
  result,
  onTake,
  onSelect,
  onCreate,
}: {
  plan: Plan;
  selected?: string;
  result?: Result;
  onTake: () => void;
  onSelect: (g: Group) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="m-0! text-base!">{t("composer.groups")}</h3>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={plan.groups.length >= 100}
            onClick={onTake}
          >
            {t("copyFlow.take")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={plan.groups.length >= 100}
            onClick={onCreate}
          >
            <Plus />
            {t("composer.createGroup")}
          </Button>
        </div>
      </div>
      <div className="grid max-h-[34dvh] min-w-0 gap-1.5 overflow-y-auto lg:max-h-[66dvh]">
        {plan.groups.map((g) => {
          const refs = references(plan, g.id);
          const direct = plan.rules.filter(
            (r) => r.policy.kind === "group" && r.policy.id === g.id,
          );
          const shown =
            direct.length > 2 && direct.at(-1)?.type === "MATCH"
              ? [direct[0], direct.at(-1)!]
              : direct.slice(0, 2);
          const traffic = shown.map((r) =>
            r.type === "MATCH" ? t("draftEditor.final") : r.value,
          );
          return (
            <Button
              type="button"
              key={g.id}
              variant="ghost"
              aria-pressed={selected === g.id}
              onClick={() => onSelect(g)}
              className="h-auto min-w-0 justify-between gap-1 rounded-lg border border-transparent px-3 py-3 text-left whitespace-normal aria-pressed:border-foreground! aria-pressed:bg-muted!"
            >
              <span className="grid min-w-0 gap-1 text-xs font-normal text-muted-foreground">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Network className="shrink-0" />
                  <span className="truncate">
                    {g.name || t("composer.newGroup")}
                  </span>
                </span>
                <span>
                  {t("composer." + g.type)}
                  {result &&
                    " · " +
                      t("draftEditor.nodes", {
                        total: formatNumber(result.groups.get(g.id)!.size),
                      })}
                </span>
                <span
                  className={"truncate " + (!refs.rules ? "text-warning" : "")}
                >
                  {refs.rules
                    ? traffic.join(" · ") + (direct.length > 2 ? " …" : "") ||
                      t("draftEditor.through", {
                        names: refs.parents.map((x) => x.name).join(", "),
                      })
                    : t("draftEditor.unused")}
                </span>
              </span>
              <ChevronRight className="shrink-0 text-muted-foreground" />
            </Button>
          );
        })}
      </div>
    </section>
  );
}

export function GroupReasons({
  group,
  plan,
  result,
  nodes,
}: {
  group: Group;
  plan: Plan;
  result: Result;
  nodes: Candidate[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = useMemberLabel(plan.groups, nodes);
  const hits = result.groups.get(group.id)!;
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="min-w-0 rounded-lg border text-sm"
    >
      <summary className="cursor-pointer px-3 py-2.5 font-medium">
        {t("draftEditor.why", { total: formatNumber(hits.size) })}
      </summary>
      <ul className="max-h-[36dvh] divide-y overflow-auto px-3">
        {open &&
          [...hits.values()].map((n) => {
            const reasons = group.members
              .filter((m) =>
                m.kind === "group"
                  ? result.groups.get(m.id)?.has(n.ref)
                  : memberNodes(m, [n]).length,
              )
              .map((m) =>
                m.kind === "node" ? t("draftEditor.fixed") : label(m),
              );
            const other = [...(result.used.get(n.ref) ?? [])].filter(
              (x) => x !== group.name,
            );
            return (
              <li
                key={n.ref}
                className="grid gap-1 py-2 [overflow-wrap:anywhere]"
              >
                <span>
                  {n.name} ·{" "}
                  <span className="text-muted-foreground">{n.source}</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("draftEditor.reason", { names: reasons.join(" / ") })}
                  {other.length
                    ? " · " +
                      t("draftEditor.also", { names: other.join(" / ") })
                    : ""}
                </span>
              </li>
            );
          })}
      </ul>
    </details>
  );
}
