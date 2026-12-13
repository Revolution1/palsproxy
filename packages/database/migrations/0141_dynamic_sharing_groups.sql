-- The shared group IDs and explicit exclusions preserve the current access rule.
UPDATE sources SET sharing=json_set(sharing,'$.groups',json((
 SELECT json_group_array(json_object('id',json_extract(value,'$.id')))
 FROM json_each(sources.sharing,'$.groups')
)))
WHERE EXISTS (SELECT 1 FROM json_each(sharing,'$.groups')
 WHERE json_type(value,'$.member_ids') IS NOT NULL OR json_type(value,'$.revision') IS NOT NULL);

DROP TABLE source_group_grants;
