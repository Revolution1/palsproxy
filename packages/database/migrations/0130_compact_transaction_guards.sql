-- A temporary assertion needs its primary key, not a second rowid B-tree.
CREATE TABLE auth_transaction_guards_compact (
 id TEXT PRIMARY KEY NOT NULL,
 ok INTEGER NOT NULL CHECK(ok=1)
) WITHOUT ROWID;
INSERT INTO auth_transaction_guards_compact SELECT id,ok FROM auth_transaction_guards;
DROP TABLE auth_transaction_guards;
ALTER TABLE auth_transaction_guards_compact RENAME TO auth_transaction_guards;
