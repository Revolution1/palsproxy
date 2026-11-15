-- Current node configuration facts; publication authorization is enforced by the domain transaction.
CREATE TABLE "node_instances" (
 id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL REFERENCES machines(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 protocol TEXT NOT NULL CHECK(protocol IN ('trojan','shadowsocks','vmess','vless','http','socks','anytls','hysteria2','tuic','hysteria','mieru','naive')),
 archived_at TEXT,
 created_at TEXT NOT NULL,
 sharing_managed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_managed IN (0,1)),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 UNIQUE(id,machine_id)
);
CREATE TABLE node_config_versions (
 node_id TEXT NOT NULL,
 machine_id TEXT NOT NULL,
 revision BIGINT NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 config_ciphertext TEXT NOT NULL CHECK(length(config_ciphertext)>0),
 created_at TEXT NOT NULL,
 sealed INTEGER NOT NULL DEFAULT 0 CHECK(sealed IN (0,1)),
 PRIMARY KEY(node_id,revision),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id)
);
CREATE TABLE node_version_members (
 node_id TEXT NOT NULL,
 revision BIGINT NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id),
 PRIMARY KEY(node_id,revision,member_id),
 FOREIGN KEY(node_id,revision) REFERENCES node_config_versions(node_id,revision)
);
CREATE TABLE node_connection_metadata (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 tls_required INTEGER NOT NULL CHECK(tls_required IN (0,1))
);
CREATE TABLE node_listeners (
 node_id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL,
 address TEXT NOT NULL,
 port INTEGER NOT NULL CHECK(port BETWEEN 1 AND 65535),
 wildcard INTEGER NOT NULL CHECK(wildcard IN (0,1)), port_end INTEGER CHECK(port_end IS NULL OR (port_end >= port AND port_end <= 65535)),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id)
);
CREATE TABLE machine_managed_sources (
 machine_id TEXT PRIMARY KEY REFERENCES machines(id),
 source_id TEXT NOT NULL UNIQUE REFERENCES sources(id)
);
CREATE INDEX node_machine_directory ON node_instances(machine_id,id);
CREATE INDEX node_configuration_machine ON node_config_versions(machine_id,node_id,revision);
REVOKE ALL ON node_instances,node_config_versions,node_version_members,node_connection_metadata,node_listeners,machine_managed_sources FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON node_instances,node_config_versions,node_version_members,node_connection_metadata,node_listeners,machine_managed_sources FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON node_instances,node_config_versions,node_version_members,node_connection_metadata,node_listeners,machine_managed_sources TO service_role;END IF;
END $roles$;
CREATE FUNCTION machine_capacity_v1() RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT jsonb_build_object('data',jsonb_build_object(
 'paired',count(*) FILTER(WHERE m.enrollment_state='paired'),
 'reserved',count(*) FILTER(WHERE m.enrollment_state='pending' AND EXISTS(SELECT 1 FROM machine_enrollments e WHERE e.machine_id=m.id AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>floor(extract(epoch FROM statement_timestamp())))),
 'over',EXISTS(SELECT 1 FROM machines x WHERE x.enrollment_state='paired' AND ((SELECT count(*) FROM node_instances n WHERE n.machine_id=x.id AND n.archived_at IS NULL)>1 OR EXISTS(SELECT 1 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=x.id AND n.archived_at IS NULL AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AND (SELECT count(*) FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v.revision)>4)))))
 FROM machines m JOIN members owner ON owner.id=m.owner_id WHERE owner.status='active'
$$;
REVOKE ALL ON FUNCTION machine_capacity_v1() FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_capacity_v1() FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_capacity_v1() TO service_role;END IF;
END $roles$;
-- Preserve the same immutable published configuration/member history as D1.
CREATE FUNCTION node_version_guard_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'node history must be retained' USING ERRCODE='23514';END IF;
 IF OLD.sealed=1 OR NEW.sealed<>1 OR NEW.node_id IS DISTINCT FROM OLD.node_id OR NEW.machine_id IS DISTINCT FROM OLD.machine_id OR NEW.revision IS DISTINCT FROM OLD.revision OR NEW.config_ciphertext IS DISTINCT FROM OLD.config_ciphertext OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'node version is immutable except sealing' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER node_version_guard BEFORE UPDATE OR DELETE ON node_config_versions FOR EACH ROW EXECUTE FUNCTION node_version_guard_v1();
CREATE FUNCTION node_member_guard_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
DECLARE v_sealed INTEGER;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'node membership history is immutable' USING ERRCODE='23514';END IF;
 SELECT sealed INTO v_sealed FROM node_config_versions WHERE node_id=NEW.node_id AND revision=NEW.revision FOR UPDATE;
 IF v_sealed=1 THEN RAISE EXCEPTION 'sealed node membership is immutable' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER node_member_guard BEFORE INSERT OR UPDATE OR DELETE ON node_version_members FOR EACH ROW EXECUTE FUNCTION node_member_guard_v1();
REVOKE ALL ON FUNCTION node_version_guard_v1(),node_member_guard_v1() FROM PUBLIC;
