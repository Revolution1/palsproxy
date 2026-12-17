export function recipeListHref(
  search: URLSearchParams,
  scope?: "builtin" | "shared",
) {
  const next = new URLSearchParams();
  if (scope || search.get("catalog"))
    next.set("catalog", scope ?? search.get("catalog")!);
  for (const key of ["kind", "cursor", "part"]) {
    const value = search.get(key);
    if (value) next.set(key, value);
  }
  return "/recipes" + (next.size ? "?" + next : "");
}
export function recipeVersionHref(
  id: string,
  version: string | number,
  search = new URLSearchParams(),
) {
  const next = new URLSearchParams(recipeListHref(search).split("?")[1]);
  const versionCursor = search.get("versionCursor");
  if (versionCursor) next.set("versionCursor", versionCursor);
  const tab = search.get("tab");
  if (tab) next.set("tab", tab);
  return (
    `/recipes/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}` +
    (next.size ? "?" + next : "")
  );
}
