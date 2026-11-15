import { z, recipeSharingSchema } from "@palsproxy/contracts";
import { PgRecipes } from "./recipes.ts";
import type { RecipeSharingRepository } from "../recipe-sharing.ts";
const shared = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["template", "script"]),
  owner_id: z.string(),
  display_name: z.string(),
  share_revision: z.number().int().safe(),
  version: z.number().int().safe(),
  created_at: z.string(),
});
export class PgRecipeSharing extends PgRecipes {
  sharingPolicy: RecipeSharingRepository["sharingPolicy"] = (p, id) =>
    this.call("recipe_share_policy", p, { id }, recipeSharingSchema);
  setPolicy: RecipeSharingRepository["setPolicy"] = async (
    p,
    id,
    revision,
    version,
  ) => {
    await this.call(
      "recipe_share_set",
      p,
      {
        id,
        revision,
        version,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  shared: RecipeSharingRepository["shared"] = (p, id) =>
    this.call(
      "recipe_share_read",
      p,
      { id },
      shared.extend({ content_ciphertext: z.string() }),
    );
  shares: RecipeSharingRepository["shares"] = (p, cursor, kind) =>
    this.call("recipe_shares", p, { cursor, kind }, z.array(shared));
}
