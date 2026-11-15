-- Non-secret projection used by bounded inventory queries. Ambiguous historical
-- HTTP/SOCKS settings remain unknown until the owner publishes their settings.
CREATE TABLE node_connection_metadata (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 tls_required INTEGER NOT NULL CHECK(tls_required IN (0,1))
);
--> statement-breakpoint
INSERT INTO node_connection_metadata(node_id,tls_required)
SELECT id,CASE WHEN protocol='shadowsocks' THEN 0 ELSE 1 END
FROM node_instances WHERE protocol NOT IN ('http','socks');
