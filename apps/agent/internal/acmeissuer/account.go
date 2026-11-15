package acmeissuer

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"sync"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/privatedb"
)

var (
	ErrAccountState   = errors.New("ACME account state or binding is invalid")
	ErrAccountUnknown = errors.New("ACME account registration outcome unknown")
	ErrAccountMissing = errors.New("ACME account not found; retained key must not be replaced")
	ErrTerms          = errors.New("ACME terms do not match explicit acceptance")
)
var accountBucket = []byte("issuer-account-v1")

type accountRecord struct {
	Binding    string
	Key        []byte
	State      string
	AccountURL string
	Terms      string
}

// AccountSnapshot never contains the account private key or signer.
type AccountSnapshot struct {
	State      string `json:"state"`
	AccountURL string `json:"account_url,omitempty"`
	KeySHA256  string `json:"account_key_sha256"`
	Terms      string `json:"accepted_terms,omitempty"`
}

// AccountStore belongs to a controlled issuer, never an ordinary managed node.
type AccountStore struct {
	publicDNS *publicTXTResolver
	mu        sync.Mutex
	db        *bolt.DB
	client    *Orders
	binding   string
	transport http.RoundTripper
}

// Existing callers remain explicitly staging-only.
func OpenAccountStore(directory, panelOrigin, issuerID string) (*AccountStore, error) {
	return OpenAccountStoreForEnvironment(directory, panelOrigin, issuerID, "staging")
}
func LoadAccountStore(directory, panelOrigin, issuerID string) (*AccountStore, error) {
	return LoadAccountStoreForEnvironment(directory, panelOrigin, issuerID, "staging")
}

func OpenAccountStoreForEnvironment(directory, panelOrigin, issuerID, environment string) (*AccountStore, error) {
	return accountStoreForEnvironment(directory, panelOrigin, issuerID, environment, true)
}
func LoadAccountStoreForEnvironment(directory, panelOrigin, issuerID, environment string) (*AccountStore, error) {
	return accountStoreForEnvironment(directory, panelOrigin, issuerID, environment, false)
}
func accountStoreForEnvironment(directory, panelOrigin, issuerID, environment string, create bool) (*AccountStore, error) {
	caDirectory, err := DirectoryForEnvironment(environment)
	if err != nil {
		return nil, err
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	return openAccountStoreMode(directory, panelOrigin, issuerID, caDirectory, transport, create)
}
func openAccountStore(directory, panelOrigin, issuerID, caDirectory string, transport http.RoundTripper) (*AccountStore, error) {
	return openAccountStoreMode(directory, panelOrigin, issuerID, caDirectory, transport, true)
}
func openAccountStoreMode(directory, panelOrigin, issuerID, caDirectory string, transport http.RoundTripper, create bool) (*AccountStore, error) {
	panel, err := url.Parse(panelOrigin)
	id, idErr := uuid.Parse(issuerID)
	if err != nil || panel.Scheme != "https" || panel.Host == "" || panel.User != nil || panel.Path != "" || panel.RawQuery != "" || panel.Fragment != "" || panel.String() != panelOrigin || len(panelOrigin) > 512 || idErr != nil || id == uuid.Nil || id.String() != issuerID {
		return nil, ErrInput
	}
	binding := panelOrigin + "\n" + issuerID + "\n" + caDirectory
	open := privatedb.OpenExisting
	if create {
		open = privatedb.Open
	}
	db, err := open(directory, "issuer-account.db")
	if err != nil {
		return nil, err
	}
	store := &AccountStore{db: db, binding: binding, transport: transport}
	var key *ecdsa.PrivateKey
	transaction := db.View
	if create {
		transaction = db.Update
	}
	err = transaction(func(tx *bolt.Tx) error {
		b := tx.Bucket(accountBucket)
		if b == nil {
			if !create {
				return ErrAccountState
			}
			var err error
			b, err = tx.CreateBucket(accountBucket)
			if err != nil {
				return err
			}
			key, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
			if err != nil {
				return ErrAccountState
			}
			der, err := x509.MarshalPKCS8PrivateKey(key)
			if err != nil {
				return ErrAccountState
			}
			return putAccount(b, accountRecord{Binding: binding, Key: der, State: "prepared"})
		}
		_, parsed, err := decodeAccount(b.Get([]byte("record")), binding)
		key = parsed
		return err
	})
	if err == nil {
		store.client, err = newClient(caDirectory, key, "", transport)
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	return store, nil
}
func decodeAccount(data []byte, binding string) (accountRecord, *ecdsa.PrivateKey, error) {
	var r accountRecord
	if len(data) == 0 || len(data) > 8192 || json.Unmarshal(data, &r) != nil || r.Binding != binding {
		return r, nil, ErrAccountState
	}
	parsed, err := x509.ParsePKCS8PrivateKey(r.Key)
	key, ok := parsed.(*ecdsa.PrivateKey)
	if err != nil || !ok || key.Curve != elliptic.P256() {
		return r, nil, ErrAccountState
	}
	if (r.State != "prepared" && r.State != "submitted" && r.State != "registered") || (r.State == "registered") != (r.AccountURL != "") || (r.State == "prepared" && r.Terms != "") {
		return r, nil, ErrAccountState
	}
	return r, key, nil
}
func putAccount(b *bolt.Bucket, r accountRecord) error {
	data, err := json.Marshal(r)
	if err != nil {
		return ErrAccountState
	}
	return b.Put([]byte("record"), data)
}
func accountSnapshot(r accountRecord, key *ecdsa.PrivateKey) (AccountSnapshot, error) {
	der, err := x509.MarshalPKIXPublicKey(key.Public())
	if err != nil {
		return AccountSnapshot{}, ErrAccountState
	}
	sum := sha256.Sum256(der)
	return AccountSnapshot{State: r.State, AccountURL: r.AccountURL, KeySHA256: hex.EncodeToString(sum[:]), Terms: r.Terms}, nil
}
func (s *AccountStore) record() (accountRecord, *ecdsa.PrivateKey, error) {
	var r accountRecord
	var key *ecdsa.PrivateKey
	err := s.db.View(func(tx *bolt.Tx) error {
		var err error
		if tx.Bucket(accountBucket) == nil {
			return ErrAccountState
		}
		r, key, err = decodeAccount(tx.Bucket(accountBucket).Get([]byte("record")), s.binding)
		return err
	})
	if err != nil {
		return r, nil, ErrAccountState
	}
	return r, key, nil
}
func (s *AccountStore) Close() error { s.mu.Lock(); defer s.mu.Unlock(); return s.db.Close() }
func (s *AccountStore) Snapshot() (AccountSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, key, err := s.record()
	if err != nil {
		return AccountSnapshot{}, err
	}
	return accountSnapshot(r, key)
}

// RegisterOnce requires explicit acceptance of the current directory Terms URL.
// Persisting submitted precedes the network mutation; errors never reset it.
func (s *AccountStore) RegisterOnce(ctx context.Context, acceptedTerms string) (AccountSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, key, err := s.record()
	if err != nil {
		return AccountSnapshot{}, err
	}
	if r.State != "prepared" {
		return AccountSnapshot{}, ErrAccountState
	}
	terms, err := s.currentTerms(ctx, key)
	if err != nil {
		return AccountSnapshot{}, err
	}
	if acceptedTerms != terms {
		return AccountSnapshot{}, ErrTerms
	}
	r.State = "submitted"
	r.Terms = acceptedTerms
	if err = s.db.Update(func(tx *bolt.Tx) error { return putAccount(tx.Bucket(accountBucket), r) }); err != nil {
		return AccountSnapshot{}, ErrAccountState
	}
	account, err := s.client.client.Register(ctx, &acme.Account{}, func(terms string) bool { return terms == acceptedTerms })
	if errors.Is(err, acme.ErrAccountAlreadyExists) {
		return s.recover(ctx)
	}
	if err != nil {
		return AccountSnapshot{}, ErrAccountUnknown
	}
	return s.accept(account)
}

// Recover only queries the existing account for the persisted key, including
// after a lost registration response. It cannot register or rotate that key.
func (s *AccountStore) Recover(ctx context.Context) (AccountSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.recover(ctx)
}
func (s *AccountStore) recover(ctx context.Context) (AccountSnapshot, error) {
	if _, _, err := s.record(); err != nil {
		return AccountSnapshot{}, err
	}
	account, err := s.client.client.GetReg(ctx, "")
	if errors.Is(err, acme.ErrNoAccount) {
		return AccountSnapshot{}, ErrAccountMissing
	}
	if err != nil {
		return AccountSnapshot{}, ErrUnavailable
	}
	return s.accept(account)
}
func (s *AccountStore) accept(account *acme.Account) (AccountSnapshot, error) {
	if account == nil || account.Status != acme.StatusValid || !s.client.allowed(account.URI) {
		return AccountSnapshot{}, ErrAccountUnknown
	}
	r, key, err := s.record()
	if err != nil {
		return AccountSnapshot{}, err
	}
	if r.AccountURL != "" && r.AccountURL != account.URI {
		return AccountSnapshot{}, ErrAccountState
	}
	r.AccountURL = account.URI
	r.State = "registered"
	if err = s.db.Update(func(tx *bolt.Tx) error { return putAccount(tx.Bucket(accountBucket), r) }); err != nil {
		return AccountSnapshot{}, ErrAccountUnknown
	}
	return accountSnapshot(r, key)
}

// BoundOrders checks persisted pins and refreshes current CA account status.
func (s *AccountStore) BoundOrders(ctx context.Context, accountURL, keySHA256 string) (*Orders, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.boundOrders(ctx, accountURL, keySHA256)
}
func (s *AccountStore) boundOrders(ctx context.Context, accountURL, keySHA256 string) (*Orders, error) {
	r, key, err := s.record()
	if err != nil {
		return nil, err
	}
	snapshot, err := accountSnapshot(r, key)
	if err != nil || r.State != "registered" || snapshot.AccountURL != accountURL || snapshot.KeySHA256 != keySHA256 {
		return nil, ErrAccountState
	}
	if _, err = s.recover(ctx); err != nil {
		return nil, err
	}
	return newOrders(s.client.client.DirectoryURL, key, accountURL, s.transport)
}
