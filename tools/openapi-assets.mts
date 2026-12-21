import { openAPIAssetPath } from "../apps/worker/src/database/backend-capabilities.ts";
import { backendOpenAPI } from "../apps/worker/src/openapi.ts";

// Publish both variants with the Worker. The binding selects the database at runtime.
export function openAPIAssets() {
  return ["d1", "postgres"].map((DATABASE_PROVIDER) => {
    const env = { DATABASE_PROVIDER };
    return {
      type: "asset" as const,
      fileName: openAPIAssetPath(env).slice(1),
      source: JSON.stringify(backendOpenAPI(env)),
    };
  });
}
