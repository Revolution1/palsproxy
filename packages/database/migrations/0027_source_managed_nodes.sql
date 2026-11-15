-- Existing runtime grants now follow the already established source sharing.
-- Advance desired configuration so Agents fetch the new authorization mode.
UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1
 WHERE EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=machines.id AND n.archived_at IS NULL AND n.sharing_managed=0);
UPDATE node_instances SET sharing_managed=1 WHERE archived_at IS NULL;
