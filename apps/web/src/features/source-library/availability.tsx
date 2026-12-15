import type { Source } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { Badge } from "../../components/ui/badge";
import { isSyncing } from "./sync-status";

export function sourceState(s: Source) {
  const archived = s.status === "archived";
  const paused = s.distribution_paused;
  const syncing = isSyncing(s);
  const failed =
    !syncing && (!!s.remote?.last_error || s.remote?.sync?.state === "failed");
  const usable =
    !archived && !paused && s.managed_ready !== false && s.nodes.length > 0;
  const attention = !archived && !paused && (failed || (!usable && !syncing));
  function label() {
    if (archived) return "sources.archived";
    if (paused) return "sourceLifecycle.distributionPaused";
    if (s.managed_ready === false) return "sourceLibrary.managedNotReady";
    if (failed) return usable ? "libraryUX.snapshot" : "libraryUX.failed";
    if (syncing)
      return usable
        ? "libraryUX.updating"
        : "sourceSync." + s.remote?.sync?.state;
    if (!usable) return "sourceLibrary.noNodes";
    return s.refresh_paused ? "libraryUX.frozen" : "libraryUX.available";
  }
  return { usable, attention, failed, key: label() };
}

export function Availability({ source }: { source: Source }) {
  const { t } = useTranslation();
  const { key, usable, attention } = sourceState(source);
  return (
    <Badge variant={attention ? "warning" : usable ? "success" : "outline"}>
      {t(key)}
    </Badge>
  );
}
