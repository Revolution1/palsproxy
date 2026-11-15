// Package probeidentity defines temporary, destination-bound diagnostic identities.
package probeidentity

import (
	"errors"
	"github.com/google/uuid"
	"net"
	"net/netip"
	"palsproxy/agent/internal/publicnet"
	"regexp"
	"time"
)

const MaxBytes = 64 * 1024
const MaxConnectionTime = 8 * time.Second

var username = regexp.MustCompile(`^[a-zA-Z0-9_-]{16,80}$`)
var password = regexp.MustCompile(`^[a-f0-9]{64}$`)

type Profile struct {
	ID          string    `json:"id"`
	Username    string    `json:"username"`
	Password    string    `json:"password"`
	Destination string    `json:"destination"`
	ExpiresAt   time.Time `json:"expires_at"`
}

func (p Profile) Validate(now time.Time) error {
	_, idErr := uuid.Parse(p.ID)
	address, err := netip.ParseAddrPort(p.Destination)
	if idErr != nil || err != nil || address.Port() != 443 || address.Addr().Zone() != "" || !publicnet.IsPublic(net.IP(address.Addr().AsSlice())) || !username.MatchString(p.Username) || !password.MatchString(p.Password) || p.ExpiresAt.IsZero() || p.ExpiresAt.After(now.Add(15*time.Minute)) {
		return errors.New("invalid probe identity")
	}
	return nil
}
func (p Profile) Active(now time.Time) bool { return now.Before(p.ExpiresAt) }
func (p Profile) Allows(destination netip.AddrPort, now time.Time) bool {
	expected, err := netip.ParseAddrPort(p.Destination)
	return err == nil && p.Active(now) && destination.IsValid() && destination.Port() == expected.Port() && destination.Addr().Unmap() == expected.Addr().Unmap()
}

func (p Profile) Equal(other Profile) bool {
	return p.ID == other.ID && p.Username == other.Username && p.Password == other.Password && p.Destination == other.Destination && p.ExpiresAt.Equal(other.ExpiresAt)
}
