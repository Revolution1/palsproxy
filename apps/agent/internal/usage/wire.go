package usage

import (
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"time"
)

var idPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)

// Encode emits decimal strings for byte counters, avoiding JavaScript's 2^53
// integer precision boundary. Online snapshots are deliberately not included in
// delayed accounting delivery; old online samples must not appear current.
func Encode(batch Batch) ([]byte, error) {
	if !idPattern.MatchString(batch.ID) || !idPattern.MatchString(batch.NodeID) || !idPattern.MatchString(batch.Usage.Epoch) || batch.Usage.Revision == 0 || batch.Usage.Revision > 9007199254740991 || batch.Usage.SampledAt.IsZero() || len(batch.Usage.Members) > 1000 {
		return nil, errors.New("invalid usage batch")
	}
	type member struct {
		ID       string `json:"member_id"`
		Upload   string `json:"upload_bytes"`
		Download string `json:"download_bytes"`
	}
	members := make([]member, 0, len(batch.Usage.Members))
	seen := map[string]bool{}
	for _, m := range batch.Usage.Members {
		if !idPattern.MatchString(m.MemberID) || seen[m.MemberID] || m.UploadBytes < 0 || m.DownloadBytes < 0 {
			return nil, errors.New("invalid usage member")
		}
		seen[m.MemberID] = true
		members = append(members, member{m.MemberID, strconv.FormatInt(m.UploadBytes, 10), strconv.FormatInt(m.DownloadBytes, 10)})
	}
	type access struct {
		ID string `json:"access_id"`
		member
	}
	accesses := make([]access, 0, len(batch.Usage.Accesses))
	for _, entry := range batch.Usage.Accesses {
		if !seen[entry.MemberID] || !idPattern.MatchString(entry.AccessID) || entry.UploadBytes < 0 || entry.DownloadBytes < 0 {
			return nil, errors.New("invalid usage access")
		}
		accesses = append(accesses, access{entry.AccessID, member{entry.MemberID, strconv.FormatInt(entry.UploadBytes, 10), strconv.FormatInt(entry.DownloadBytes, 10)}})
	}
	return json.Marshal(struct {
		ControlRevision uint64   `json:"control_revision,omitempty"`
		ID              string   `json:"batch_id"`
		Node            string   `json:"node_id"`
		Epoch           string   `json:"epoch"`
		Revision        uint64   `json:"revision"`
		At              string   `json:"sampled_at"`
		Members         []member `json:"members"`
		Accesses        []access `json:"accesses,omitempty"`
	}{batch.Usage.ControlRevision, batch.ID, batch.NodeID, batch.Usage.Epoch, batch.Usage.Revision, batch.Usage.SampledAt.UTC().Format(time.RFC3339Nano), members, accesses})
}
