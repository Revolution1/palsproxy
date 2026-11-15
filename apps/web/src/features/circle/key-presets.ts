import type { KeyScope } from "@palsproxy/contracts";

// Presets grant actions only. Resource IDs and creation grants remain explicit.
export const keyPresets = {
  sources: ["sources:read", "sources:write"],
  subscriptions: [
    "sources:read",
    "subscriptions:read",
    "subscriptions:write",
    "subscriptions:links",
  ],
  recipes: ["recipes:read", "recipes:write"],
  recipePreview: ["recipes:read", "recipes:write", "sources:read"],
  recipeApply: ["recipes:read", "recipes:write", "sources:read", "subscriptions:read", "subscriptions:write"],
  machines: ["machines:read"],
  machineManage: ["machines:read", "machines:write"],
} satisfies Record<string, KeyScope[]>;
export type KeyPreset = keyof typeof keyPresets;
