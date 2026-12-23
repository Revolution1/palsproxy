import { useDnsLink } from "./dns-link";
import { DnsTrace } from "./dns-sections";
import type { ClientDns, DnsProfile } from "@palsproxy/contracts";
import { RuleOutlet } from "./policy-picker";
import { RulePresets } from "./rule-presets";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Network,
  FileCode2,
} from "lucide-react";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { formatNumber } from "../../i18n";
import { builtinRuleNames, routingRulesSchema, referencedServices, customRoutingSchema } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableCell,
  TableBody,
} from "../../components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import { RuleYamlEditor } from "./rule-yaml-editor";
import { GroupEditor, useMemberLabel } from "./group-editor";
import {
  domainMatch,
  resolveGroups,
  move,
  type Plan,
  type Group,
  type Candidate,
  type Rule,
  type Policy,
} from "./local-routing";

function ruleLabel(name: string) {
  if (name === "gfwlist") return "rulePacks.gfwRow";
  if (name === "proxy-servers") return "rulePacks.servers";
  if (name === "builtin:exchanges") return "hotRules.exchanges";
  return "routing." + name.slice("builtin:".length);
}
function RuleSetInfo({name}: {name:string}) {
  const { t } = useTranslation();
  const query = useCircleQuery("/routing-rules", routingRulesSchema);
  const data = query.data;
  const entries = data ? referencedServices(name).flatMap(k=>[...data.sets[k].domains,...data.sets[k].networks]) : [];
  return <QueryView query={query}>
    {data && <div className="space-y-1 text-sm text-muted-foreground">
      <p>{t("hotRules.follow")}</p>
      <details>
        <summary className="cursor-pointer">{t("hotRules.contents",{version:formatNumber(data.revision),count:entries.length})}</summary>
        <div className="max-h-36 overflow-auto break-all font-mono text-xs whitespace-pre-wrap">{entries.join("\n")}</div>
      </details>
    </div>}
  </QueryView>;
}

type Props = {
  plan: Plan;
  nodes: Candidate[];
  dns?: ClientDns;
  onChange: (p: Plan, dns?: DnsProfile) => void;
};
export function RuleDialog({
  dns,
  target,
  plan,
  nodes,
  onChange,
  indices,
  close,
}: Props & { target?: Group; indices: number[]; close: () => void }) {
  const { t } = useTranslation();
  const original = plan.rules[indices[0]];
  const multiple = indices.length > 1;
  const [type, setType] = useState<Rule["type"]>(
    original?.type ?? (target ? "DOMAIN-SUFFIX" : "DOMAIN"),
  );
  const [text, setText] = useState(
    original && original.type !== "MATCH" ? original.value : "",
  );
  const [policy, setPolicy] = useState<Policy>(
    original?.policy ??
      (target ? { kind: "group", id: target.id } : plan.rules.at(-1)!.policy),
  );
  const [newGroup, setNewGroup] = useState<Group>();
  const [groups, setGroups] = useState(plan.groups);
  const values = text.trim().split(/[\s,，]+/);
  const [first, setFirst] = useState(!target);
  const position = first ? 0 : plan.rules.length - 1;
  const shadow =
    target &&
    type.startsWith("DOMAIN") &&
    values.some((v) => domainMatch(plan.rules, v) >= 0);
  const proposed = indices.length
    ? plan.rules.map((r, i) =>
        indices.includes(i)
          ? multiple || type === "MATCH"
            ? { ...r, policy }
            : { ...r, type, value: text.trim(), policy }
          : r,
      )
    : [
        ...plan.rules.slice(0, position),
        ...values.map((value) => ({ type, value, policy })),
        ...plan.rules.slice(position),
      ];
  const parsed = customRoutingSchema.shape.rules.unwrap().safeParse(proposed);
  const link = useDnsLink(
    dns,
    !indices.length && parsed.success
      ? parsed.data.slice(position, position + values.length)
      : [],
  );
  const title = t(
    multiple
      ? "composer.batch"
      : original
        ? "composer.editRule"
        : "composer.addRule",
  );
  return (
    <>
      <Dialog
        open={!newGroup}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(
              target
                ? "draftEditor.routeHint"
                : indices.length
                  ? "composer.affected"
                  : type === "RULE-SET" ? "hotRules.insert" : "composer.paste",
              {
                count: indices.length,
              },
            )}
          </DialogDescription>
          {!multiple && type !== "MATCH" && (
            <>
              <SelectField
                value={type}
                aria-label={t("composer.condition")}
                onChange={(e) => {
                  const next = e.target.value as Rule["type"];
                  if (next === "RULE-SET") setText("builtin:exchanges");
                  else if (type === "RULE-SET") setText("");
                  setType(next);
                }}
              >
                {[
                  "DOMAIN",
                  "DOMAIN-SUFFIX",
                  "IP-CIDR",
                  "IP-CIDR6",
                  "GEOIP",
                  "RULE-SET",
                ].map((v) => (
                  <option value={v} key={v}>
                    {v === "RULE-SET" ? t("hotRules.type") : v}
                  </option>
                ))}
              </SelectField>
              {type === "RULE-SET" ? (
                <SelectField
                  aria-label={t("composer.value")}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                >
                  {builtinRuleNames.map(name => <option value={name} key={name}>{t(ruleLabel(name))}</option>)}
                  <option value="gfwlist">GFWList</option>
                  <option value="proxy-servers">
                    {t("rulePacks.servers")}
                  </option>
                </SelectField>
              ) : (
                <Textarea
                  aria-label={t("composer.value")}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-invalid={!!text && !parsed.success}
                />
              )}
              {type === "RULE-SET" && text.startsWith("builtin:") && <RuleSetInfo name={text}/>}
              {!!text && !parsed.success && (
                <p className="text-sm text-destructive" role="alert">
                  {t("composer.badRule")}
                </p>
              )}
            </>
          )}
          <div className="grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <RuleOutlet
              groups={groups}
              nodes={nodes}
              label={t("composer.outlet")}
              value={policy}
              onChange={setPolicy}
            />
            <Button
              type="button"
              variant="outline"
              disabled={groups.length >= 100}
              onClick={() =>
                setNewGroup({
                  id: crypto.randomUUID(),
                  name: "",
                  members: [],
                  type: "select",
                })
              }
            >
              {t("composer.createGroup")}
            </Button>
          </div>
          {target && (
            <>
              <SelectField
                aria-label={t("draftEditor.position")}
                value={first ? "first" : "last"}
                onChange={(e) => setFirst(e.target.value === "first")}
              >
                <option value="last">{t("draftEditor.last")}</option>
                <option value="first">{t("draftEditor.first")}</option>
              </SelectField>
              {shadow && !first && (
                <p role="alert" className="text-sm text-warning">
                  {t("draftEditor.shadow")}
                </p>
              )}
            </>
          )}
          {link.control}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t("interaction.cancel")}
            </Button>
            <Button
              type="button"
              disabled={!parsed.success || link.invalid}
              onClick={() => {
                if (parsed.success) {
                  onChange({ groups, rules: parsed.data }, link.dns);
                  close();
                }
              }}
            >
              {t("composer.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {newGroup && (
        <GroupEditor
          group={newGroup}
          onChange={setNewGroup}
          plan={{ ...plan, groups }}
          nodes={nodes}
          onCancel={() => setNewGroup(undefined)}
          onDone={(g) => {
            setGroups([...groups, g]);
            setPolicy({ kind: "group", id: g.id });
            setNewGroup(undefined);
          }}
        />
      )}
    </>
  );
}

export function RuleList({
  exclude,
  onEditGroup,
  singBox = false,
  ...props
}: Props & {
  exclude?: string;
  singBox?: boolean;
  onEditGroup?: (group: Group) => void;
}) {
  const { plan, nodes, onChange } = props;
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number[]>([]);
  const ruleSignature = JSON.stringify(plan.rules);
  useEffect(() => {
    setSelected([]);
  }, [ruleSignature]);
  const [yaml, setYaml] = useState(false);
  const [editing, setEditing] = useState<number[]>();
  const [host, setHost] = useState("");
  const catalog = useCircleQuery("/routing-rules", routingRulesSchema, "", undefined, {
    enabled: plan.rules.some(r => r.type === "RULE-SET" && r.value.startsWith("builtin:")),
  });
  const sets = catalog.isError ? undefined : catalog.data?.sets;
  const match = domainMatch(plan.rules, host, sets);
  const uncertain =
    !!host &&
    plan.rules
      .slice(0, match < 0 ? -1 : match)
      .some((r) => r.type === "RULE-SET" && (!sets || !r.value.startsWith("builtin:")));
  const effective = uncertain
    ? undefined
    : plan.rules[match < 0 ? plan.rules.length - 1 : match];
  const choice = effective?.policy;
  const destination =
    choice?.kind === "group"
      ? plan.groups.find((g) => g.id === choice.id)
      : undefined;
  const [page, setPage] = useState(0);
  const size = 25;
  const lastPage = Math.ceil(plan.rules.length / size) - 1;
  const current = Math.min(lastPage, page);
  const offset = current * size;
  const label = useMemberLabel(plan.groups, nodes);
  const change = (rules: Rule[]) => {
    setSelected([]);
    onChange({ ...plan, rules });
  };
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto">
          {t("composer.rules")} · {plan.rules.length}
        </h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!onEditGroup}
          onClick={() => setYaml(true)}
        >
          <FileCode2 />
          {t("ruleYaml.open")}
        </Button>
        <RulePresets
          dns={props.dns}
          exclude={exclude}
          plan={plan}
          singBox={singBox}
          disabled={!onEditGroup}
          apply={(rules, index, dns) => {
            setSelected([]);
            onChange({ ...plan, rules }, dns);
            setPage(Math.floor(index / size));
          }}
        />
        {selected.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!onEditGroup}
            onClick={() => setEditing(selected)}
          >
            {t("composer.batch")} ({selected.length})
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={!onEditGroup}
          onClick={() => setEditing([])}
        >
          {t("composer.addRule")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-0 flex-1 basis-60"
          value={host}
          aria-label={t("composer.match")}
          placeholder={t("composer.match")}
          onChange={(e) => {
            const value = e.target.value;
            setHost(value);
            const found = domainMatch(plan.rules, value, sets);
            if (found >= 0) setPage(Math.floor(found / size));
          }}
        />
        {lastPage > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              {t("subscriptionNodes.previous")}
            </Button>
            {current + 1} / {lastPage + 1}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={current === lastPage}
              onClick={() => setPage(current + 1)}
            >
              {t("subscriptionNodes.next")}
            </Button>
          </div>
        )}
      </div>
      {host && (
        <p role="status" className="text-sm">
          {uncertain
            ? t("rulePacks.unknown")
            : match < 0
              ? t("composer.noMatch")
              : "#" +
                (match + 1) +
                " · " +
                plan.rules[match].type +
                " → " +
                label(plan.rules[match].policy)}
        </p>
      )}
      {host && props.dns && (
        <DnsTrace value={props.dns} plan={plan} nodes={nodes} domain={host} />
      )}
      {host && choice && (
        <div className="grid gap-1 rounded-lg bg-muted/50 p-3 text-sm">
          <strong className="[overflow-wrap:anywhere]">
            {host} → {match < 0 ? "MATCH → " : ""}
            {label(choice)}
            {destination && " · " + t("composer." + destination.type)}
          </strong>
          {destination && (
            <span className="max-h-24 overflow-auto [overflow-wrap:anywhere]">
              {[...resolveGroups(plan, nodes).get(destination.id)!.values()]
                .map((n) => n.name)
                .join(" / ")}
            </span>
          )}
          <p className="text-xs text-muted-foreground">
            {t("draftEditor.routeNote")}
          </p>
        </div>
      )}
      <div
        key={current}
        className="max-h-[60dvh] min-w-0 overflow-auto rounded-lg border [&_[data-slot=table-cell]]:py-1.5!"
      >
        <Table>
          <TableHeader className="max-md:hidden">
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>{t("composer.condition")}</TableHead>
              <TableHead>{t("composer.outlet")}</TableHead>
              <TableHead className="text-right">
                {t("composer.order")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plan.rules.slice(offset, offset + size).map((r, j) => {
              const i = j + offset;
              const last = r.type === "MATCH";
              const policy = r.policy;
              const group =
                policy.kind === "group" &&
                plan.groups.find((g) => g.id === policy.id);
              return (
                <TableRow
                  className="max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)]"
                  key={i}
                  data-state={
                    selected.includes(i) || (host && !uncertain && match === i)
                      ? "selected"
                      : undefined
                  }
                >
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={selected.includes(i)}
                        aria-label={t("composer.chooseRule", { number: i + 1 })}
                        onCheckedChange={(v) =>
                          setSelected(
                            v
                              ? [...selected, i]
                              : selected.filter((n) => n !== i),
                          )
                        }
                      />
                      {i + 1}
                    </div>
                  </TableCell>
                  <TableCell className="md:min-w-40 max-w-80 whitespace-normal break-all">
                    <span className="text-xs text-muted-foreground">
                      {r.type}
                    </span>
                    {!last && (
                      <div>
                        {r.type === "RULE-SET"
                          ? t(ruleLabel(r.value))
                          : r.value}
                      </div>
                    )}
                    {r.comment && (
                      <div className="whitespace-pre-line text-xs text-muted-foreground">
                        # {r.comment}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:py-0">
                    <div className="flex min-w-0 items-center gap-1">
                      <RuleOutlet
                        className="h-8! w-auto max-w-48 text-sm max-md:max-w-36"
                        label={t("reuse.ruleOutlet", { number: i + 1 })}
                        groups={plan.groups}
                        nodes={nodes}
                        value={policy}
                        onChange={(policy) =>
                          change(
                            plan.rules.map((r, index) =>
                              index === i ? { ...r, policy } : r,
                            ),
                          )
                        }
                      />
                      {group && onEditGroup && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={t("composer.editNamed", {
                            name: group.name,
                          })}
                          onClick={() => onEditGroup(group)}
                          title={t("composer.editNamed", { name: group.name })}
                        >
                          <Network />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-md:col-span-2">
                    <div className="flex justify-end">
                      {!last && (
                        <>
                          <Button
                            size="icon"
                            type="button"
                            variant="ghost"
                            aria-label={t("composer.up")}
                            disabled={!onEditGroup || !i}
                            onClick={() => change(move(plan.rules, i, i - 1))}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            size="icon"
                            type="button"
                            variant="ghost"
                            aria-label={t("composer.down")}
                            disabled={
                              !onEditGroup || i >= plan.rules.length - 2
                            }
                            onClick={() => change(move(plan.rules, i, i + 1))}
                          >
                            <ArrowDown />
                          </Button>
                        </>
                      )}
                      <Button
                        size="icon"
                        type="button"
                        disabled={!onEditGroup}
                        variant="ghost"
                        aria-label={t("composer.editRule")}
                        onClick={() => setEditing([i])}
                      >
                        <Pencil />
                      </Button>
                      {!last && (
                        <Button
                          size="icon"
                          type="button"
                          variant="ghost"
                          disabled={!onEditGroup}
                          aria-label={t("composer.delete")}
                          onClick={() =>
                            change(plan.rules.filter((_, n) => n !== i))
                          }
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {yaml && (
        <RuleYamlEditor
          plan={plan}
          nodes={nodes}
          onClose={() => setYaml(false)}
          onApply={(rules) => {
            setPage(Math.floor(Math.max(0, domainMatch(rules, host)) / size));
            change(rules);
          }}
        />
      )}
      {editing && (
        <RuleDialog
          {...props}
          indices={editing}
          onChange={(next, dns) => {
            if (!editing.length) setPage(0);
            onChange(next, dns);
          }}
          close={() => {
            setEditing(undefined);
            setSelected([]);
          }}
        />
      )}
    </div>
  );
}
