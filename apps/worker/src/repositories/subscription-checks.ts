import type { ManagedGuard } from "./managed-sources.ts";
/** Facts observed during validation, rechecked atomically by the selected store. */
export type SubscriptionChecks = {
  policy?:string; expectedPolicy?:string|null; expectedMeter?:string|null;
  sources: { id: string; revision: number }[];
  managed: ManagedGuard[];
  recipes: { recipe_id: string; version: number }[];
  readSubscription?: { id: string; revision: number };
};
