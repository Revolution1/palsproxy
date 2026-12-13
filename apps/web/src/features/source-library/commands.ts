import {
  okSchema,
  sourceSchema,
  type Source,
  type SourceEdit,
  type SourceInput,
  type sourceUpstreamSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";

export function useCreateSource() {
  const command = useCircleCommand(sourceSchema);
  return {
    isPending: command.isPending,
    error: command.error,
    reset: command.reset,
    save: (input: SourceInput) =>
      command.mutateAsync({ path: "/sources", input }),
  };
}

export function useUpdateSource(source: Source, revision?: number) {
  const command = useCircleCommand(okSchema);
  return {
    isPending: command.isPending,
    error: command.error,
    reset: command.reset,
    save: (input: Pick<SourceEdit, "name" | "purposes">) =>
      command.mutateAsync({
        path: "/sources/" + source.id,
        method: "PATCH",
        revision,
        input: { ...input, sharing: source.sharing, status: source.status },
      }),
  };
}

export function useReplaceSourceUpstream(id: string, revision?: number) {
  const command = useCircleCommand(okSchema);
  return {
    isPending: command.isPending,
    error: command.error,
    reset: command.reset,
    save: (input: z.infer<typeof sourceUpstreamSchema>) =>
      command.mutateAsync({
        path: "/sources/" + id + "/upstream",
        method: "PUT",
        revision,
        input,
      }),
  };
}
