package fetcher

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

type Client interface {
	FetchWithHeaders(context.Context, string, Headers) (Content, error)
}

func Handler(secret string, client Client) http.Handler {
	expected := sha256.Sum256([]byte(secret))
	slots := make(chan struct{}, 4)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		reply := func(status int, data any) { w.WriteHeader(status); json.NewEncoder(w).Encode(data) }
		fail := func(status int, code string) { reply(status, map[string]string{"error": code}) }
		if r.Method != "POST" || r.URL.Path != "/v1/fetch" {
			fail(404, "not_found")
			return
		}
		hash := sha256.Sum256([]byte(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")))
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
			fail(429, "source_fetch_busy")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 16384)
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		var input struct {
			URL     string  `json:"url"`
			Headers Headers `json:"upstream_headers"`
		}
		if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
			fail(400, "invalid_input")
			return
		}
		if validateHeaders(input.Headers) != nil {
			fail(400, "source_headers_invalid")
			return
		}
		value, err := client.FetchWithHeaders(r.Context(), input.URL, input.Headers)
		if err != nil {
			fail(422, Code(err))
			return
		}
		reply(200, value)
	})
}
