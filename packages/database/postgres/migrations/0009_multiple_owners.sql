-- Initialization is serialized by instance_state(id=1). Member governance supports
-- multiple active owners; SERIALIZABLE member_v1 guards the last active owner.
DROP INDEX single_owner;
