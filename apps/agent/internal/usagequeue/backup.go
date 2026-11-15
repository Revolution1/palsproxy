package usagequeue

import (
	"errors"
	"os"
	"path/filepath"

	bolt "go.etcd.io/bbolt"
)

// Backup captures committed queue and identity state in a consistent read transaction.
// The destination must be a new file in a private directory.
func (q *Queue) Backup(path string) error {
	info, err := os.Lstat(filepath.Dir(path))
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return errors.New("backup directory must be private")
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("unable to create queue backup")
	}
	complete := false
	defer func() {
		file.Close()
		if !complete {
			os.Remove(path)
		}
	}()
	if err := q.db.View(func(tx *bolt.Tx) error { _, err := tx.WriteTo(file); return err }); err != nil {
		return errors.New("unable to write queue backup")
	}
	if err := file.Sync(); err != nil {
		return errors.New("unable to sync queue backup")
	}
	if err := file.Close(); err != nil {
		return errors.New("unable to close queue backup")
	}
	directory, err := os.Open(filepath.Dir(path))
	if err != nil {
		return errors.New("unable to open backup directory")
	}
	err = directory.Sync()
	directory.Close()
	if err != nil {
		return errors.New("unable to sync backup directory")
	}
	complete = true
	return nil
}
