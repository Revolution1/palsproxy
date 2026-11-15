/** Each transition is justified by durable facts, never an HTTP success alone. */
export const certificateStageFacts = {
  "delivery:loading":
    "EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=w.request_id) AND EXISTS(SELECT 1 FROM node_certificate_selections WHERE request_id=w.request_id)",
  "preparing:order":
    "EXISTS(SELECT 1 FROM certificate_tasks WHERE id=w.request_id AND state='csr_ready')",
  "order:dns":
    "EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=w.request_id AND state='order_known')",
  "dns:challenge":
    "EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state IN ('present','not_required')) OR EXISTS(SELECT 1 FROM certificate_dns_preparations WHERE request_id=w.request_id AND json_extract(receipt_json,'$.proof.authorization_state')='valid')",
  "challenge:cleanup":
    "EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=w.request_id AND state IN ('authorization_valid','authorization_failed'))",
  "cleanup:issuance":
    "EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=w.request_id AND state='authorization_valid') AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state NOT IN ('cleaned','not_required'))",
  "issuance:delivery":
    "EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=w.request_id AND state='issued' AND receipt_json IS NOT NULL)",
} as const;
