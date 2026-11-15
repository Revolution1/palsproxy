-- Member-only publications retain the selected certificate, ordinary edits do not.
ALTER TABLE node_certificate_selections ADD COLUMN member_revision INTEGER CHECK(member_revision>0);
