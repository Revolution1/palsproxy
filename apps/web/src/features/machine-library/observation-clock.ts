import { useEffect, useState } from "react";
/** Expire observations while the panel stays open, including after tab resume. */
export function useObservationClock(refetch: () => unknown) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now()),
      timer = setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refetch();
    }, 30000);
    return () => clearInterval(timer);
  }, [refetch]);
  return Math.max(now, Date.now());
}
