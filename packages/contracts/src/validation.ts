import { z } from "zod";

export const fieldIssueSchema = z
  .object({
    path: z
      .array(
        z.union([
          z
            .string()
            .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)
            .refine(
              (value) =>
                !["__proto__", "constructor", "prototype"].includes(value),
            ),
          z.number().int().min(0).max(1000000),
        ]),
      )
      .max(12),
    code: z.literal("invalid_input"),
  })
  .strict();
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

/** Return bounded schema paths only. Never echo input values or Zod messages. */
export function validationIssues(
  issues: readonly { path: readonly PropertyKey[] }[],
): FieldIssue[] {
  const unique = new Map<string, FieldIssue>();
  for (const issue of issues) {
    const parsed = fieldIssueSchema.safeParse({
      path: issue.path,
      code: "invalid_input",
    });
    if (parsed.success)
      unique.set(JSON.stringify(parsed.data.path), parsed.data);
    if (unique.size >= 50) break;
  }
  return [...unique.values()];
}
