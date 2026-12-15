import {
  z,
  manualSourceCreateSchema,
  nodesInputSchema,
  sourceUrlSchema,
  subscriptionTextSchema,
  sourceImportFormatSchema,
  sourceRefreshIntervalSchema,
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
  type SourceInput,
  type ManualNode,
} from "@palsproxy/contracts";
import { blankEdit, blankNode } from "./forms";

// Keep local drafts so changing kind never discards typed secrets. Only the
// active branch is validated and projected into the shared API contract.
export const sourceCreateDraftSchema = manualSourceCreateSchema
  .omit({ kind: true, nodes: true })
  .extend({
    kind: z.enum(["manual", "subscription_url", "subscription_text"]),
    content: z.string(),
    url: z.string(),
    input_format: sourceImportFormatSchema.optional(),
    refresh_interval_seconds: sourceRefreshIntervalSchema.nullable().optional(),
    upstream_headers: z.custom<SourceUpstreamHeaders>().optional(),
    nodes: z.array(z.custom<ManualNode>()),
  })
  .superRefine((value, context) => {
    if (value.kind === "subscription_url") {
      const headers = sourceUpstreamHeadersSchema
        .optional()
        .safeParse(value.upstream_headers);
      if (!headers.success)
        for (const issue of headers.error.issues)
          context.addIssue({
            ...issue,
            path: ["upstream_headers", ...issue.path],
          });
    }
    const [field, schema] = ({
      manual: ["nodes", nodesInputSchema.shape.nodes],
      subscription_url: ["url", sourceUrlSchema],
      subscription_text: ["content", subscriptionTextSchema],
    } as const)[value.kind];
    const parsed = schema.safeParse(value[field]);
    if (!parsed.success)
      for (const issue of parsed.error.issues)
        context.addIssue({ ...issue, path: [field, ...issue.path] });
  });
export type SourceCreateDraft = z.infer<typeof sourceCreateDraftSchema>;
export function blankSourceDraft(): SourceCreateDraft {
  const { name, sharing, record } = blankEdit();
  return {
    name,
    sharing,
    record,
    kind: "subscription_url",
    url: "",
    content: "",
    input_format: "auto",
    refresh_interval_seconds: 21600,
    nodes: [blankNode()],
  };
}
export function sourceCreateInput(value: SourceCreateDraft): SourceInput {
  const { name, sharing, record, distribution } = value;
  const common = {
    name,
    sharing,
    record,
    ...(distribution === undefined ? {} : { distribution }),
  };
  if (value.kind === "subscription_text")
    return { ...common, kind: value.kind, content: value.content.trim() };
  return value.kind === "manual"
    ? { ...common, kind: "manual", nodes: value.nodes }
    : {
        ...common,
        kind: "subscription_url",
        url: value.url,
        ...(value.refresh_interval_seconds === undefined
          ? {}
          : { refresh_interval_seconds: value.refresh_interval_seconds }),
        ...(value.upstream_headers === undefined
          ? {}
          : { upstream_headers: value.upstream_headers }),
        ...(value.input_format && value.input_format !== "auto"
          ? { input_format: value.input_format }
          : {}),
      };
}
