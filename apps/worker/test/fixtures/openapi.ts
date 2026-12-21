import { apiRelease } from "@palsproxy/contracts";
import { Response as RuntimeResponse } from "miniflare";

async function documentFor(url: string, provider: "d1" | "postgres") {
  if (new URL(url).pathname !== `/api/_openapi/${apiRelease}/${provider}.json`)
    throw new Error("Unexpected OpenAPI asset");
  const { openAPIAssets } = await import("../../../../tools/openapi-assets.mts");
  const asset = openAPIAssets().find(({ fileName }) => "/" + fileName === new URL(url).pathname);
  if (!asset) throw new Error("Missing OpenAPI asset");
  return asset.source;
}

const headers = { "content-type": "application/json" };

export function apiAssets(provider: "d1" | "postgres") {
  return {
    async fetch(request: Request) {
      return new Response(await documentFor(request.url, provider), { headers });
    },
  };
}

export async function d1RuntimeAssets(request: { url: string }) {
  return new RuntimeResponse(await documentFor(request.url, "d1"), { headers });
}
