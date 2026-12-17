import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Candidate, type Plan } from "./local-routing";
import {
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { SelectField } from "../../components/fields";
import { CopySource } from "./copy-source";
import { PlanParts } from "./plan-parts";
import { CopyReview } from "./copy-review";
import { groupTypes } from "./plan-reuse";

export function CopyGroups({
  smart,
  plan,
  nodes,
  initial,
  exclude,
  onUse,
  target,
}: {
  smart?: boolean;
  plan: Plan;
  nodes: Candidate[];
  initial?: string;
  exclude?: string;
  onUse: (next: Plan) => void;
  target?: Candidate["target"];
}) {
  const { t } = useTranslation();
  const [tab, select] = useState(
    initial?.includes(":")
      ? "mine"
      : initial && initial !== "other"
        ? "common"
        : "other",
  );
  const [strategy, setStrategy] = useState(
    groupTypes.find((type) => type === initial) ?? "url-test",
  );
  const [region, setRegion] = useState("");
  const regions = [
    ...new Set(
      nodes.flatMap((n) => (n.compatible && n.region ? [n.region] : [])),
    ),
  ].sort();
  const group: Plan["groups"][number] = {
    id: "new",
    name: [region, t("composer." + strategy)].filter(Boolean).join(" · "),
    type: strategy,
    members: [region ? { kind: "nodes", region } : { kind: "nodes" }],
  };
  return (
    <DialogContent className="max-h-[90dvh] min-w-0 overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
      <div className="grid gap-1">
        <DialogTitle>{t("copyFlow.add")}</DialogTitle>
        <DialogDescription>
          {t(smart ? "reuse.fromSimple" : "copyFlow.explain")}
        </DialogDescription>
      </div>
      <Tabs value={tab} onValueChange={select}>
        <TabsList className="h-auto flex-wrap">
          {["other", "mine", "common"].map((k) => (
            <TabsTrigger key={k} value={k}>
              {t("copyFlow." + k)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "common" ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <SelectField
              value={strategy}
              aria-label={t("copyFlow.strategy")}
              onChange={(e) =>
                setStrategy(groupTypes.find((k) => k === e.target.value)!)
              }
            >
              {groupTypes.map((k) => (
                <option key={k} value={k}>
                  {t("composer." + k)}
                </option>
              ))}
            </SelectField>
            <SelectField
              value={region || "-"}
              aria-label={t("copyFlow.region")}
              onChange={(e) =>
                setRegion(e.target.value === "-" ? "" : e.target.value)
              }
            >
              <option value="-">{t("copyFlow.every")}</option>
              {regions.map((r) => (
                <option value={r} key={r}>
                  {r}
                </option>
              ))}
            </SelectField>
          </div>
          <CopyReview
            current={plan}
            nodes={nodes}
            target={target}
            from={{ groups: [group], rules: [] }}
            onUse={onUse}
          />
        </>
      ) : (
        <CopySource
          key={tab}
          subscriptions={tab === "other"}
          exclude={exclude}
          initial={
            tab === "mine" && initial?.includes(":") ? initial : undefined
          }
        >
          {(from) => (
            <PlanParts
              current={plan}
              onlyGroups
              from={from}
              nodes={nodes}
              target={target}
              onUse={onUse}
            />
          )}
        </CopySource>
      )}
    </DialogContent>
  );
}
