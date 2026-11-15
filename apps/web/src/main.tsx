import "./i18n";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "./components/ui/tooltip";
import { Skeleton } from "./components/ui/common";
import { PageBoundary } from "./components/page-boundary";
import "./style.css";
const Application =
  import.meta.env.DEV && import.meta.env.MODE !== "live"
    ? lazy(() => import("./demo-app"))
    : lazy(() => import("./pages/instance"));
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      <PageBoundary>
        <Suspense fallback={<Skeleton />}>
          <Application />
        </Suspense>
      </PageBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
