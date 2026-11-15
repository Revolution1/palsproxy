CREATE TABLE machine_managed_sources (
 machine_id TEXT PRIMARY KEY REFERENCES machines(id),
 source_id TEXT NOT NULL UNIQUE REFERENCES sources(id)
);
INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at)
 SELECT m.id,m.owner_id,m.name,'managed','private','{"visibility":"private","groups":[],"excluded_member_ids":[]}','{}',m.id,m.created_at
 FROM machines m WHERE EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL);
INSERT INTO machine_managed_sources(machine_id,source_id)
 SELECT m.id,m.id FROM machines m JOIN sources s ON s.id=m.id AND s.kind='managed';
INSERT INTO source_managed_nodes(source_id,node_id)
 SELECT b.source_id,n.id FROM machine_managed_sources b JOIN node_instances n ON n.machine_id=b.machine_id WHERE n.archived_at IS NULL;
