import type { routeDestinationSchema } from "./node-metadata.ts";
import type { z } from "zod";
type RouteDestination = z.infer<typeof routeDestinationSchema>;
export function routeDestinationText(target: RouteDestination) {
  if ("hostname" in target) return target.hostname;
  if ("suffix" in target) return "." + target.suffix;
  return target.cidr;
}
export function parseDestinationText(text: string): RouteDestination {
  const value = text.trim();
  if (value.startsWith(".")) return { suffix: value.slice(1) };
  return value.includes("/") ? { cidr: value } : { hostname: value };
}
