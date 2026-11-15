export const machineTabs = [
  "overview",
  "nodes",
  "usage",
  "events",
  "settings",
] as const;
export type MachineTab = (typeof machineTabs)[number];
export function machineTab(value: string | null): MachineTab {
  if (value === "connection" || value === "domains") return "nodes";
  if (value === "monitoring") return "overview";
  return machineTabs.includes(value as MachineTab)
    ? (value as MachineTab)
    : "overview";
}
