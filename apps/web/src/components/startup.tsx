import { useTranslation } from "react-i18next";
import { Brand } from "./brand";
import { Skeleton } from "./ui/skeleton";

export function Startup() {
  const { t } = useTranslation();
  let detail = false;
  try {
    detail = sessionStorage.getItem("palsproxy.layout") === "detail";
  } catch {}
  return (
    <div
      className="live-workspace"
      role="status"
      aria-label={t("common.loading")}
    >
      <div className="sidebar" aria-hidden="true">
        <div className="brand">
          <Brand />
        </div>
        <div className="mt-12 space-y-7 px-2">
          {[112, 84, 100, 128, 96, 112].map((width, index) => (
            <div className="flex items-center gap-3" key={index}>
              <Skeleton className="size-5" />
              <Skeleton className="h-4" style={{ width }} />
            </div>
          ))}
        </div>
      </div>
      <div className="app-content" aria-hidden="true">
        <div className="topbar">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-24" />
        </div>
        <div className="page space-y-6">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-5 w-2/3 max-w-md" />
          <div className={detail ? "grid gap-5 xl:grid-cols-2" : "grid gap-5"}>
            {[0, 1].map((index) => (
              <div className="panel space-y-5" key={index}>
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
