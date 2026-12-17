import { useDeferredValue, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  sourcesResponseSchema,
  subscriptionSourceLimit,
  type Source,
  type SubscriptionInput,
  type OutputInputs,
} from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Button } from "../../components/ui/button";
import { MemberPicker } from "./member-picker";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { QueryView, Pager } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { sourceState } from "../source-library/availability";
import {
  candidates,
  resolveGroups,
  memberNodes,
  type Candidate,
  type Group,
  type Plan,
  type Member,
} from "./local-routing";
import { useMemberLabel } from "./group-editor";
import { formatNumber } from "../../i18n";

export function SourceBrowser({
  onPick,
  excluded = [],
}: {
  onPick: (s: Source) => void;
  excluded?: string[];
}) {
  const { t } = useTranslation();
  const [cursor, setCursor] = useState("");
  const [filter, setFilter] = useState("");
  const q = useDeferredValue(filter.trim());
  const query = useCircleQuery(
    "/sources?" +
      new URLSearchParams({
        view: "all",
        status: "active",
        ...(q ? { q } : {}),
      }),
    sourcesResponseSchema,
    cursor,
  );
  const rows = query.data?.items.filter((s) => !excluded.includes(s.id));
  return (
    <div className="grid min-w-0 gap-2">
      <Input
        aria-label={t("draftEditor.search")}
        placeholder={t("draftEditor.search")}
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setCursor("");
        }}
      />
      <QueryView query={query}>
        <div className="grid max-h-[38dvh] min-w-0 divide-y overflow-y-auto">
          {rows?.map((s) => {
            const state = sourceState(s);
            return (
              <Button
                key={s.id}
                type="button"
                variant="ghost"
                className="h-auto min-w-0 justify-between gap-3 py-3 text-left whitespace-normal"
                disabled={!state.usable}
                onClick={() => onPick(s)}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {s.name}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {state.usable
                    ? t("draftEditor.nodes", {
                        total: formatNumber(s.nodes.length),
                      })
                    : t(state.key)}
                </span>
              </Button>
            );
          })}
          {!rows?.length && (
            <p className="py-3 text-sm text-muted-foreground">
              {t("listFilters.noSources")}
            </p>
          )}
        </div>
        {(cursor || query.data?.next_cursor) && (
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        )}
      </QueryView>
    </div>
  );
}

export function GroupSource({
  input,
  plan,
  group,
  nodes,
  close,
  onChange,
}: {
  input: SubscriptionInput;
  plan: Plan;
  group: Group;
  nodes: Candidate[];
  close: () => void;
  onChange: (p: Plan, inputs: OutputInputs) => void;
}) {
  const { t } = useTranslation();
  const [source, pick] = useState<Source>();
  const [selection, setSelection] = useState<Member[]>();
  const [choosing, setChoosing] = useState(false);
  const existing = input.inputs.find((x) => x.source_id === source?.id);
  const option: OutputInputs[number] | undefined =
    source &&
    (existing ?? {
      source_id: source.id,
      required: false,
      selector: { mode: "all" },
    });
  const available =
    option && source
      ? (existing
          ? nodes.filter((n) => n.source_id === source.id)
          : candidates({ ...input, inputs: [option] }, [source])
        ).filter((n) => n.compatible)
      : [];
  const entries: Member[] = selection ?? [
    { kind: "nodes", source_id: source?.id },
  ];
  const fixed = selection?.every((m) => m.kind === "node");
  const matches = new Set(
    entries.flatMap((m) => memberNodes(m, available).map((n) => n.ref)),
  );
  const additions = available.filter((n) => matches.has(n.ref));
  const nextInputs: OutputInputs =
    existing || !option
      ? input.inputs
      : [
          ...input.inputs,
          fixed
            ? {
                ...option,
                selector: {
                  mode: "fixed",
                  node_ids: additions.map((n) => n.ref.split(":")[1]),
                },
              }
            : option,
        ];
  const nextNodes = existing
    ? nodes
    : [...nodes, ...(fixed ? additions : available)];
  const labels = useMemberLabel(plan.groups, available);
  const next = {
    ...plan,
    groups: plan.groups.map((g) =>
      g.id === group.id ? { ...g, members: [...g.members, ...entries] } : g,
    ),
  };
  const before = resolveGroups(plan, nodes),
    after = resolveGroups(next, nextNodes);
  const affected = plan.groups.filter(
    (g) => before.get(g.id)!.size !== after.get(g.id)!.size,
  );
  const duplicate =
    !selection &&
    group.members.some(
      (m) =>
        m.kind === "nodes" &&
        !m.region &&
        !m.tag &&
        !m.upstream_group &&
        !m.protocol &&
        !m.name_contains &&
        (!m.source_alias || m.source_alias === existing?.source_alias) &&
        (!m.source_id || m.source_id === source?.id),
    );
  const addMember = !duplicate && group.members.length + entries.length <= 1000;
  const full = nextInputs.length > subscriptionSourceLimit;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] min-w-0 gap-4 overflow-y-auto sm:max-w-lg">
        <DialogTitle>
          {t("draftEditor.add")} · {group.name}
        </DialogTitle>
        <DialogDescription>{t("draftEditor.followHint")}</DialogDescription>
        {!source ? (
          <SourceBrowser onPick={pick} />
        ) : (
          <>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
              <strong className="[overflow-wrap:anywhere]">
                {source.name}
              </strong>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  pick(undefined);
                  setSelection(undefined);
                }}
              >
                {t("draftEditor.repick")}
              </Button>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {selection
                  ? selection.slice(0, 3).map(labels).join(" · ") +
                    (selection.length > 3 ? " …" : "")
                  : t(
                      existing
                        ? "draftEditor.followSelected"
                        : "draftEditor.follow",
                    )}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!available.length}
                onClick={() => setChoosing(true)}
              >
                {t("picker.choose")}
              </Button>
            </div>
            {choosing && (
              <MemberPicker
                group={group}
                nodes={available}
                plan={plan}
                scope={source.id}
                onDismiss={() => setChoosing(false)}
                onApply={(members) => {
                  setSelection(members.slice(group.members.length));
                  setChoosing(false);
                }}
              />
            )}
            <div
              className="grid gap-1 rounded-md bg-muted/60 p-3 text-sm"
              role="status"
            >
              <p>
                {t(
                  existing
                    ? "draftEditor.existing"
                    : fixed
                      ? "draftEditor.pinNew"
                      : "draftEditor.addNew",
                )}
              </p>
              {affected.map((g) => (
                <p key={g.id}>
                  {g.name} · {formatNumber(before.get(g.id)!.size)} →{" "}
                  {t("draftEditor.nodes", {
                    total: formatNumber(after.get(g.id)!.size),
                  })}
                </p>
              ))}
              <p className="text-xs text-muted-foreground">
                {additions
                  .slice(0, 5)
                  .map((n) => n.name)
                  .join(", ")}
                {additions.length > 5 ? " …" : ""}
              </p>
              {(!addMember || !additions.length || full) && (
                <p>
                  {t(
                    full
                      ? "draftEditor.full"
                      : !additions.length
                        ? "draftEditor.noNodes"
                        : !existing && duplicate
                          ? "draftEditor.alreadyFollows"
                          : "draftEditor.included",
                  )}
                </p>
              )}
            </div>
            <Button
              type="button"
              disabled={
                full ||
                !additions.length ||
                (!addMember && (!!existing || !duplicate))
              }
              onClick={() => {
                onChange(addMember ? next : plan, nextInputs);
                close();
              }}
            >
              {t("ruleYaml.apply")}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
