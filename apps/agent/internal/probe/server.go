package probe

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"palsproxy/agent/internal/publicnet"
	"reflect"
	"strconv"
	"strings"
	"time"
)

// Config is private operator policy. Nodes supply allowed public endpoints;
// request credentials are short-lived identities installed by the panel.
type Config struct {
	StoreDir   string `json:"store_dir"`
	Point      string `json:"point"`
	Target     string `json:"target"`
	TargetIP   string `json:"target_ip"`
	DailyLimit int    `json:"daily_limit"`
	Nodes      []Node `json:"nodes"`
}
type ExecuteInput struct {
	RequestID   string `json:"request_id"`
	Node        Node   `json:"node"`
	RecoverOnly bool   `json:"recover_only"`
}
type ExecuteOutput struct {
	RequestID string `json:"request_id"`
	Result    Result `json:"result"`
}
type Executor struct {
	store  *Store
	runner *Runner
	config Config
	nodes  map[string]Node
}

func NewExecutor(config Config, store *Store) (*Executor, error) {
	target, err := url.Parse(config.Target)
	if err != nil || target.RawQuery != "" || len(config.Point) == 0 || len(config.Point) > 80 || strings.ContainsAny(config.Point, "\r\n\x00") || !publicnet.IsPublic(net.ParseIP(config.TargetIP)) || config.DailyLimit < 1 || config.DailyLimit > 1000 || len(config.Nodes) == 0 || len(config.Nodes) > 1000 || store == nil {
		return nil, errors.New("invalid probe executor policy")
	}
	runner := New()
	runner.point = config.Point
	executor := &Executor{store: store, runner: runner, config: config, nodes: make(map[string]Node, len(config.Nodes))}
	for _, node := range config.Nodes {
		if _, exists := executor.nodes[node.ID]; exists {
			return nil, errors.New("duplicate registered probe node")
		}
		checked := node
		checked.Revision = 1
		checked.Username = strings.Repeat("u", 16)
		checked.Password = strings.Repeat("a", 64)
		checked.ExpiresAt = time.Now().Add(time.Minute)
		checked.TargetIP = config.TargetIP
		if Validate(checked, config.Target, time.Now()) != nil {
			return nil, errors.New("invalid registered probe endpoint")
		}
		executor.nodes[node.ID] = node
	}
	return executor, nil
}
func (e *Executor) Execute(ctx context.Context, input ExecuteInput) (ExecuteOutput, error) {
	allowed, ok := e.nodes[input.Node.ID]
	if !ok || allowed.Protocol != input.Node.Protocol || !strings.EqualFold(allowed.Host, input.Node.Host) || allowed.Port != input.Node.Port || allowed.TLS != input.Node.TLS || !strings.EqualFold(allowed.ServerName, input.Node.ServerName) || !sameConnection(allowed, input.Node) {
		return ExecuteOutput{}, errors.New("probe_node_not_registered")
	}
	if net.ParseIP(input.Node.TargetIP) == nil || !net.ParseIP(input.Node.TargetIP).Equal(net.ParseIP(e.config.TargetIP)) {
		return ExecuteOutput{}, errors.New("probe_target_blocked")
	}
	execute := e.store.Execute
	if input.RecoverOnly {
		execute = e.store.Recover
	}
	result, err := execute(ctx, e.runner, input.RequestID, input.Node, e.config.Target, e.config.DailyLimit)
	return ExecuteOutput{RequestID: input.RequestID, Result: result}, err
}
func sameConnection(left, right Node) bool {
	a, _ := json.Marshal(left.Connection)
	b, _ := json.Marshal(right.Connection)
	var av, bv any
	if json.Unmarshal(a, &av) != nil || json.Unmarshal(b, &bv) != nil {
		return false
	}
	return reflect.DeepEqual(av, bv)
}
func Handler(secret string, executor *Executor) http.Handler {
	expected := sha256.Sum256([]byte(secret))
	slots := make(chan struct{}, 4)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		fail := func(status int, code string) {
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(map[string]string{"error": code})
		}
		if r.Method != "POST" || r.URL.Path != "/v1/probe" || r.URL.RawQuery != "" {
			fail(404, "not_found")
			return
		}
		token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		hash := sha256.Sum256([]byte(token))
		if len(secret) < 32 || !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") || subtle.ConstantTimeCompare(hash[:], expected[:]) != 1 {
			fail(401, "authentication_required")
			return
		}
		if r.Header.Get("Content-Type") != "application/json" {
			fail(400, "invalid_input")
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			w.Header().Set("Retry-After", "5")
			fail(429, "probe_busy")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 128*1024)
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		var input ExecuteInput
		if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
			fail(400, "invalid_input")
			return
		}
		result, err := executor.Execute(r.Context(), input)
		if err != nil {
			status := map[string]int{"probe_node_not_registered": 403, "probe_target_blocked": 403, "probe_attempt_invalid": 400, "probe_configuration_invalid": 400, "probe_attempt_conflict": 409, "probe_budget_exceeded": 429, "probe_rate_limited": 429}[err.Error()]
			if status == 0 {
				fail(503, "probe_execution_unavailable")
				return
			}
			if status == 429 {
				retry := 60
				if err.Error() == "probe_budget_exceeded" {
					retry = int(86400 - time.Now().Unix()%86400)
				}
				w.Header().Set("Retry-After", strconv.Itoa(retry))
			}
			fail(status, err.Error())
			return
		}
		json.NewEncoder(w).Encode(result)
	})
}
