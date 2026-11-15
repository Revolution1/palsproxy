ALTER TABLE machine_enrollments ADD COLUMN credential_id TEXT REFERENCES machine_credentials(id);
