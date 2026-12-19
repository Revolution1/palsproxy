package core

import (
	"github.com/sagernet/sing/common/auth"
	"palsproxy/agent/internal/probeidentity"
	"time"
)

// Library UpdateUsers receives one complete snapshot. The registry holds probeMu
// during installation/removal; callbacks must not reacquire it or restart cores.
func (s *accountProxyServer) configureProbeUsers(base []auth.User, update func([]auth.User) error) {
	base = append([]auth.User(nil), base...)
	s.configuredAuthenticator = auth.NewAuthenticator(base)
	refresh := func() error {
		users := append([]auth.User(nil), base...)
		for name, counter := range s.probes {
			if !counter.probeRevoked.Load() && counter.probe.Active(time.Now()) {
				users = append(users, auth.User{Username: name, Password: counter.probe.Password})
			}
		}
		return update(users)
	}
	s.refreshUsers = func(users []auth.User) error { base = users; return refresh() }
	s.installProbeUser = func(probeidentity.Profile) error { return refresh() }
	s.removeProbeUser = func(string) error { return refresh() }
}

func memberProbeUsers(members []Member) []auth.User {
	users := make([]auth.User, len(members))
	for i, u := range members {
		users[i] = auth.User{Username: u.ID, Password: u.Password}
	}
	return users
}
func splitProbeUsers(users []auth.User) ([]string, []string) {
	names, passwords := make([]string, len(users)), make([]string, len(users))
	for i, u := range users {
		names[i], passwords[i] = u.Username, u.Password
	}
	return names, passwords
}
