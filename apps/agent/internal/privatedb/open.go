// Package privatedb opens operator-owned secret stores with restrictive modes.
package privatedb

import (
	"errors"
	bolt "go.etcd.io/bbolt"
	"os"
	"path/filepath"
	"time"
)

// Open never creates the parent or changes permissions. The operator must own
// the private parent; this does not defend against a hostile same-user process.
func Open(directory, filename string) (*bolt.DB, error) { return open(directory, filename, false) }

// OpenExisting never initializes a missing or empty file.
func OpenExisting(directory, filename string) (*bolt.DB, error) {
	return open(directory, filename, true)
}

func open(directory, filename string, existing bool) (*bolt.DB, error) {
	if filename == "" || filepath.Base(filename) != filename || filename == "." || filename == ".." {
		return nil, errors.New("invalid private database name")
	}
	info, err := os.Lstat(directory)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("database directory must be private")
	}
	path := filepath.Join(directory, filename)
	if info, err := os.Lstat(path); err == nil {
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() == 0 {
			return nil, errors.New("database must be private and regular")
		}
	} else if existing || !os.IsNotExist(err) {
		return nil, errors.New("unable to inspect private database")
	}
	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, errors.New("unable to open private database")
	}
	return db, nil
}
