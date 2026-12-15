import { useState } from "react";
import { Button } from "../../components/ui/button";
import { ListChecks } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PreviewDiagnostics } from "./preview-diagnostics";
import {
  configurationPreviewSchema,
  isNodeListTarget,
  type z,
} from "@palsproxy/contracts";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
type Preview = z.infer<typeof configurationPreviewSchema>;
export function PreviewResult({
  data,
  sourceIds,
}: {
  data: Preview;
  sourceIds: string[];
}) {
  const { t, i18n } = useTranslation(),
    number = new Intl.NumberFormat(i18n.language);
  const list = isNodeListTarget(data.target);
  const nodes = new Map(
      data.nodes.map((n) => [
        n.ref,
        n.region
          ? n.name +
            " · " +
            n.region +
            (n.region_source ? " " + t("routing." + n.region_source) : "")
          : n.name,
      ]),
    ),
    groups = new Map(data.groups.map((g) => [g.id, g.name]));
  const label = (policy: Preview["rules"][number]["policy"]) =>
    policy.kind === "node"
      ? nodes.get(policy.ref)
      : policy.kind === "group"
        ? groups.get(policy.id)
        : policy.name;
  const [expanded, setExpanded] = useState<number>();
  const rows = new Map(data.groups.map((group) => [group.id, group]));
  function trace(
    policy: Preview["rules"][number]["policy"],
    visited = new Set<string>(),
  ): string {
    const name = label(policy) ?? "";
    if (policy.kind !== "group" || visited.has(policy.id)) return name;
    visited.add(policy.id);
    const group = rows.get(policy.id);
    if (!group) return name;
    return (
      name +
      " → " +
      group.members
        .map(
          (member, i) =>
            (group.type === "fallback" ? i + 1 + ". " : "") +
            trace(member, visited),
        )
        .join(" / ")
    );
  }
  return (
    <div className="grid min-w-0 gap-3 border-t pt-5" role="status">
      <h3 className="flex items-center gap-2">
        <ListChecks aria-hidden className="size-4 text-info" />
        {list
          ? t("configurationPreview.lists")
          : t("recipes.previewReady", {
              nodes: number.format(data.nodes.length),
              groups: number.format(data.groups.length),
              rules: number.format(data.rules.length),
            })}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t("recipes.previewSnapshot")}
      </p>
      {!list &&
        data.rules.some(
          (r) =>
            r.type !== "MATCH" &&
            r.policy.kind === "builtin" &&
            r.policy.name === "REJECT",
        ) && (
          <p className="text-sm text-muted-foreground">
            {t("routing.rejected")}
          </p>
        )}
      <PreviewDiagnostics data={data} sourceIds={sourceIds} />
      {list && (
        <ol className="max-h-64 list-decimal space-y-1 overflow-auto ps-6 text-sm">
          {data.nodes.map((node) => (
            <li className="break-words" key={node.ref}>
              {nodes.get(node.ref)} · {node.protocol}
            </li>
          ))}
        </ol>
      )}
      {!list &&
        data.groups.map((group) => (
          <div key={group.id} className="text-sm">
            <h4 className="font-medium break-all">
              {group.name} · {group.type}
            </h4>
            <p className="break-words">
              {group.members.map(label).join(" · ")}
            </p>
          </div>
        ))}
      {!list && (
        <div className="max-h-[55dvh] min-w-0 overflow-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("recipes.rule")}</TableHead>
                <TableHead>{t("recipes.target")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rules.map((rule, index) => (
                <TableRow key={index}>
                  <TableCell className="break-all">
                    {rule.type}
                    {rule.type === "MATCH" ? "" : " · " + rule.value}
                  </TableCell>
                  <TableCell className="max-w-80 whitespace-normal break-words">
                    {rule.policy.kind === "group" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="link"
                          className="h-auto whitespace-normal px-0"
                          aria-expanded={expanded === index}
                          aria-label={
                            t("composer.trace") +
                            " · " +
                            (index + 1) +
                            " · " +
                            label(rule.policy)
                          }
                          onClick={() =>
                            setExpanded(expanded === index ? undefined : index)
                          }
                        >
                          {label(rule.policy)}
                        </Button>
                        {expanded === index && (
                          <p className="text-xs text-muted-foreground">
                            {trace(rule.policy)}
                          </p>
                        )}
                      </>
                    ) : (
                      label(rule.policy)
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {!list && Object.keys(data.settings).length > 0 && (
        <div className="min-w-0 space-y-2">
          <h4 className="text-sm font-medium">
            {t("recipes.previewSettings")}
          </h4>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
            <code>{JSON.stringify(data.settings, null, 2)}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
