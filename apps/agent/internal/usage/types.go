// Package usage defines cumulative samples independently of the proxy core and transport.
package usage

import "time"

// Sample uses the existing local storage field names. Wire encoding is separate.
type Access struct {
	AccessID      string
	MemberID      string
	UploadBytes   int64
	DownloadBytes int64
}
type Sample struct {
	ControlRevision uint64   `json:"control_revision,omitempty"`
	Accesses        []Access `json:"accesses,omitempty"`
	Epoch           string
	Revision        uint64
	SampledAt       time.Time
	Members         []Member
	OnlineCoverage  string
}

type Member struct {
	MemberID      string
	UploadBytes   int64
	DownloadBytes int64
	ActiveIPs     int // distinct core-observed IPs, never device count
}

type Batch struct {
	ID     string `json:"id"`
	NodeID string `json:"node_id"`
	Usage  Sample `json:"usage"`
}
