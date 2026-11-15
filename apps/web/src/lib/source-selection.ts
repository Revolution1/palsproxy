import { z, subscriptionSourceLimit } from "@palsproxy/contracts";
const selectionSchema = z.array(z.uuid()).max(subscriptionSourceLimit);
/** URL input is untrusted; authorization remains server-side on read/save. */
export function readSourceSelection(
  search: URLSearchParams,
  mode: "create" | "add",
) {
  const one = mode === "create" ? "source" : "addSource";
  const many = mode === "create" ? "sources" : "addSources";
  const supplied = [...search.getAll(one), ...search.getAll(many)];
  const values = supplied.flatMap((value) => value.split(","));
  const parsed = selectionSchema.safeParse(values);
  return parsed.success
    ? { ids: [...new Set(parsed.data)], error: false }
    : { ids: [] as string[], error: true };
}
