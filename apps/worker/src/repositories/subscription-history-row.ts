export type SubscriptionHistoryRow = {
  id: string;
  subscription_id: string;
  owner_id: string;
  actor_id: string | null;
  action: "created" | "updated" | "restored" | "baseline";
  revision: number;
  created_at: string;
  node_count: number | null;
  spec_ciphertext: string;
  output_ciphertext?: string | null;
  node_changes?: string | null;
  restored_from: string | null;
};
