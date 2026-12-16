import { safeNodeSchema, z } from "@palsproxy/contracts";

export const nodeViewKeys = [
  "node_q",
  "node_source",
  "node_protocol",
  "node_region",
  "node_inclusion",
  "node_page",
] as const;
export type NodeViewKey = (typeof nodeViewKeys)[number];

export function readNodeView(params: URLSearchParams) {
  const source = params.get("node_source"),
    protocol = params.get("node_protocol"),
    region = params.get("node_region"),
    inclusion = params.get("node_inclusion");
  const page = params.get("node_page") ?? "1";
  return {
    search: (params.get("node_q") ?? "").slice(0, 80),
    sourceId: z.uuid().safeParse(source).success ? source! : "all",
    protocol: safeNodeSchema.shape.protocol.safeParse(protocol).data ?? "all",
    region:
      region === "unknown" || (region && /^[A-Z]{2}$/.test(region))
        ? region
        : "all",
    inclusion:
      inclusion === "included" || inclusion === "excluded" ? inclusion : "all",
    page: /^[1-9][0-9]{0,2}$/.test(page) ? Math.min(Number(page), 500) - 1 : 0,
  };
}

type Location = { pathname: string; search: string };
/** Inventory and disclosure controls on the same subscription preserve every mounted form. */
export function preservesSubscriptionDraft(current: Location, next: Location) {
  if (
    current.pathname !== next.pathname ||
    !/^\/subscriptions\/[^/]+$/.test(current.pathname)
  )
    return false;
  const creating = current.pathname === "/subscriptions/new";
  if (
    !creating &&
    !z.uuid().safeParse(current.pathname.split("/").at(-1)).success
  )
    return false;
  const before = new URLSearchParams(current.search),
    after = new URLSearchParams(next.search);
  // Closing a preset suggestion leaves the same editor and source selection mounted.
  if (before.has("fit") && !after.has("fit")) {
    before.delete("fit");
    if (before.toString() === after.toString()) return true;
  }
  if (creating) return false;
  for (const key of [
    ...nodeViewKeys,
    "advancedOpen",
    "historyOpen",
    "historyView",
    "historyCursor",
    "generationCursor",
    "generation",
    "failureCursor",
    "sourceUpdateCursor",
  ]) {
    before.delete(key);
    after.delete(key);
  }
  before.sort();
  after.sort();
  return before.toString() === after.toString();
}
