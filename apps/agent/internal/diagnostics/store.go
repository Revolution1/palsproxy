// Package diagnostics keeps bounded, structured operational events on this host.
// Only the writer goroutine touches SQLite. A slow disk must never stall a proxy.
package diagnostics

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/ncruces/go-sqlite3"
	"github.com/ncruces/go-sqlite3/driver"
)

const (
	maxBytes  = 100_000_000
	pageSize  = 4096
	pageLimit = maxBytes / pageSize
	batchSize = 256
	pageRows  = 50
)

// No messages, addresses, peer identifiers or request data.
type Event struct {
	ID       int64  `json:"id"`
	At       int64  `json:"at"`
	Code     string `json:"code"`
	Node     string `json:"node_id,omitempty"`
	Protocol string `json:"protocol,omitempty"`
	Reason   string `json:"reason,omitempty"`
	Revision uint64 `json:"revision,omitempty"`
	Status   int    `json:"status,omitempty"`
	Count    int64  `json:"count"`
}

type Cursor struct {
	At int64 `json:"at"`
	ID int64 `json:"id"`
}
type Query struct {
	ID     string  `json:"id"`
	From   int64   `json:"from"`
	Until  int64   `json:"until"`
	Filter string  `json:"filter"`
	Before *Cursor `json:"before,omitempty"`
}

func (q Query) Valid() bool {
	if uuid.Validate(q.ID) != nil || len(q.ID) != 36 || q.From < 0 || q.Until <= q.From || q.Until > 253402300799 || q.Until-q.From > 86400 {
		return false
	}
	if c := q.Before; c != nil && (c.At < q.From || c.At >= q.Until || c.ID < 1) {
		return false
	}
	switch q.Filter {
	case "all", "problems", "connections", "control":
		return true
	}
	return false
}

type Page struct {
	Items       []Event `json:"items"`
	Next        *Cursor `json:"next"`
	Unavailable bool    `json:"unavailable"`
}
type lookup struct {
	ctx   context.Context
	query Query
	reply chan Page
}
type Store struct {
	events     chan Event
	lookups    chan lookup
	stop, done chan struct{}
	dropped    atomic.Int64
}

func Start(dir, binding string) *Store {
	s := &Store{events: make(chan Event, 1024), lookups: make(chan lookup), stop: make(chan struct{}), done: make(chan struct{})}
	go s.run(dir, binding)
	return s
}

func (s *Store) Record(e Event) {
	if s == nil {
		return
	}
	e.At = time.Now().Unix()
	e.Count = 1
	select {
	case s.events <- e:
	default:
		s.dropped.Add(1)
	}
}

func (s *Store) Close() {
	close(s.stop)
	select {
	case <-s.done:
	case <-time.After(2 * time.Second):
	}
}

func (s *Store) Read(ctx context.Context, q Query) Page {
	unavailable := Page{Items: []Event{}, Unavailable: true}
	if s == nil || !q.Valid() {
		return unavailable
	}
	request := lookup{ctx, q, make(chan Page, 1)}
	select {
	case s.lookups <- request:
	case <-ctx.Done():
		return unavailable
	case <-s.done:
		return unavailable
	}
	select {
	case p := <-request.reply:
		return p
	case <-ctx.Done():
		return unavailable
	case <-s.done:
		return unavailable
	}
}

func open(dir, binding string, limit int) (*sql.DB, error) {
	invalid := errors.New("diagnostic storage unavailable")
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 || binding == "" {
		return nil, invalid
	}
	path := filepath.Join(dir, "diagnostics.sqlite")
	if f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600); err == nil {
		f.Close()
	} else if !os.IsExist(err) {
		return nil, invalid
	}
	info, err = os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > int64(limit*pageSize) {
		return nil, invalid
	}
	// Reapply connection-local limits on reconnect. Keep the rollback journal and
	// temporary data in memory, so neither a WAL nor side files consume disk.
	db, err := driver.Open(path, func(c *sqlite3.Conn) error {
		return c.Exec(fmt.Sprintf("PRAGMA page_size=%d; PRAGMA max_page_count=%d; PRAGMA journal_mode=MEMORY; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-2048; PRAGMA busy_timeout=250;", pageSize, limit))
	})
	if err != nil {
		return nil, invalid
	}
	db.SetMaxOpenConns(1)
	fail := func() (*sql.DB, error) { db.Close(); return nil, invalid }
	var size, n int
	if db.QueryRow("PRAGMA page_size").Scan(&size) != nil || size != pageSize || db.QueryRow("PRAGMA max_page_count").Scan(&n) != nil || n != limit {
		return fail()
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, binding TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, code TEXT NOT NULL, node TEXT NOT NULL, protocol TEXT NOT NULL, reason TEXT NOT NULL, revision INTEGER NOT NULL, status INTEGER NOT NULL, count INTEGER NOT NULL, problem INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS recent ON events(at,id);
 CREATE UNIQUE INDEX IF NOT EXISTS totals ON events(at,code,node,protocol) WHERE code IN ('connection_opened','outbound_connected');`)
	if err != nil {
		return fail()
	}
	if _, err = db.Exec("INSERT OR IGNORE INTO identity VALUES(1,?)", binding); err != nil {
		return fail()
	}
	var stored string
	if db.QueryRow("SELECT binding FROM identity WHERE id=1").Scan(&stored) != nil || stored != binding {
		return fail()
	}
	return db, nil
}

func (s *Store) run(dir, binding string) {
	defer close(s.done)
	db, err := open(dir, binding, pageLimit)
	if err != nil {
		return
	}
	defer db.Close()
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	batch := make([]Event, 0, batchSize)
	flush := func() bool {
		if lost := s.dropped.Swap(0); lost > 0 {
			batch = append(batch, Event{At: time.Now().Unix(), Code: "events_dropped", Count: lost})
		}
		if len(batch) == 0 {
			return true
		}
		ok := appendBatch(db, batch, pageLimit) == nil
		if !ok {
			s.dropped.Add(int64(len(batch)))
		}
		batch = batch[:0]
		return ok
	}
	add := func(e Event) {
		batch = append(batch, e)
		if len(batch) >= batchSize {
			flush()
		}
	}
	drain := func() {
		for n := len(s.events); n > 0; n-- {
			add(<-s.events)
		}
	}
	for {
		select {
		case <-s.stop:
			drain()
			flush()
			return
		case e := <-s.events:
			add(e)
		case <-tick.C:
			flush()
		case req := <-s.lookups:
			drain()
			p := Page{Items: []Event{}, Unavailable: true}
			if flush() {
				if page, err := queryPage(req.ctx, db, req.query); err == nil {
					p = page
				}
			}
			req.reply <- p
		}
	}
}

func appendBatch(db *sql.DB, batch []Event, limit int) error {
	// Reuse free pages. Evict in chunks before an insert can reach SQLITE_FULL.
	var used int
	if err := db.QueryRow("SELECT page_count-freelist_count FROM pragma_page_count,pragma_freelist_count").Scan(&used); err != nil {
		return err
	}
	if used >= limit-min(256, limit/4) {
		if _, err := db.Exec("DELETE FROM events WHERE id IN (SELECT id FROM events ORDER BY id LIMIT ?)", min(16384, limit*4)); err != nil {
			return err
		}
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmt, err := tx.Prepare(`INSERT INTO events(at,code,node,protocol,reason,revision,status,count,problem) VALUES(?,?,?,?,?,?,?,?,?)
 ON CONFLICT DO UPDATE SET count=count+excluded.count`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, e := range batch {
		if e.Code == "connection_opened" || e.Code == "outbound_connected" {
			e.At -= e.At % 60
		}
		problem := strings.HasSuffix(e.Code, "_failed") || strings.HasSuffix(e.Code, "_retry") || e.Code == "update_rolled_back" || e.Code == "events_dropped"
		if _, err = stmt.Exec(e.At, e.Code, e.Node, e.Protocol, e.Reason, e.Revision, e.Status, e.Count, problem); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func queryPage(ctx context.Context, db *sql.DB, q Query) (Page, error) {
	p := Page{Items: []Event{}}
	clause := map[string]string{"problems": " AND problem=1", "connections": " AND node<>''", "control": " AND node=''"}[q.Filter]
	args := []any{q.From, q.Until}
	if q.Before != nil {
		clause += " AND (at,id)<(?,?)"
		args = append(args, q.Before.At, q.Before.ID)
	}
	rows, err := db.QueryContext(ctx, "SELECT id,at,code,node,protocol,reason,revision,status,count FROM events WHERE at>=? AND at<?"+clause+" ORDER BY at DESC,id DESC LIMIT ?", append(args, pageRows+1)...)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(p.Items) == pageRows {
			last := p.Items[pageRows-1]
			p.Next = &Cursor{last.At, last.ID}
			break
		}
		var e Event
		if err := rows.Scan(&e.ID, &e.At, &e.Code, &e.Node, &e.Protocol, &e.Reason, &e.Revision, &e.Status, &e.Count); err != nil {
			return p, err
		}
		p.Items = append(p.Items, e)
	}
	return p, rows.Err()
}
