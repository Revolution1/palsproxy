package core

import (
	"errors"
	"github.com/google/uuid"
)

// uuidMemberClients keeps protocol credentials independent from public member IDs.
func uuidMemberClients(input TLSNode) ([]map[string]any, error) {
	clients, err := memberClients(input.Listen, input.Port, input.Members)
	if err != nil {
		return nil, err
	}
	members := input.Members
	for i, member := range members {
		credential, err := uuid.Parse(member.Password)
		if err != nil || credential == uuid.Nil || credential.String() != member.Password {
			return nil, errors.New("invalid UUID member credential")
		}
		clients[i]["id"] = credential.String()
		delete(clients[i], "password")
	}
	return clients, nil
}
