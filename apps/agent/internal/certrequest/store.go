package certrequest

import (
	"encoding/json"
	"errors"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/privatedb"
)

var requests = []byte("requests-v1")
var metadata = []byte("identity-v1")

const maxRequests = 128

// Store is separate from the usage database: usage backups must never include keys.
// The operator-owned directory must not be writable by untrusted processes.
type Store struct {
	db      *bolt.DB
	machine string
}

func Open(directory, panelOrigin, machine string) (*Store, error) {
	if !validID(machine) || panelOrigin == "" || len(panelOrigin) > 512 {
		return nil, errors.New("invalid certificate store identity")
	}
	db, err := privatedb.Open(directory, "certificate-requests.db")
	if err != nil {
		return nil, err
	}
	binding := panelOrigin + "\n" + machine
	err = db.Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(metadata)
		if err != nil {
			return err
		}
		if old := b.Get([]byte("binding")); old != nil && string(old) != binding {
			return errors.New("certificate request database belongs to another identity")
		}
		if err := b.Put([]byte("binding"), []byte(binding)); err != nil {
			return err
		}
		_, err = tx.CreateBucketIfNotExists(requests)
		return err
	})
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db, machine}, nil
}
func (s *Store) Close() error { return s.db.Close() }

// Prepare atomically persists a key and CSR before returning public data. A retry
// returns exactly the same request; an ID cannot be reused with changed intent.
func (s *Store) Prepare(input Intent) (Public, error) {
	expected, err := normalize(input)
	if err != nil || expected.MachineID != s.machine {
		return Public{}, errors.New("invalid or foreign certificate request")
	}
	var result Public
	err = s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(requests)
		if data := b.Get([]byte(expected.RequestID)); data != nil {
			if len(data) > 32768 {
				return errors.New("stored certificate request is invalid")
			}
			var r record
			if json.Unmarshal(data, &r) != nil {
				return errors.New("stored certificate request is invalid")
			}
			var err error
			result, err = public(r, expected)
			return err
		}
		if b.Stats().KeyN >= maxRequests {
			return errors.New("certificate request store is full; retained keys require explicit lifecycle handling")
		}
		r, err := generate(expected)
		if err != nil {
			return errors.New("unable to generate certificate request")
		}
		result, err = public(r, expected)
		if err != nil {
			return err
		}
		data, err := json.Marshal(r)
		if err != nil {
			return err
		}
		return b.Put([]byte(expected.RequestID), data)
	})
	if err != nil {
		return Public{}, err
	}
	return result, nil
}

// ReadPublic reads the retained request only. Receiving a certificate must never
// create a replacement key when the original local request is missing.
func (s *Store) ReadPublic(input Intent) (Public, error) {
	expected, err := normalize(input)
	if err != nil || expected.MachineID != s.machine {
		return Public{}, errors.New("invalid or foreign certificate request")
	}
	var result Public
	err = s.db.View(func(tx *bolt.Tx) error { var e error; _, result, e = readRequest(tx, expected); return e })
	return result, err
}
