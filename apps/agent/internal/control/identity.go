package control

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
)

type Identity struct {
	PanelOrigin  string `json:"panel_origin"`
	MachineToken string `json:"machine_token"`
}

// IdentityDir must be a private operator-owned directory. Existing identities are never overwritten.
func LoadOrCreateIdentity(identityDir, origin string, allowLocalHTTP bool) (Identity, error) {
	return loadIdentity(identityDir, origin, allowLocalHTTP, true)
}

func LoadIdentity(identityDir, origin string, allowLocalHTTP bool) (Identity, error) {
	return loadIdentity(identityDir, origin, allowLocalHTTP, false)
}

func loadIdentity(identityDir, origin string, allowLocalHTTP, create bool) (Identity, error) {
	panel, err := Origin(origin, allowLocalHTTP)
	if err != nil {
		return Identity{}, err
	}
	if create {
		err = os.Mkdir(identityDir, 0700)
	}
	if err != nil && !os.IsExist(err) {
		return Identity{}, errors.New("unable to create identity directory")
	}
	info, err := os.Lstat(identityDir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return Identity{}, errors.New("identity directory must be private")
	}
	path := filepath.Join(identityDir, "identity.json")
	load := func() (Identity, error) {
		info, err := os.Lstat(path)
		if err != nil {
			return Identity{}, err
		}
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 4096 {
			return Identity{}, errors.New("identity file must be private and regular")
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return Identity{}, errors.New("unable to read identity")
		}
		var identity Identity
		if json.Unmarshal(data, &identity) != nil || identity.PanelOrigin != panel.String() || !regexp.MustCompile(`^pm_[a-f0-9]{64}$`).MatchString(identity.MachineToken) {
			return Identity{}, errors.New("identity is invalid or belongs to another panel")
		}
		return identity, nil
	}
	if identity, err := load(); err == nil {
		return identity, nil
	} else if !os.IsNotExist(err) {
		return Identity{}, err
	}
	if !create {
		return Identity{}, errors.New("machine identity missing; enroll first")
	}
	var entropy [32]byte
	if _, err = rand.Read(entropy[:]); err != nil {
		return Identity{}, errors.New("unable to create machine credential")
	}
	identity := Identity{PanelOrigin: panel.String(), MachineToken: "pm_" + hex.EncodeToString(entropy[:])}
	data, _ := json.Marshal(identity)
	temp, err := os.CreateTemp(identityDir, ".identity-")
	if err != nil {
		return Identity{}, errors.New("unable to save identity")
	}
	defer os.Remove(temp.Name())
	defer temp.Close()
	if _, err = temp.Write(data); err != nil {
		return Identity{}, errors.New("unable to save identity")
	}
	if err = temp.Sync(); err != nil {
		return Identity{}, errors.New("unable to sync identity")
	}
	if err = temp.Close(); err != nil {
		return Identity{}, errors.New("unable to close identity")
	}
	// Hard link publishes the complete file atomically without replacing a concurrent winner.
	if err = os.Link(temp.Name(), path); err != nil {
		if os.IsExist(err) {
			return load()
		}
		return Identity{}, errors.New("unable to publish identity")
	}
	directory, err := os.Open(identityDir)
	if err != nil {
		return Identity{}, errors.New("unable to sync identity directory")
	}
	defer directory.Close()
	if err = directory.Sync(); err != nil {
		return Identity{}, errors.New("unable to sync identity directory")
	}
	return identity, nil
}
