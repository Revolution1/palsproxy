package privatedb

import (
	"os"
	"path/filepath"
	"testing"
)

func TestExistingEmptyDatabaseCannotRegenerateSecrets(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	if db, err := OpenExisting(dir, "missing.db"); err == nil {
		db.Close()
		t.Fatal("created missing database")
	}
	path := filepath.Join(dir, "empty.db")
	os.WriteFile(path, nil, 0600)
	if db, err := Open(dir, "empty.db"); err == nil {
		db.Close()
		t.Fatal("initialized truncated database")
	}
	if db, err := OpenExisting(dir, "empty.db"); err == nil {
		db.Close()
		t.Fatal("loaded truncated database")
	}
	info, _ := os.Stat(path)
	if info.Size() != 0 {
		t.Fatal("modified rejected file")
	}
	if db, err := Open(dir, "../escape.db"); err == nil {
		db.Close()
		t.Fatal("escaped directory")
	}
}
