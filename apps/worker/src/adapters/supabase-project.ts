// Supabase hosted project URL, shared by the release CLI and RPC adapter.
export function isSupabaseProject(origin: unknown): origin is string {
  return (
    typeof origin === "string" &&
    /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin)
  );
}
