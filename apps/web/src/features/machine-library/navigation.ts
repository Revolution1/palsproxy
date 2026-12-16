import { Cable, ChartColumn, History, LayoutDashboard, Logs, Network, Settings2 } from "lucide-react";

export const machineTabIcons = {
  overview: LayoutDashboard,
  nodes: Network,
  usage: ChartColumn,
  logs: Logs,
  events: History,
  settings: Settings2,
  connection: Cable,
};

export const machineTabs = [
  "overview",
  "nodes",
  "usage",
  "logs",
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
