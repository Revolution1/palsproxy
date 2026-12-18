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
    const pageKey = ["cursor", "group_cursor"].find(key =>
      next.has(key) && next.get(key) !== search.get(key)
    );
    setSearch(next, {
      replace,
      state: pageKey && !replace ? { pageCursor: next.get(pageKey) } : null,
    });
  };
  return { search, updateSearch };
}
