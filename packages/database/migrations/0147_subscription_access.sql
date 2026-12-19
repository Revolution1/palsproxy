-- A grant belongs to a subscription, not a download URL. Keep historical
-- ownership for delayed accounting and for revocation after parent deletion.
CREATE TABLE subscription_node_access (
 access_id TEXT PRIMARY KEY,
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 source_id TEXT NOT NULL,
 subscription_id TEXT NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id),
 slot INTEGER NOT NULL CHECK(slot>=0),
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),
 retired INTEGER NOT NULL DEFAULT 0 CHECK(retired IN(0,1,2)),
 generation INTEGER NOT NULL DEFAULT 0,
 changed_revision INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX subscription_node_live ON subscription_node_access(subscription_id,node_id) WHERE retired=0;
--> statement-breakpoint
CREATE UNIQUE INDEX subscription_node_slot ON subscription_node_access(node_id,slot) WHERE retired=0;
--> statement-breakpoint
CREATE INDEX subscription_node_source ON subscription_node_access(source_id,member_id) WHERE retired=0;
--> statement-breakpoint
CREATE INDEX subscription_node_history ON subscription_node_access(subscription_id,node_id);
--> statement-breakpoint
CREATE INDEX subscription_node_owner ON subscription_node_access(member_id,subscription_id,node_id);
--> statement-breakpoint
CREATE TRIGGER subscription_access_new AFTER INSERT ON subscription_node_access BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id=(SELECT machine_id FROM node_instances WHERE id=NEW.node_id);
 UPDATE subscription_node_access SET changed_revision=(SELECT desired_revision FROM machines WHERE id=(SELECT machine_id FROM node_instances WHERE id=NEW.node_id)) WHERE access_id=NEW.access_id;
END;
--> statement-breakpoint
CREATE TRIGGER subscription_access_change AFTER UPDATE OF enabled,retired,generation ON subscription_node_access
WHEN OLD.retired=0 AND (OLD.enabled<>NEW.enabled OR OLD.retired<>NEW.retired OR OLD.generation<>NEW.generation) BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id=(SELECT machine_id FROM node_instances WHERE id=NEW.node_id);
 UPDATE subscription_node_access SET changed_revision=(SELECT desired_revision FROM machines WHERE id=(SELECT machine_id FROM node_instances WHERE id=NEW.node_id)) WHERE access_id=NEW.access_id;
END;
--> statement-breakpoint
CREATE TRIGGER subscription_access_pause AFTER UPDATE OF status ON subscriptions WHEN NEW.status<>OLD.status BEGIN
 UPDATE subscription_node_access SET enabled=(NEW.status='active') WHERE subscription_id=NEW.id AND retired=0;
END;
--> statement-breakpoint
CREATE TRIGGER subscription_access_delete BEFORE DELETE ON subscriptions BEGIN
 UPDATE subscription_node_access SET enabled=0,retired=1 WHERE subscription_id=OLD.id AND retired=0;
END;
--> statement-breakpoint
-- Invalidate credentials even if the owner re-grants access before the
-- next Agent exchange. The access ID stays stable for delayed accounting.
CREATE TRIGGER subscription_source_withdraw AFTER UPDATE OF visibility,sharing,status ON sources
WHEN NEW.kind='managed' AND (NEW.sharing<>OLD.sharing OR NEW.visibility<>OLD.visibility OR NEW.status<>OLD.status) BEGIN
 UPDATE subscription_node_access SET generation=generation+1
 WHERE source_id=NEW.id AND retired=0 AND member_id<>NEW.owner_id AND (
 NEW.status<>'active' OR member_id IN (SELECT value FROM json_each(NEW.sharing,'$.excluded_member_ids'))
 OR NEW.visibility='private' OR (NEW.visibility='groups' AND NOT EXISTS(
 SELECT 1 FROM json_each(NEW.sharing,'$.groups') sg JOIN member_groups g ON g.id=json_extract(sg.value,'$.id') AND g.created_by=NEW.owner_id
 JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=subscription_node_access.member_id AND g.status='active')));
END;
--> statement-breakpoint
CREATE TRIGGER subscription_member_withdraw AFTER UPDATE OF status ON members
WHEN OLD.status='active' AND NEW.status<>'active' BEGIN
 UPDATE subscription_node_access SET generation=generation+1 WHERE member_id=NEW.id AND retired=0;
END;
--> statement-breakpoint
CREATE TABLE subscription_access_counters (
 access_id TEXT NOT NULL REFERENCES subscription_node_access(access_id),
 epoch TEXT NOT NULL,
 upload_bytes INTEGER NOT NULL CHECK(upload_bytes>=0),
 download_bytes INTEGER NOT NULL CHECK(download_bytes>=0),
 sample_order TEXT NOT NULL,
 sampled_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 day_up INTEGER NOT NULL,day_down INTEGER NOT NULL,
 month_up INTEGER NOT NULL,month_down INTEGER NOT NULL,
 PRIMARY KEY(access_id,epoch)
);
--> statement-breakpoint
CREATE TRIGGER subscription_access_account AFTER INSERT ON node_usage_batches WHEN json_array_length(NEW.payload,'$.accesses')>0 BEGIN
 SELECT CASE WHEN EXISTS(
 SELECT 1 FROM json_each(NEW.payload,'$.accesses') j
 LEFT JOIN subscription_node_access a ON a.access_id=j.value->>'access_id' AND a.node_id=NEW.node_id
 LEFT JOIN subscription_access_counters c ON c.access_id=j.value->>'access_id' AND c.epoch=NEW.epoch
 WHERE (NEW.sample_order>=c.sample_order AND (CAST(j.value->>'upload_bytes' AS INTEGER)<c.upload_bytes OR CAST(j.value->>'download_bytes' AS INTEGER)<c.download_bytes))
 OR (NEW.sample_order<=c.sample_order AND (CAST(j.value->>'upload_bytes' AS INTEGER)>c.upload_bytes OR CAST(j.value->>'download_bytes' AS INTEGER)>c.download_bytes))
 OR a.access_id IS NULL OR a.member_id<>j.value->>'member_id'
 OR NOT EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.members') u WHERE u.value->>'member_id'=a.member_id)
 ) THEN RAISE(ABORT,'CHECK constraint failed: access membership') END;
 INSERT INTO subscription_access_counters(access_id,epoch,upload_bytes,download_bytes,sample_order,sampled_at,received_at,day_up,day_down,month_up,month_down)
 SELECT j.value->>'access_id',NEW.epoch,CAST(j.value->>'upload_bytes' AS INTEGER),CAST(j.value->>'download_bytes' AS INTEGER),NEW.sample_order,NEW.sampled_at,NEW.received_at,
 CAST(j.value->>'upload_bytes' AS INTEGER),CAST(j.value->>'download_bytes' AS INTEGER),
 CAST(j.value->>'upload_bytes' AS INTEGER),CAST(j.value->>'download_bytes' AS INTEGER)
 FROM json_each(NEW.payload,'$.accesses') j WHERE 1
 ON CONFLICT(access_id,epoch) DO UPDATE SET upload_bytes=excluded.upload_bytes,download_bytes=excluded.download_bytes,
 received_at=excluded.received_at,
 day_up=(excluded.upload_bytes-subscription_access_counters.upload_bytes)+CASE WHEN substr(excluded.received_at,1,10)=substr(subscription_access_counters.received_at,1,10) THEN subscription_access_counters.day_up ELSE 0 END,
 day_down=(excluded.download_bytes-subscription_access_counters.download_bytes)+CASE WHEN substr(excluded.received_at,1,10)=substr(subscription_access_counters.received_at,1,10) THEN subscription_access_counters.day_down ELSE 0 END,
 month_up=(excluded.upload_bytes-subscription_access_counters.upload_bytes)+CASE WHEN substr(excluded.received_at,1,7)=substr(subscription_access_counters.received_at,1,7) THEN subscription_access_counters.month_up ELSE 0 END,
 month_down=(excluded.download_bytes-subscription_access_counters.download_bytes)+CASE WHEN substr(excluded.received_at,1,7)=substr(subscription_access_counters.received_at,1,7) THEN subscription_access_counters.month_down ELSE 0 END,
 sample_order=excluded.sample_order,sampled_at=excluded.sampled_at
 WHERE excluded.sample_order>subscription_access_counters.sample_order;
END;
--> statement-breakpoint
CREATE TABLE subscription_capacity_guard(ok INTEGER NOT NULL CONSTRAINT subscription_node_full CHECK(ok=1));
--> statement-breakpoint
-- Force even zero-subscription machines to drop the old shared accounts.
UPDATE machines SET desired_revision=desired_revision+1 WHERE EXISTS (
 SELECT 1 FROM node_instances n WHERE n.machine_id=machines.id AND n.sharing_managed=1 AND n.archived_at IS NULL
);
