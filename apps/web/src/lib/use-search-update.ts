import { useRef } from "react";
import { useSearchParams } from "react-router-dom";

/** Merge changes made before the router's next render instead of losing fields. */
export function useSearchUpdate() {
  const [search, setSearch] = useSearchParams();
  const pending = useRef({ observed: search, value: search });
  if (pending.current.observed !== search)
    pending.current = { observed: search, value: search };
  const updateSearch = (
    change: (next: URLSearchParams) => void,
    replace = false,
  ) => {
    const next = new URLSearchParams(pending.current.value);
    change(next);
    pending.current.value = next;
    setSearch(next, { replace });
  };
  return { search, updateSearch };
}
