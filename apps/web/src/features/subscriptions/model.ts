import {
  demoNodes,
  visibleSource,
  type DemoData,
  type Profile,
} from "../../demo/store.ts";
export type SubscriptionDraft = Pick<
  Profile,
  "name" | "target" | "sources" | "recipe" | "selectionMode" | "nodeIds"
>;
export function prepareDemoSubscription(
  draft: SubscriptionDraft,
  data: DemoData,
) {
  if (!draft.name.trim()) throw new Error("请填写订阅名称。");
  const sources = data.sources.filter(
    (s) => draft.sources.includes(s.id) && visibleSource(s, data),
  );
  if (
    !sources.length ||
    sources.length !== draft.sources.length ||
    sources.some((s) => s.status !== "ready")
  )
    throw new Error("请选择可用来源；部分来源可能尚未同步或已不再分享给你。");
  const candidates = demoNodes(sources, draft.recipe);
  if (
    draft.selectionMode === "fixed" &&
    draft.nodeIds?.some((id) => !candidates.some((n) => n.id === id))
  )
    throw new Error("指定节点已失配，请重新选择节点。");
  const nodes =
    draft.selectionMode === "fixed"
      ? candidates.filter((n) => draft.nodeIds?.includes(n.id))
      : candidates;
  if (!nodes.length) throw new Error("至少需要一个输出节点，请调整节点选择。");
  return nodes;
}
export function demoEndpoint(id: string) {
  return `https://demo.invalid/sub/${id}/${crypto.randomUUID()}`;
}
