import type { circleFixture } from "./circle.ts";
import { SourceService } from "../../src/services/sources.ts";
import { sourceCreateSchema } from "@palsproxy/contracts";
import { digest } from "../../src/services/setup.ts";

/** Populate real domain resources without consuming HTTP budgets reserved for the tested UI. */
export async function manyGroupShares(
  f: Awaited<ReturnType<typeof circleFixture>>,
  count = 52,
) {
  // This fixture tests pagination beyond the production default source allowance.
  await f.db.prepare("UPDATE usage_policy SET sources_per_member=?").bind(Math.max(100,count)).run();
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel friends" })
  ).json();
  const roster = await f.request(
    `/groups/${group.id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.owner, f.ids.bob] },
    { "If-Match": '"1"' },
  );
  if (roster.status !== 200) throw new Error("Unable to prepare group roster");
  const actor = {
    id: f.ids.owner,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new SourceService(f.env, actor);
  const sources = [];
  for (let index = 0; index < count; index++) {
    sources.push(
      await service.create(
        sourceCreateSchema.parse({
          name: "Shared source " + String(index + 1).padStart(2, "0"),
          kind: "manual",
          nodes: [
            {
              name: "Node",
              protocol: "ss",
              server: "edge.example.invalid",
              port: 443,
              cipher: "aes-128-gcm",
              password: "synthetic-pagination-" + index,
            },
          ],
          sharing: {
            visibility: "groups",
            groups: [
              {
                id: group.id,
                revision: 2,
                member_ids: [f.ids.owner, f.ids.bob],
              },
            ],
            excluded_member_ids: [],
          },
        }),
        crypto.randomUUID(),
      ),
    );
  }
  return {
    group: { ...group, revision: 2 },
    sources: sources.sort((a, b) => a.id.localeCompare(b.id)),
    proposal: { name: group.name as string, status: "archived" as const },
  };
}
