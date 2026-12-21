import { z } from "@palsproxy/contracts";
import {
  ReadBatchOverflow,
  type SupabaseIdentity,
} from "../../adapters/supabase-identity.ts";

export const readBatchSize = 8;

// Only independent reads. Keep each existing SQL authorization and result decoder.
export async function readMany(
  rpc: SupabaseIdentity,
  action:
    | "sources_list"
    | "source_snapshot"
    | "managed_source_snapshot"
    | "managed_source_assert"
    | "managed_audience",
  inputs: Record<string, unknown>[],
  requestId?: string,
) {
  const results: unknown[] = [];
  for (let i = 0; i < inputs.length; i += readBatchSize) {
    const items = inputs.slice(i, i + readBatchSize);
    if (items.length === 1) {
      results.push(await rpc.call(action, items[0], z.unknown(), requestId));
      continue;
    }
    try {
      const rows = await rpc.call(
        "read_batch",
        { action, items },
        z.array(z.unknown()).length(items.length),
        requestId,
      );
      results.push(...rows);
    } catch (error) {
      if (!(error instanceof ReadBatchOverflow)) throw error;
      const middle = Math.floor(items.length / 2);
      results.push(
        ...(await readMany(rpc, action, items.slice(0, middle), requestId)),
      );
      results.push(
        ...(await readMany(rpc, action, items.slice(middle), requestId)),
      );
    }
  }
  return results;
}
