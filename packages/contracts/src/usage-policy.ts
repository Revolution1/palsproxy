import { z } from "zod";
const count=(max:number)=>z.number().int().min(1).max(max);
export const usagePolicyInputSchema=z.object({
  sources_per_member:count(10000),subscriptions_per_member:count(10000),
  refresh_minutes:z.number().int().min(5).max(1440),concurrent_builds:count(20),
  daily_builds:count(1000000),daily_fetches:count(1000000),daily_scripts:count(1000000),daily_requests:count(100000000),
  content_bytes:z.number().int().min(1048576).max(10737418240),
}).strict();
export type UsagePolicyInput=z.infer<typeof usagePolicyInputSchema>;
const used=z.number().int().nonnegative();
export const usagePolicySchema=z.object({
  policy:usagePolicyInputSchema.extend({revision:z.number().int().positive()}).strict(),
  sampled_at:z.number().int().nonnegative(),
  usage:z.object({builds:used,fetches:used,scripts:used,requests:used,content_bytes:used,build_leases:used,sources:used,subscriptions:used,max_sources_per_member:used,max_subscriptions_per_member:used}).strict(),
}).strict();
