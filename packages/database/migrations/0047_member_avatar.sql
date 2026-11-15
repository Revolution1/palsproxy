ALTER TABLE members ADD COLUMN avatar_hash TEXT CHECK (avatar_hash IS NULL OR length(avatar_hash)=64);
CREATE TABLE member_avatars (
  member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  hash TEXT NOT NULL CHECK (length(hash)=64),
  png TEXT NOT NULL CHECK (length(png)<=174764)
);
