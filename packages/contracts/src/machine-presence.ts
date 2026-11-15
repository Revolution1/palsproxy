import { machineUsageCursorSchema } from "./machine-usage.ts";
import { z } from 'zod';
export const machinePresenceSchema=z.object({
 machine_id:z.uuid(),state:z.enum(['current','stale','unavailable']),sampled_at:z.iso.datetime().nullable(),
 valid_until:z.iso.datetime().nullable(),
 coverage:z.literal('core_excludes_loopback'),
 items:z.array(z.object({node_id:z.uuid(),node_name:z.string(),member_id:z.uuid(),display_name:z.string(),active_ips:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)}).strict()).max(50),
 next_cursor:machineUsageCursorSchema.nullable(),
}).strict();
