import {
  Activity,
  Cable,
  ChartColumn,
  History,
  LayoutDashboard,
  Logs,
  Network,
  Settings2,
} from "lucide-react";

export const machineTabIcons = {
  overview: LayoutDashboard,
  monitoring: Activity,
  nodes: Network,
  usage: ChartColumn,
  logs: Logs,
  events: History,
  settings: Settings2,
  connection: Cable,
};

export const machineTabs = [
  "overview",
  "monitoring",
  "nodes",
  "usage",
  "logs",
  "events",
  "settings",
] as const;
export type MachineTab = (typeof machineTabs)[number];
export function machineTab(value: string | null): MachineTab {
  if (value === "connection" || value === "domains") return "nodes";
  return machineTabs.includes(value as MachineTab)
    ? (value as MachineTab)
    : "overview";
}

function listParams(search: URLSearchParams) {
  const list = new URLSearchParams();
  for (const key of ["q", "connection", "cursor"]) {
    const value = search.get(key);
    if (value) list.set(key, value);
  }
  return list;
}

export function machinePath(
  id: string,
  search: URLSearchParams,
  tab?: MachineTab,
) {
  const params = listParams(search);
  if (tab) params.set("tab", tab);
  if (tab === "monitoring") {
    for (const key of ["metric", "hours"]) {
      const value = search.get(key);
      if (value) params.set(key, value);
    }
  }
  return (
    "/machines" +
    (id ? "/" + encodeURIComponent(id) : "") +
    (params.size ? "?" + params : "")
  );
}
