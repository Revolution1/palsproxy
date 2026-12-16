import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Network,
  FileCode2,
} from "lucide-react";
import { customRoutingSchema } from "@palsproxy/contracts";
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
  move,
  type Plan,
  type Group,
  type Candidate,
  type Rule,
  type Policy,
} from "./local-routing";

type Props = { plan: Plan; nodes: Candidate[]; onChange: (p: Plan) => void };
function RuleDialog({
  plan,
  nodes,
  onChange,
  indices,
  close,
}: Props & { indices: number[]; close: () => void }) {
  const { t } = useTranslation();
  const original = plan.rules[indices[0]];
  const multiple = indices.length > 1;
  const [type, setType] = useState<Rule["type"]>(original?.type ?? "DOMAIN");
  const [text, setText] = useState(
    original && original.type !== "MATCH" ? original.value : "",
  );
  const [policy, setPolicy] = useState<Policy>(
    original?.policy ?? plan.rules.at(-1)!.policy,
  );
  const [newGroup, setNewGroup] = useState<Group>();
  const [groups, setGroups] = useState(plan.groups);
  const policies: Policy[] = [
    ...groups.map((g) => ({ kind: "group" as const, id: g.id })),
    { kind: "builtin", name: "DIRECT" },
    { kind: "builtin", name: "REJECT" },
    ...nodes
      .filter((n) => n.compatible)
      .map((n) => ({ kind: "node" as const, ref: n.ref })),
  ];
  const label = useMemberLabel(groups, nodes);
  const values = text.trim().split(/[\s,，]+/);
  const proposed = indices.length
    ? plan.rules.map((r, i) =>
        indices.includes(i)
          ? multiple || type === "MATCH"
            ? { ...r, policy }
            : { ...r, type, value: text.trim(), policy }
          : r,
      )
    : [...values.map((value) => ({ type, value, policy })), ...plan.rules];
  const parsed = customRoutingSchema.shape.rules.unwrap().safeParse(proposed);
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
            {t(indices.length ? "composer.affected" : "composer.paste", {
              count: indices.length,
            })}
          </DialogDescription>
          {!multiple && type !== "MATCH" && (
            <>
              <SelectField
                value={type}
                aria-label={t("composer.condition")}
                onChange={(e) => setType(e.target.value as Rule["type"])}
              >
                {[
                  "DOMAIN",
                  "DOMAIN-SUFFIX",
                  "IP-CIDR",
                  "IP-CIDR6",
                  "GEOIP",
                ].map((v) => (
                  <option value={v} key={v}>
                    {v}
                  </option>
                ))}
              </SelectField>
              <Textarea
                aria-label={t("composer.value")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-invalid={!!text && !parsed.success}
              />
              {!!text && !parsed.success && (
                <p className="text-sm text-destructive" role="alert">
                  {t("composer.badRule")}
                </p>
              )}
            </>
          )}
          <div className="grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <SelectField
              aria-label={t("composer.outlet")}
              value={JSON.stringify(policy)}
              onChange={(e) => setPolicy(JSON.parse(e.target.value))}
            >
              {policies.map((p) => (
                <option key={JSON.stringify(p)} value={JSON.stringify(p)}>
                  {label(p)}
                  {p.kind === "node"
                    ? " · " + nodes.find((n) => n.ref === p.ref)?.source
                    : ""}
                </option>
              ))}
            </SelectField>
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
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t("interaction.cancel")}
            </Button>
            <Button
              type="button"
              disabled={!parsed.success}
              onClick={() => {
                if (parsed.success) {
                  onChange({ groups, rules: parsed.data });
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
  onEditGroup,
  ...props
}: Props & { onEditGroup?: (group: Group) => void }) {
  const { plan, nodes, onChange } = props;
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number[]>([]);
  const [yaml, setYaml] = useState(false);
  const [editing, setEditing] = useState<number[]>();
  const [host, setHost] = useState("");
  const match = domainMatch(plan.rules, host);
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
            const found = domainMatch(plan.rules, value);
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
          {match < 0
            ? t("composer.noMatch")
            : "#" +
              (match + 1) +
              " · " +
              plan.rules[match].type +
              " → " +
              label(plan.rules[match].policy)}
        </p>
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
                    selected.includes(i) || (host && match === i)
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
                    {!last && <div>{r.value}</div>}
                    {r.comment && (
                      <div className="whitespace-pre-line text-xs text-muted-foreground">
                        # {r.comment}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:py-0">
                    <div className="flex min-w-0 items-center gap-1">
                      <SelectField
                        className="h-8! w-auto max-w-48 text-sm max-md:max-w-36"
                        aria-label={t("reuse.ruleOutlet", { number: i + 1 })}
                        value={
                          policy.kind === "group"
                            ? "#" + policy.id
                            : policy.kind === "builtin"
                              ? policy.name
                              : "node"
                        }
                        onChange={(e) => {
                          const value = e.target.value;
                          const policy: Policy = value.startsWith("#")
                            ? { kind: "group", id: value.slice(1) }
                            : {
                                kind: "builtin",
                                name: value as "DIRECT" | "REJECT",
                              };
                          change(
                            plan.rules.map((r, index) =>
                              index === i ? { ...r, policy } : r,
                            ),
                          );
                        }}
                      >
                        {policy.kind === "node" && (
                          <option value="node" disabled>
                            {label(policy)}
                          </option>
                        )}
                        {plan.groups.map((g) => (
                          <option key={g.id} value={"#" + g.id}>
                            {g.name}
                          </option>
                        ))}
                        <option value="DIRECT">DIRECT</option>
                        <option value="REJECT">REJECT</option>
                      </SelectField>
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
          onChange={(next) => {
            if (!editing.length) setPage(0);
            onChange(next);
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
