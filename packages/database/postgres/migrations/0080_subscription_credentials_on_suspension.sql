-- A member may regain access, never the credentials issued before suspension.
CREATE FUNCTION revoke_subscription_credentials_on_suspension_v1() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
BEGIN
  UPDATE subscription_links SET token_hash=replace(gen_random_uuid()::TEXT,'-','')||replace(gen_random_uuid()::TEXT,'-',''),sealed_token=''
    WHERE sealed_token<>'' AND subscription_id IN(SELECT id FROM subscriptions WHERE owner_id=NEW.id);
  UPDATE subscriptions SET token_hash=replace(gen_random_uuid()::TEXT,'-','')||replace(gen_random_uuid()::TEXT,'-',''),sealed_token='',
    revision=revision+1,updated_at=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    WHERE owner_id=NEW.id AND sealed_token<>'';
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION revoke_subscription_credentials_on_suspension_v1() FROM PUBLIC;
CREATE TRIGGER revoke_subscription_credentials_on_suspension
AFTER UPDATE OF status ON members FOR EACH ROW WHEN (OLD.status<>'suspended' AND NEW.status='suspended')
EXECUTE FUNCTION revoke_subscription_credentials_on_suspension_v1();
