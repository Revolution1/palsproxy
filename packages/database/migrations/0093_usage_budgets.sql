CREATE TABLE usage_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 sources_per_member INTEGER NOT NULL DEFAULT 20 CHECK(sources_per_member BETWEEN 1 AND 10000),
 subscriptions_per_member INTEGER NOT NULL DEFAULT 10 CHECK(subscriptions_per_member BETWEEN 1 AND 10000),
 refresh_minutes INTEGER NOT NULL DEFAULT 60 CHECK(refresh_minutes BETWEEN 5 AND 1440),
 concurrent_builds INTEGER NOT NULL DEFAULT 2 CHECK(concurrent_builds BETWEEN 1 AND 20),
 daily_builds INTEGER NOT NULL DEFAULT 200 CHECK(daily_builds BETWEEN 1 AND 1000000),
 daily_fetches INTEGER NOT NULL DEFAULT 1000 CHECK(daily_fetches BETWEEN 1 AND 1000000),
 daily_scripts INTEGER NOT NULL DEFAULT 5000 CHECK(daily_scripts BETWEEN 1 AND 1000000),
 daily_requests INTEGER NOT NULL DEFAULT 100000 CHECK(daily_requests BETWEEN 1 AND 100000000),
 content_bytes INTEGER NOT NULL DEFAULT 104857600 CHECK(content_bytes BETWEEN 1048576 AND 10737418240)
);
INSERT INTO usage_policy(id) VALUES(1);
CREATE TABLE usage_daily (
 day INTEGER NOT NULL CHECK(day>=0),
 metric TEXT NOT NULL CHECK(metric IN ('builds','fetches','scripts','requests')),
 admitted INTEGER NOT NULL DEFAULT 0 CHECK(admitted>=0),
 PRIMARY KEY(day,metric)
);
