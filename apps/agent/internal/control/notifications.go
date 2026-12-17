package control

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

// Only accepted exchanges can change this optional channel. Never block
// synchronization on a socket operation, including shutdown or reconnect.
func (p *Panel) notifyEnabled(enabled bool) {
	if p.notifications == nil {
		return
	}
	select {
	case <-p.notifications:
	default:
	}
	p.notifications <- enabled
}

type reconnect struct {
	waitForAuth bool
	after       time.Duration
}

func (p *Panel) notificationsLoop(ctx context.Context, boot string) {
	delays := [...]time.Duration{2, 5, 15, 30, 60, 120, 300}
	var retry <-chan time.Time
	var finished chan reconnect
	var closeSocket context.CancelFunc
	var enabled bool
	var since time.Time
	attempt := 0
	for {
		select {
		case <-ctx.Done():
			if finished != nil {
				closeSocket()
				<-finished
			}
			return
		case enabled = <-p.notifications:
			if !enabled {
				retry = nil
				if finished != nil {
					closeSocket()
					<-finished
					finished = nil
				}
				attempt = 0
				continue
			}
			if finished != nil || retry != nil {
				continue
			}
		case <-retry:
			retry = nil
		case result := <-finished:
			closeSocket()
			finished = nil
			if result.waitForAuth {
				continue
			}
			if time.Since(since) > time.Minute {
				attempt = 0
			}
			delay := delays[attempt] * time.Second
			if attempt < len(delays)-1 {
				attempt++
			}
			retry = time.After(max(result.after, delay-delay/10+rand.N(delay/5)))
			continue
		}
		var session context.Context
		session, closeSocket = context.WithCancel(ctx)
		since = time.Now()
		finished = make(chan reconnect, 1)
		go func(ch chan<- reconnect) { ch <- p.receiveNotifications(session, boot) }(finished)
	}
}

func (p *Panel) receiveNotifications(ctx context.Context, boot string) reconnect {
	u, _ := url.Parse(strings.TrimSuffix(p.endpoint, "/heartbeat") + "/notifications")
	u.Scheme = map[string]string{"https": "wss", "http": "ws"}[u.Scheme]
	headers := http.Header{}
	headers.Set("Authorization", "Bearer "+p.token)
	headers.Set("PalsProxy-Agent-Boot", boot)
	dialer := websocket.Dialer{HandshakeTimeout: 8 * time.Second}
	conn, resp, err := dialer.DialContext(ctx, u.String(), headers)
	if err != nil {
		if resp != nil {
			resp.Body.Close()
			switch resp.StatusCode {
			case 401, 403:
				return reconnect{waitForAuth: true}
			case 429:
				seconds, e := strconv.ParseUint(resp.Header.Get("Retry-After"), 10, 32)
				if e != nil {
					seconds = 60
				}
				return reconnect{after: time.Duration(seconds) * time.Second}
			}
		}
		return reconnect{}
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	conn.SetReadLimit(1024)
	p.connected.Store(true)
	defer p.connected.Store(false)
	// Protocol ping/pong is handled by the platform while the object sleeps.
	done := make(chan struct{})
	defer close(done)
	pong := make(chan struct{}, 1)
	conn.SetPongHandler(func(string) error {
		select {
		case pong <- struct{}{}:
		default:
		}
		return nil
	})
	go func() {
		for {
			select {
			case <-done:
				return
			case <-time.After(42*time.Second + rand.N(6*time.Second)):
			}
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
				conn.Close()
				return
			}
			select {
			case <-done:
				return
			case <-pong:
			case <-time.After(15 * time.Second):
				conn.Close()
				return
			}
		}
	}()
	for {
		kind, data, err := conn.ReadMessage()
		if err != nil || kind != websocket.TextMessage {
			return reconnect{}
		}
		var message struct {
			Type string          `json:"type"`
			Task json.RawMessage `json:"task"`
		}
		if strictAgentJSON(data, &message) != nil || message.Type != "diagnostics.query" || len(message.Task) == 0 {
			return reconnect{}
		}
		select {
		case p.diagnostics <- string(message.Task):
		case <-ctx.Done():
			return reconnect{}
		}
	}
}
