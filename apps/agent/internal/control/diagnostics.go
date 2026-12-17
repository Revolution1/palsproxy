package control

import (
	"context"
	"encoding/json"
	"palsproxy/agent/internal/diagnostics"
	"time"
)

const logQueryHeader = "PalsProxy-Log-Query"

// ServeDiagnostics is configured before the first exchange. It never polls.
// The socket and heartbeat feed the same bounded reader.
// No diagnostic failure can reject a snapshot or hold up the next heartbeat.
func (p *Panel) ServeDiagnostics(parent context.Context, store *diagnostics.Store, reporter *Reporter) func() {
	ctx, cancel := context.WithCancel(parent)
	p.diagnostics = make(chan string, 1)
	p.notifications = make(chan bool, 1)
	stopped := make(chan struct{})
	go func() { defer close(stopped); p.notificationsLoop(ctx, reporter.bootID) }()
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			select {
			case <-ctx.Done():
				return
			case hint := <-p.diagnostics:
				var q diagnostics.Query
				if strictAgentJSON([]byte(hint), &q) != nil {
					continue
				}
				for i := 0; i < 12 && ctx.Err() == nil && q.Valid(); i++ {
					read, stop := context.WithTimeout(ctx, 3*time.Second)
					page := store.Read(read, q)
					stop()
					body, err := json.Marshal(struct {
						BootID string           `json:"boot_id"`
						ID     string           `json:"id"`
						Page   diagnostics.Page `json:"page"`
					}{reporter.bootID, q.ID, page})
					if err != nil || len(body) > 16384 {
						break
					}
					data, err := p.agentRequest(ctx, "POST", "/diagnostics", body, 1024)
					var reply struct {
						Next *diagnostics.Query `json:"next"`
					}
					if err != nil || strictAgentJSON(data, &reply) != nil || reply.Next == nil || reply.Next.ID == q.ID {
						break
					}
					q = *reply.Next
				}
			}
		}
	}()
	return func() { cancel(); <-done; <-stopped }
}
