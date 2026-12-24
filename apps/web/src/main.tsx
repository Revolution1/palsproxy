import { startupHints } from "./lib/startup";
import { preloadPage } from "./features/circle/pages";
import { languageReady } from "./i18n";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "./components/ui/tooltip";
import { Startup } from "./components/startup";
import { PageBoundary } from "./components/page-boundary";
import {
  ToastStack,
  ToastStackProvider,
} from "./components/arc/toast-stack/toast-stack";
import "./style.css";
const demo = import.meta.env.DEV && import.meta.env.MODE !== "live";
const page = /^\/install(?:\/site)?\/?$/.test(location.pathname)
  ? import("./features/instance/install")
  : demo ? import("./demo-app") : import("./pages/instance");
const Application = lazy(() => page);
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
void languageReady.then(() =>
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={client}>
      <ToastStackProvider>
        <TooltipProvider>
          <PageBoundary>
            <Suspense fallback={<Startup />}>
              <Application />
            </Suspense>
          </PageBoundary>
        </TooltipProvider>
        <ToastStack />
      </ToastStackProvider>
    </QueryClientProvider>,
  ),
);

if (!demo) void startupHints?.then(hints => {
  if (!hints?.signedIn) return;
  void import("./features/circle/workspace").catch(() => {});
  preloadPage(location.hash.slice(1).split("?")[0]);
});
