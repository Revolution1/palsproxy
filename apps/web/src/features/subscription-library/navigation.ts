export const subscriptionTabs = [
  "overview",
  "inputs",
  "advanced",
  "history",
  "settings",
] as const;

export type SubscriptionTab = (typeof subscriptionTabs)[number];

export function subscriptionTab(value: string | null): SubscriptionTab {
  // Code and real-data trials now share the advanced processing workflow.
  if (value === "nodes") return "inputs";
  if (value === "endpoints") return "overview";
  if (value === "code" || value === "test") return "advanced";
  return subscriptionTabs.includes(value as SubscriptionTab)
    ? (value as SubscriptionTab)
    : "overview";
}
