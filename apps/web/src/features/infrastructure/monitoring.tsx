import { lazy, Suspense } from "react";
import { Skeleton } from "../../components/ui/skeleton";
import type { HostedNode } from "../../demo/infrastructure";
const Chart = lazy(() => import("./traffic-chart"));
export function Monitoring({ nodes }: { nodes: HostedNode[] }) {
  return (
    <Suspense fallback={<Skeleton className="h-[460px] w-full mb-6" />}>
      <Chart nodes={nodes} />
    </Suspense>
  );
}
