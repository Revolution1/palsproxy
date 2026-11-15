ALTER TABLE node_instances ADD COLUMN sharing_managed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_managed IN (0,1));
