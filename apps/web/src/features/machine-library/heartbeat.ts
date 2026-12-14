import { useEffect, useState } from "react";
import type { Machine } from "@palsproxy/contracts";
import { machineSetupState } from "./setup-model";

export const heartbeatInterval = 15_000;

// Confirm an expired snapshot with a read started after expiry. A slow request
// already in flight may have sampled the server before the next heartbeat.
export function useHeartbeatCheck(
  query: {
    fetchStatus: "fetching" | "paused" | "idle";
    isError: boolean;
    refetch: (options: {
      cancelRefetch: boolean;
    }) => Promise<{ isSuccess: boolean }>;
  },
  machines: Machine[],
  now: number,
) {
  const { fetchStatus, isError, refetch } = query;
  const [confirmedAt, setConfirmedAt] = useState(0);
  const checking = (machine: Machine) =>
    machineSetupState(machine, now) === "stale" &&
    (confirmedAt === 0 || machineSetupState(machine, confirmedAt) !== "stale");
  const needed = machines.some(checking);
  useEffect(() => {
    if (
      !needed ||
      isError ||
      fetchStatus !== "idle" ||
      document.visibilityState !== "visible"
    )
      return;
    const started = Date.now();
    void refetch({ cancelRefetch: false }).then((result) => {
      if (result.isSuccess) setConfirmedAt(started);
    });
  }, [needed, isError, fetchStatus, refetch, now]);

  return (machine: Machine) => {
    if (machine.enrollment_state !== "paired") return undefined;
    if (isError || fetchStatus === "paused") return "heartbeat.failed";
    if (checking(machine)) return "heartbeat.checking";
    return undefined;
  };
}
