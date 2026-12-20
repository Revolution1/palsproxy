-- Only subscription-level debits are multiplied. Machine counters remain raw.
ALTER TABLE subscriptions ADD COLUMN quota_policy TEXT CHECK(quota_policy IS NULL OR json_valid(quota_policy));
--> statement-breakpoint
ALTER TABLE subscriptions ADD COLUMN quota_meter TEXT CHECK(quota_meter IS NULL OR (json_valid(quota_meter)
 AND (quota_meter->>'charged_up') NOT GLOB '*[^0-9]*'
 AND (quota_meter->>'charged_down') NOT GLOB '*[^0-9]*'
 AND typeof(CAST(quota_meter->>'charged_up' AS INTEGER)+CAST(quota_meter->>'charged_down' AS INTEGER))='integer'));
--> statement-breakpoint
CREATE INDEX subscription_due ON subscriptions(json_extract(quota_policy,'$.due')) WHERE json_extract(quota_policy,'$.due') IS NOT NULL;
--> statement-breakpoint
ALTER TABLE subscriptions ADD COLUMN quota_blocked INTEGER GENERATED ALWAYS AS (
 coalesce(quota_policy->>'expired',0) OR coalesce(
 CAST(quota_meter->>'charged_up' AS INTEGER)+CAST(quota_meter->>'charged_down' AS INTEGER)>=CAST(quota_policy->>'limit' AS INTEGER),0)
) VIRTUAL;
--> statement-breakpoint
CREATE TABLE machine_charge_history (
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, factor INTEGER NOT NULL CHECK(factor IN(1,2)),
 PRIMARY KEY(machine_id,revision)
);
--> statement-breakpoint
CREATE TRIGGER machine_charge_change AFTER UPDATE OF record ON machines
WHEN coalesce(NEW.record->>'billing_direction','unknown')<>coalesce(OLD.record->>'billing_direction','unknown')
BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id=NEW.id;
 INSERT INTO machine_charge_history SELECT id,desired_revision,CASE WHEN NEW.record->>'billing_direction'='both' THEN 2 ELSE 1 END FROM machines WHERE id=NEW.id;
END;
--> statement-breakpoint
-- Only a preconfigured 2x rate needs a new Agent epoch. Existing counters stay at 1x.
UPDATE machines SET desired_revision=desired_revision+1
 WHERE deleted_at IS NULL AND record->>'billing_direction'='both';
--> statement-breakpoint
INSERT INTO machine_charge_history(machine_id,revision,factor)
 SELECT id,desired_revision,2 FROM machines WHERE deleted_at IS NULL AND record->>'billing_direction'='both';
--> statement-breakpoint
ALTER TABLE subscription_access_counters ADD COLUMN factor INTEGER NOT NULL DEFAULT 1 CHECK(factor IN (1,2));
--> statement-breakpoint
ALTER TABLE subscription_access_counters ADD COLUMN first_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE subscription_access_counters ADD COLUMN control_revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE subscription_access_counters SET first_at=unixepoch(substr(sampled_at,1,19));
--> statement-breakpoint
CREATE TRIGGER quota_roster AFTER UPDATE OF quota_meter,quota_policy ON subscriptions
WHEN NEW.quota_blocked<>OLD.quota_blocked OR (NEW.quota_policy->>'end') IS NOT (OLD.quota_policy->>'end')
BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id IN (
  SELECT n.machine_id FROM subscription_node_access a JOIN node_instances n ON n.id=a.node_id
  WHERE a.subscription_id=NEW.id AND a.retired=0);
END;
--> statement-breakpoint
UPDATE subscriptions SET quota_meter=(SELECT json_object(
 'up',CAST(coalesce(sum(c.upload_bytes),0) AS TEXT),'down',CAST(coalesce(sum(c.download_bytes),0) AS TEXT),
 'charged_up',CAST(coalesce(sum(c.upload_bytes*c.factor),0) AS TEXT),'charged_down',CAST(coalesce(sum(c.download_bytes*c.factor),0) AS TEXT),
 'since',strftime('%Y-%m-%dT%H:%M:%SZ',min(c.first_at),'unixepoch'),'sampled_at',max(c.sampled_at),'partial',0)
 FROM subscription_node_access a JOIN subscription_access_counters c ON c.access_id=a.access_id
 WHERE a.subscription_id=subscriptions.id AND c.first_at>=coalesce(quota_policy->>'start',0) AND c.first_at<coalesce(quota_policy->>'end',253402300800)) WHERE EXISTS (SELECT 1 FROM subscription_node_access a JOIN subscription_access_counters c ON c.access_id=a.access_id WHERE a.subscription_id=subscriptions.id);
--> statement-breakpoint
CREATE TRIGGER quota_window AFTER UPDATE OF quota_policy ON subscriptions
WHEN (NEW.quota_policy->>'start') IS NOT (OLD.quota_policy->>'start')
BEGIN
 UPDATE subscriptions SET quota_meter=(SELECT json_object(
 'up',CAST(coalesce(sum(c.upload_bytes),0) AS TEXT),'down',CAST(coalesce(sum(c.download_bytes),0) AS TEXT),
 'charged_up',CAST(coalesce(sum(c.upload_bytes*c.factor),0) AS TEXT),'charged_down',CAST(coalesce(sum(c.download_bytes*c.factor),0) AS TEXT),
 'since',strftime('%Y-%m-%dT%H:%M:%SZ',min(c.first_at),'unixepoch'),'sampled_at',max(c.sampled_at),'partial',EXISTS(
   SELECT 1 FROM subscription_node_access a0 JOIN subscription_access_counters c0 ON c0.access_id=a0.access_id
   WHERE a0.subscription_id=NEW.id AND c0.first_at<(NEW.quota_policy->>'start')
   AND unixepoch(substr(c0.sampled_at,1,19))>=(NEW.quota_policy->>'start')))
 FROM subscription_node_access a JOIN subscription_access_counters c ON c.access_id=a.access_id
 WHERE a.subscription_id=subscriptions.id AND c.first_at>=coalesce(quota_policy->>'start',0) AND c.first_at<coalesce(quota_policy->>'end',253402300800)) WHERE id=NEW.id;
END;
--> statement-breakpoint
DROP TRIGGER subscription_access_account;
--> statement-breakpoint
CREATE TRIGGER subscription_access_account AFTER INSERT ON node_usage_batches WHEN json_array_length(NEW.payload,'$.accesses')>0 BEGIN
 SELECT CASE WHEN EXISTS(
 SELECT 1 FROM json_each(NEW.payload,'$.accesses') j
 LEFT JOIN subscription_node_access a ON a.access_id=j.value->>'access_id' AND a.node_id=NEW.node_id
 LEFT JOIN subscription_access_counters c ON c.access_id=j.value->>'access_id' AND c.epoch=NEW.epoch
 WHERE (NEW.sample_order>=c.sample_order AND (CAST(j.value->>'upload_bytes' AS INTEGER)<c.upload_bytes OR CAST(j.value->>'download_bytes' AS INTEGER)<c.download_bytes))
 OR (NEW.sample_order<=c.sample_order AND (CAST(j.value->>'upload_bytes' AS INTEGER)>c.upload_bytes OR CAST(j.value->>'download_bytes' AS INTEGER)>c.download_bytes))
 OR (coalesce(NEW.payload->>'control_revision',0)<>0 AND NOT EXISTS(
    SELECT 1 FROM machine_charge_history WHERE machine_id=NEW.machine_id AND revision=NEW.payload->>'control_revision'))
 OR c.control_revision<>COALESCE(NEW.payload->>'control_revision',0) OR a.access_id IS NULL OR a.member_id<>j.value->>'member_id'
 OR NOT EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.members') u WHERE u.value->>'member_id'=a.member_id)
 ) THEN RAISE(ABORT,'CHECK constraint failed: access membership') END;
 INSERT INTO subscription_access_counters(factor,first_at,control_revision,access_id,epoch,upload_bytes,download_bytes,sample_order,sampled_at,received_at,day_up,day_down,month_up,month_down)
 SELECT coalesce((SELECT factor FROM machine_charge_history WHERE machine_id=NEW.machine_id
  AND revision=NEW.payload->>'control_revision'),1),
 unixepoch(substr(NEW.sampled_at,1,19)),coalesce(NEW.payload->>'control_revision',0),j.value->>'access_id',NEW.epoch,CAST(j.value->>'upload_bytes' AS INTEGER),CAST(j.value->>'download_bytes' AS INTEGER),NEW.sample_order,NEW.sampled_at,NEW.received_at,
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
CREATE TRIGGER subscription_charge_insert AFTER INSERT ON subscription_access_counters BEGIN
 UPDATE subscriptions SET quota_meter=json_object(
  'up',CAST(coalesce(CAST(quota_meter->>'up' AS INTEGER),0)+(NEW.upload_bytes) AS TEXT),
  'down',CAST(coalesce(CAST(quota_meter->>'down' AS INTEGER),0)+(NEW.download_bytes) AS TEXT),
  'charged_up',CAST(coalesce(CAST(quota_meter->>'charged_up' AS INTEGER),0)+(NEW.upload_bytes)*NEW.factor AS TEXT),
  'charged_down',CAST(coalesce(CAST(quota_meter->>'charged_down' AS INTEGER),0)+(NEW.download_bytes)*NEW.factor AS TEXT),
  'since',min(coalesce(quota_meter->>'since',NEW.sampled_at),NEW.sampled_at),
  'sampled_at',max(coalesce(quota_meter->>'sampled_at',NEW.sampled_at),NEW.sampled_at),
  'partial',coalesce(quota_meter->>'partial',0))
 WHERE id=(SELECT subscription_id FROM subscription_node_access WHERE access_id=NEW.access_id)
 AND NEW.first_at>=coalesce(quota_policy->>'start',0) AND NEW.first_at<coalesce(quota_policy->>'end',253402300800);
END;
--> statement-breakpoint
CREATE TRIGGER subscription_charge_update AFTER UPDATE ON subscription_access_counters BEGIN
 UPDATE subscriptions SET quota_meter=json_object(
  'up',CAST(coalesce(CAST(quota_meter->>'up' AS INTEGER),0)+(NEW.upload_bytes-OLD.upload_bytes) AS TEXT),
  'down',CAST(coalesce(CAST(quota_meter->>'down' AS INTEGER),0)+(NEW.download_bytes-OLD.download_bytes) AS TEXT),
  'charged_up',CAST(coalesce(CAST(quota_meter->>'charged_up' AS INTEGER),0)+(NEW.upload_bytes-OLD.upload_bytes)*NEW.factor AS TEXT),
  'charged_down',CAST(coalesce(CAST(quota_meter->>'charged_down' AS INTEGER),0)+(NEW.download_bytes-OLD.download_bytes)*NEW.factor AS TEXT),
  'since',min(coalesce(quota_meter->>'since',NEW.sampled_at),NEW.sampled_at),
  'sampled_at',max(coalesce(quota_meter->>'sampled_at',NEW.sampled_at),NEW.sampled_at),
  'partial',coalesce(quota_meter->>'partial',0))
 WHERE id=(SELECT subscription_id FROM subscription_node_access WHERE access_id=NEW.access_id)
 AND NEW.first_at>=coalesce(quota_policy->>'start',0) AND NEW.first_at<coalesce(quota_policy->>'end',253402300800);
 -- An unsplit legacy epoch cannot be allocated across the boundary.
 UPDATE subscriptions SET quota_meter=json_set(quota_meter,'$.partial',1)
 WHERE id=(SELECT subscription_id FROM subscription_node_access WHERE access_id=NEW.access_id)
 AND NEW.first_at<(quota_policy->>'start') AND unixepoch(substr(NEW.sampled_at,1,19))>=(quota_policy->>'start')
 AND quota_meter->>'partial'=0;
END;
