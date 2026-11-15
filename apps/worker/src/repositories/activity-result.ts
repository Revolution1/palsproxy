// A recorded action is not evidence of a successful background operation.
export const activityResultSQL =
  "CASE WHEN action GLOB '*.failed' OR action GLOB '*_failed' THEN 'failed' WHEN action='subscription.generation_requested' OR action GLOB '*.queued' OR action GLOB '*_queued' THEN 'queued' WHEN action GLOB '*.cancelled' OR action GLOB '*_cancelled' THEN 'cancelled' WHEN action GLOB '*.succeeded' OR action GLOB '*_succeeded' THEN 'succeeded' ELSE 'recorded' END";
