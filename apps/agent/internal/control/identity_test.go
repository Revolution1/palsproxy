package control

import (
	"os"
	"path/filepath"
	"testing"
)

func TestIdentityPersistsAndBindsPanel(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "identity")
	if _, err := LoadIdentity(dir, "https://panel.example", false); err == nil {
		t.Fatal("loaded missing identity")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("read created identity directory")
	}
	first, err := LoadOrCreateIdentity(dir, "https://panel.example", false)
	if err != nil {
		t.Fatal(err)
	}
	again, err := LoadOrCreateIdentity(dir, "https://panel.example/", false)
	if err != nil || first != again {
		t.Fatal("identity changed", err)
	}
	info, _ := os.Stat(filepath.Join(dir, "identity.json"))
	if info.Mode().Perm() != 0600 {
		t.Fatal(info.Mode())
	}
	if _, err = LoadOrCreateIdentity(dir, "https://other.example", false); err == nil {
		t.Fatal("reused identity on another panel")
	}
	if err = os.Chmod(filepath.Join(dir, "identity.json"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err = LoadOrCreateIdentity(dir, "https://panel.example", false); err == nil {
		t.Fatal("accepted public credential file")
	}
}

func TestIdentityRejectsSymlinkDirectory(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "target")
	os.Mkdir(target, 0700)
	link := filepath.Join(root, "link")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadOrCreateIdentity(link, "https://panel.example", false); err == nil {
		t.Fatal("accepted symlink")
	}
}
