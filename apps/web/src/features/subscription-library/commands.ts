import {
  okSchema,
  subscriptionSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";

export function useSaveSubscription(id?: string, revision?: number) {
  const create = useCircleCommand(subscriptionSchema);
  const update = useCircleCommand(okSchema);
  return {
    isPending: create.isPending || update.isPending,
    error: create.error ?? update.error,
    isUpdateSuccess: update.isSuccess,
    async save(input: SubscriptionInput) {
      if (id) {
        await update.mutateAsync({
          path: "/subscriptions/" + id,
          method: "PUT",
          revision,
          input,
        });
        return id;
      }
      const result = await create.mutateAsync({ path: "/subscriptions", input });
      return result.id;
    },
  };
}
