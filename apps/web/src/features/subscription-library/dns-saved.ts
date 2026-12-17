import { useContext, useState } from "react";
import { ActorContext } from "../circle/hooks";
import { dnsProfileSchema, z } from "@palsproxy/contracts";
// Explicitly saved, device-local DNS presets only. Never persist subscription drafts or links.
const savedSchema = z
  .array(
    z.strictObject({
      id: z.uuid(),
      name: z.string().min(1).max(60),
      profile: dnsProfileSchema,
    }),
  )
  .max(30);
type Saved = z.infer<typeof savedSchema>;
export function useSavedDns() {
  const actor = useContext(ActorContext);
  const key = "palsproxy.dns." + actor;
  const read = () =>
    savedSchema.parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
  const [failed, error] = useState(false);
  const [items, set] = useState<Saved>(() => {
    try {
      return read();
    } catch {
      return [];
    }
  });
  function update(action: (s: Saved) => Saved) {
    try {
      if (!actor) throw Error();
      const next = savedSchema.parse(action(read()));
      localStorage.setItem(key, JSON.stringify(next));
      set(next);
      error(false);
      return true;
    } catch {
      error(true);
      return false;
    }
  }
  return { items, update, failed };
}
