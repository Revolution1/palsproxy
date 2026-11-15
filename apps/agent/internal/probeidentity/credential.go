package probeidentity

import (
	"encoding/hex"
	"github.com/google/uuid"
)

// Derive an independent protocol UUID from the private random probe secret,
// never from the publicly visible task ID.
func UUID(secret string) string {
	bytes, err := hex.DecodeString(secret)
	if err != nil || len(bytes) != 32 {
		return ""
	}
	var id uuid.UUID
	copy(id[:], bytes)
	id[6] = (id[6] & 0x0f) | 0x40
	id[8] = (id[8] & 0x3f) | 0x80
	return id.String()
}
