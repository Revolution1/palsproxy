import {
  compareOutputNodes,
  outputNodesSchema,
  type OutputNode,
} from "./subscription-output-history.ts";
import {
  subscriptionInputSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import type { SubscriptionHistoryRow } from "../repositories/subscription-history-row.ts";

const purpose = (
  row: Pick<
    SubscriptionHistoryRow,
    "id" | "subscription_id" | "owner_id" | "revision"
  >,
) =>
  JSON.stringify([
    "subscription-history",
    row.owner_id,
    row.subscription_id,
    row.id,
    row.revision,
  ]);
export async function sealSubscriptionHistory(
  env: Bindings,
  metadata: Omit<SubscriptionHistoryRow, "id" | "spec_ciphertext">,
  input: SubscriptionInput,
  output?: readonly OutputNode[],
  previous?: readonly OutputNode[] | null,
): Promise<SubscriptionHistoryRow> {
  const row = { ...metadata, id: crypto.randomUUID() };
  // Whitelist configuration fields; never serialize a subscription row or rendered credentials.
  const spec = subscriptionInputSchema.parse(input);
  return {
    ...row,
    output_ciphertext: output
      ? await seal(
          env.DATA_ENCRYPTION_KEY,
          JSON.stringify(output),
          purpose(row) + ":output",
        )
      : null,
    node_changes:
      output && previous
        ? JSON.stringify(compareOutputNodes(previous, output))
        : null,
    spec_ciphertext: await seal(
      env.DATA_ENCRYPTION_KEY,
      JSON.stringify(spec),
      purpose(row),
    ),
  };
}
export async function readSubscriptionHistory(
  env: Bindings,
  row: SubscriptionHistoryRow,
) {
  return subscriptionInputSchema.parse(
    JSON.parse(
      await unseal(env.DATA_ENCRYPTION_KEY, row.spec_ciphertext, purpose(row)),
    ),
  );
}

export async function readHistoricalOutput(
  env: Bindings,
  row: SubscriptionHistoryRow,
) {
  if (!row.output_ciphertext) return null;
  return outputNodesSchema.parse(
    JSON.parse(
      await unseal(
        env.DATA_ENCRYPTION_KEY,
        row.output_ciphertext,
        purpose(row) + ":output",
      ),
    ),
  );
}
