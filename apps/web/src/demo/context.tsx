import { sourceConfigurationChanged } from "../features/resource-records/model";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import { Button } from "../components/ui/button";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { initialData, type DemoData } from "./store";
import { syncHostedSources } from "./infrastructure";
type Context = {
  data: DemoData;
  update: (action: string, change: (draft: DemoData) => void) => void;
  role: "owner" | "member";
  setRole: (role: "owner" | "member") => void;
  notify: (message: string) => void;
};
const DemoContext = createContext<Context | null>(null);
export function DemoProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [role, setRole] = useState<"owner" | "member">("owner");
  const setNotice = (message: string) => {
    toast(message);
  };
  const result = useQuery({
    queryKey: ["demo"],
    initialData: () => structuredClone(initialData),
    queryFn: async () => structuredClone((await import("./store")).initialData),
    staleTime: Infinity,
  });
  if (result.isPending)
    return (
      <div className="skeleton-page" aria-label="正在加载演示数据">
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    );
  if (result.isError)
    return (
      <div role="alert">
        演示数据加载失败。<Button onClick={() => result.refetch()}>重试</Button>
      </div>
    );
  function update(action: string, change: (draft: DemoData) => void) {
    client.setQueryData<DemoData>(["demo"], (old) => {
      const next = structuredClone(old!);
      change(next);
      syncHostedSources(next);
      // A changed source makes prior demo checks stale, without replacing a release.
      const changed = next.sources
        .filter((source) => {
          const previous = old!.sources.find((item) => item.id === source.id);
          return previous && sourceConfigurationChanged(previous, source);
        })
        .map((source) => source.id);
      for (const profile of next.profiles) {
        if (profile.sources.some((id) => changed.includes(id)))
          delete profile.testedRevision;
      }
      next.events.unshift({
        id: crypto.randomUUID(),
        action,
        time: new Date().toLocaleTimeString("zh-CN"),
      });
      return next;
    });
    setNotice(`${action} · 仅本次演示生效`);
  }
  return (
    <DemoContext.Provider
      value={{ data: result.data, update, role, setRole, notify: setNotice }}
    >
      {children}
      <Toaster theme="light" closeButton position="bottom-right" />
    </DemoContext.Provider>
  );
}
export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("DemoProvider required");
  return context;
}
