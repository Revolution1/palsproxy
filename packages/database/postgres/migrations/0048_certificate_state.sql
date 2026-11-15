-- Persist the existing Cloudflare-native certificate lifecycle; no external issuer.
CREATE TABLE dns_connections (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider='cloudflare'),
 zone_id TEXT NOT NULL,
 zone_name TEXT NOT NULL,
 names TEXT NOT NULL CHECK((names::jsonb IS NOT NULL) AND jsonb_typeof(names::jsonb)='array'),
 revision BIGINT NOT NULL CHECK(revision>0),
 status TEXT NOT NULL CHECK(status IN ('active','revoked')),
 token_sealed TEXT,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL, site_node_id TEXT REFERENCES node_instances(id),
 CHECK((status='active' AND token_sealed IS NOT NULL) OR (status='revoked' AND token_sealed IS NULL))
);
CREATE TABLE certificate_tasks (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision BIGINT NOT NULL CHECK(connection_revision>0),
 server_name TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('staging','production')),
 creator_key_hash TEXT,
 state TEXT NOT NULL CHECK(state IN ('awaiting_csr','csr_ready','cancelled')),
 revision BIGINT NOT NULL CHECK(revision>0),
 csr_pem TEXT,
 csr_sha256 TEXT,
 created_at BIGINT NOT NULL,
 expires_at BIGINT NOT NULL CHECK(expires_at>created_at),
 updated_at BIGINT NOT NULL, completed_at BIGINT, renewal_node_id TEXT, renewal_revision BIGINT,
 CHECK((csr_pem IS NULL AND csr_sha256 IS NULL AND state<>'csr_ready') OR (csr_pem IS NOT NULL AND csr_sha256 IS NOT NULL AND length(csr_sha256)=64 AND state<>'awaiting_csr'))
);
CREATE TABLE certificate_renewal_policies (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 base_request_id TEXT NOT NULL REFERENCES certificate_tasks(id),
 creator_key_hash TEXT,
 submitter_kind TEXT NOT NULL CHECK(submitter_kind IN ('session','key')),
 state TEXT NOT NULL CHECK(state IN ('active','disabled','attention')),
 revision BIGINT NOT NULL CHECK(revision>0),
 next_run_at BIGINT NOT NULL,
 active_request_id TEXT REFERENCES certificate_tasks(id),
 last_error TEXT CHECK(last_error IN ('authorization_changed','execution_unavailable','renewal_failed')),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL
);
CREATE TABLE certificate_orders (
 request_id TEXT PRIMARY KEY REFERENCES certificate_tasks(id),
 account_url TEXT NOT NULL,
 account_key_sha256 TEXT NOT NULL CHECK(length(account_key_sha256)=64),
 csr_sha256 TEXT NOT NULL CHECK(length(csr_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','order_known')),
 claim_id TEXT UNIQUE,
 order_url TEXT,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL, issuer_origin TEXT, issuer_id TEXT,
 CHECK((state='prepared' AND claim_id IS NULL AND order_url IS NULL)
 OR (state='submitted' AND claim_id IS NOT NULL AND order_url IS NULL)
 OR (state='order_known' AND claim_id IS NOT NULL AND order_url IS NOT NULL))
);
CREATE TABLE certificate_dns_preparations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_orders(request_id),
 receipt_json TEXT NOT NULL CHECK((receipt_json::jsonb IS NOT NULL)),
 created_at BIGINT NOT NULL
);
CREATE TABLE "certificate_challenge_operations" (
 request_id TEXT PRIMARY KEY REFERENCES certificate_dns_preparations(request_id),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','accepted','authorization_valid','authorization_failed')),
 acceptance_state TEXT CHECK(acceptance_state IN ('submitted','pending','processing','valid')),
 authorization_receipt_json TEXT CHECK(authorization_receipt_json IS NULL OR (authorization_receipt_json::jsonb IS NOT NULL)),
 failure_receipt_json TEXT CHECK(failure_receipt_json IS NULL OR (failure_receipt_json::jsonb IS NOT NULL)),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 CHECK((state='prepared' AND acceptance_state IS NULL) OR (state='submitted' AND acceptance_state='submitted') OR (state='accepted' AND acceptance_state IN ('pending','processing','valid')) OR state IN ('authorization_valid','authorization_failed')),
 CHECK((state='authorization_valid')=(authorization_receipt_json IS NOT NULL)),
 CHECK((state='authorization_failed')=(failure_receipt_json IS NOT NULL))
);
CREATE TABLE certificate_issuance_operations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_challenge_operations(request_id),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','issued')),
 receipt_json TEXT CHECK(receipt_json IS NULL OR (receipt_json::jsonb IS NOT NULL)),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 CHECK((state='issued')=(receipt_json IS NOT NULL))
);
CREATE TABLE certificate_receipts (
 request_id TEXT PRIMARY KEY REFERENCES certificate_issuance_operations(request_id),
 csr_sha256 TEXT NOT NULL CHECK(length(csr_sha256)=64),
 fingerprint_sha256 TEXT NOT NULL CHECK(length(fingerprint_sha256)=64),
 received_at BIGINT NOT NULL
);
CREATE TABLE certificate_deployments (
 request_id TEXT PRIMARY KEY REFERENCES certificate_receipts(request_id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 desired_revision BIGINT NOT NULL CHECK(desired_revision>0),
 created_at BIGINT NOT NULL
);
CREATE TABLE node_certificate_selections (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 request_id TEXT NOT NULL UNIQUE REFERENCES certificate_deployments(request_id)
);
CREATE TABLE certificate_native_orders (
 request_id TEXT PRIMARY KEY REFERENCES certificate_orders(request_id),
 claim_id TEXT NOT NULL UNIQUE,
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('submitted','order_known')),
 order_url TEXT,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 CHECK((state='submitted' AND order_url IS NULL) OR (state='order_known' AND order_url IS NOT NULL))
);
CREATE TABLE certificate_native_actions (
 request_id TEXT NOT NULL REFERENCES certificate_native_orders(request_id),
 kind TEXT NOT NULL CHECK(kind IN ('challenge','issuance')),
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 receipt_json TEXT NOT NULL CHECK((receipt_json::jsonb IS NOT NULL)),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 PRIMARY KEY(request_id,kind)
);
CREATE TABLE certificate_native_admissions (
 request_id TEXT PRIMARY KEY REFERENCES certificate_native_orders(request_id),
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 trust_sha256 TEXT NOT NULL CHECK(length(trust_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('identity_checked','verified')),
 anchor_index BIGINT NOT NULL DEFAULT 0 CHECK(anchor_index BETWEEN 0 AND 5),
 candidate_json TEXT NOT NULL CHECK((candidate_json::jsonb IS NOT NULL)),
 valid_until BIGINT,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 CHECK((state='identity_checked' AND valid_until IS NULL) OR (state='verified' AND valid_until IS NOT NULL))
);
CREATE TABLE certificate_txt_operations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_dns_preparations(request_id),
 zone_id TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('prepared','submitting','present','cleanup_submitting','cleaned','not_required')),
 record_json TEXT CHECK(record_json IS NULL OR (record_json::jsonb IS NOT NULL)),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 CHECK((state IN ('prepared','submitting','not_required') AND record_json IS NULL) OR (state IN ('present','cleanup_submitting','cleaned') AND record_json IS NOT NULL))
);
CREATE TABLE certificate_workflows (
 request_id TEXT PRIMARY KEY REFERENCES certificate_tasks(id),
 submitter_kind TEXT NOT NULL CHECK(submitter_kind IN ('session','key')),
 issuer_origin TEXT NOT NULL,
 issuer_id TEXT NOT NULL,
 account_url TEXT NOT NULL,
 account_key_sha256 TEXT NOT NULL,
 deploy BIGINT NOT NULL CHECK(deploy IN (0,1)),
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','attention','cancel_requested','completed','cancelled','failed')),
 stage TEXT NOT NULL DEFAULT 'preparing' CHECK(stage IN ('preparing','order','dns','challenge','issuance','delivery','loading','cleanup')),
 revision BIGINT NOT NULL DEFAULT 1 CHECK(revision>0),
 deadline BIGINT NOT NULL,
 next_run_at BIGINT NOT NULL,
 attempts BIGINT NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token TEXT,
 lease_until BIGINT,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL, last_error TEXT, cancel_requested_at BIGINT, cleanup_until BIGINT,
 CHECK((lease_token IS NULL)=(lease_until IS NULL)),
 CHECK(deadline>created_at)
);
ALTER TABLE certificate_tasks ADD FOREIGN KEY(renewal_node_id) REFERENCES certificate_renewal_policies(node_id);
CREATE INDEX certificate_renewal_due ON certificate_renewal_policies(state,next_run_at);
CREATE UNIQUE INDEX certificate_task_active_name ON certificate_tasks(server_name) WHERE state<>'cancelled' AND completed_at IS NULL;
CREATE UNIQUE INDEX certificate_task_active_node ON certificate_tasks(node_id) WHERE state<>'cancelled' AND completed_at IS NULL;
CREATE INDEX certificate_task_owner ON certificate_tasks(owner_id,id);
CREATE INDEX certificate_workflows_due ON certificate_workflows(state,next_run_at,lease_until);
CREATE INDEX dns_connections_owner ON dns_connections(owner_id,id);
CREATE UNIQUE INDEX dns_connections_site_node ON dns_connections(site_node_id) WHERE site_node_id IS NOT NULL;
REVOKE ALL ON dns_connections,certificate_tasks,certificate_renewal_policies,certificate_orders,certificate_dns_preparations,certificate_challenge_operations,certificate_issuance_operations,certificate_receipts,certificate_deployments,node_certificate_selections,certificate_native_orders,certificate_native_actions,certificate_native_admissions,certificate_txt_operations,certificate_workflows FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON dns_connections,certificate_tasks,certificate_renewal_policies,certificate_orders,certificate_dns_preparations,certificate_challenge_operations,certificate_issuance_operations,certificate_receipts,certificate_deployments,node_certificate_selections,certificate_native_orders,certificate_native_actions,certificate_native_admissions,certificate_txt_operations,certificate_workflows FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON dns_connections,certificate_tasks,certificate_renewal_policies,certificate_orders,certificate_dns_preparations,certificate_challenge_operations,certificate_issuance_operations,certificate_receipts,certificate_deployments,node_certificate_selections,certificate_native_orders,certificate_native_actions,certificate_native_admissions,certificate_txt_operations,certificate_workflows TO service_role;END IF;
END $roles$;
CREATE FUNCTION agent_configuration_snapshot_v1(p_hash TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE v_machine machines%ROWTYPE;v_nodes JSONB;
BEGIN
 SELECT m.* INTO v_machine FROM machines m JOIN machine_identity_v1(p_hash) i ON i.machine_id=m.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO v_nodes FROM (
 SELECT v.node_id,v.revision,v.config_ciphertext,n.sharing_managed,
 (SELECT jsonb_build_object('request_id',r.request_id,'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256)::TEXT FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id WHERE s.node_id=n.id AND d.machine_id=n.machine_id AND d.node_revision=v.revision) AS issued_certificate,
 (SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=v.node_id AND revision=v.revision) AS member_ids,
 (SELECT count(*) FROM node_version_members g JOIN members m ON m.id=g.member_id WHERE g.node_id=v.node_id AND g.revision=v.revision AND m.status<>'active') AS inactive_members
 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=v_machine.id AND n.archived_at IS NULL AND n.paused=0 AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) ORDER BY n.id LIMIT 101
 )row;
 RETURN jsonb_build_object('data',jsonb_build_object('id',v_machine.id,'revision',v_machine.revision,'desired_revision',v_machine.desired_revision,'nodes',v_nodes));
END $fn$;
REVOKE ALL ON FUNCTION agent_configuration_snapshot_v1(TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION agent_configuration_snapshot_v1(TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION agent_configuration_snapshot_v1(TEXT) TO service_role;END IF;
END $roles$;
