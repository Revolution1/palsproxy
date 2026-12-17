import type { PasteIssue } from "@palsproxy/subscriptions/import";
import {
  z,
  manualSourceCreateSchema,
  nodesInputSchema,
  sourceUrlSchema,
  subscriptionTextSchema,
  sourceBodyBytes,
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
type ImportedNodes = Pick<
  Extract<SourceInput, { kind: "imported_nodes" }>,
  "nodes" | "upstream_policies" | "upstream_groups" | "upstream_routes"
>;

export type PasteResult = ImportedNodes & { issues: PasteIssue[] };

export class PasteReview extends Error {
  readonly issues: PasteIssue[];
  readonly available: number;

  constructor(issues: PasteIssue[], available: number) {
    super("source_unsupported_node");
    this.issues = issues;
    this.available = available;
  }
}

export function parsePaste(text: string): Promise<PasteResult> {
  const worker = new Worker(new URL("./paste.worker.ts", import.meta.url), { type: "module" });
  return new Promise<PasteResult>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<PasteResult | { error: string }>) => {
      if ("error" in data) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => reject(new Error("source_parser_unavailable"));
    worker.postMessage(text);
  }).finally(() => worker.terminate());
}

export async function sourceCreateInput(value: SourceCreateDraft, skipInvalid = false): Promise<SourceInput> {
  const { name, sharing, record, distribution } = value;
  const common = {
    name,
    sharing,
    record,
    ...(distribution === undefined ? {} : { distribution }),
  };
  if (value.kind === "subscription_text") {
    const { issues, ...parsed } = await parsePaste(value.content);
    if (issues.length && (!skipInvalid || !parsed.nodes.length))
      throw new PasteReview(issues, parsed.nodes.length);
    const input = { ...common, kind: "imported_nodes" as const, ...parsed };
    if (new TextEncoder().encode(JSON.stringify(input)).length > sourceBodyBytes)
      throw new Error("source_import_too_large");
    return input;
  }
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
