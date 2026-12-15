import { useEffect, useMemo, useState } from "react";
import type { SourceRenameRule } from "@palsproxy/contracts";
import {
  applyRenameRules,
  type RenameResult,
  type RenameRow,
} from "./rename-rules";

export function useRename(rows: RenameRow[], rules: SourceRenameRule[]) {
  // Never send credentials to the pattern worker.
  const job = useMemo(
    () => ({
      rows: rows.map(({ name, protocol }) => ({ name, protocol })),
      rules,
    }),
    [rows, rules],
  );
  const asyncPattern = rules.some((rule) => rule.regex && rule.find);
  const [finished, setFinished] = useState<{
    job: typeof job;
    result: RenameResult;
  }>();
  useEffect(() => {
    if (!asyncPattern) return;
    let worker: Worker;
    try {
      worker = new Worker(new URL("./rename.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      setFinished({ job, result: "unavailable" });
      return;
    }
    function stop() {
      window.clearTimeout(timeout);
      worker.terminate();
    }
    function finish(result: RenameResult) {
      stop();
      setFinished({ job, result });
    }
    const timeout = window.setTimeout(() => finish("timeout"), 2000);
    worker.onmessage = ({ data }: MessageEvent<RenameResult>) => finish(data);
    worker.onerror = () => finish("unavailable");
    worker.postMessage(job);
    return stop;
  }, [job, asyncPattern]);
  if (asyncPattern) return finished?.job === job ? finished.result : undefined;
  return applyRenameRules(job);
}
