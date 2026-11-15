// Package xhttpconfig validates server-side extra settings; Xray implements XHTTP.
package xhttpconfig

import (
	"bytes"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

type Extra map[string]json.RawMessage

var ErrInvalid = errors.New("invalid XHTTP extra settings")
var token = regexp.MustCompile("^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$")
var numericRange = regexp.MustCompile(`^(0|[1-9][0-9]*)(?:-(0|[1-9][0-9]*))?$`)

func validRange(raw json.RawMessage, min, max int64) bool {
	var value any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&value) != nil {
		return false
	}
	var text string
	switch v := value.(type) {
	case string:
		text = v
	case json.Number:
		text = string(v)
	default:
		return false
	}
	m := numericRange.FindStringSubmatch(text)
	if m == nil {
		return false
	}
	lo, e := strconv.ParseInt(m[1], 10, 64)
	if e != nil {
		return false
	}
	hi := lo
	if m[2] != "" {
		hi, e = strconv.ParseInt(m[2], 10, 64)
	}
	return e == nil && lo >= min && hi >= lo && hi <= max
}
func text(raw json.RawMessage) string {
	var value string
	if json.Unmarshal(raw, &value) != nil {
		return ""
	}
	return value
}
func in(value string, options ...string) bool {
	for _, v := range options {
		if value == v {
			return true
		}
	}
	return false
}
func integer(raw json.RawMessage, min, max int64) bool {
	v, e := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64)
	return e == nil && v >= min && v <= max
}

func (e Extra) Validate(mode string) error {
	raw, err := json.Marshal(e)
	if err != nil || len(raw) > 32768 {
		return ErrInvalid
	}
	for key, value := range e {
		if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return ErrInvalid
		}
		valid := false
		switch key {
		case "xPaddingBytes":
			valid = validRange(value, 1, 65536)
		case "uplinkChunkSize":
			valid = validRange(value, 64, 1048576)
		case "scMaxEachPostBytes":
			valid = validRange(value, 1, 16777216)
		case "scStreamUpServerSecs":
			valid = validRange(value, 1, 3600)
		case "scMaxBufferedPosts":
			valid = integer(value, 1, 1024)
		case "serverMaxHeaderBytes":
			valid = integer(value, 1024, 1048576)
		case "xPaddingObfsMode", "noSSEHeader":
			var v bool
			valid = json.Unmarshal(value, &v) == nil
		case "xPaddingKey", "xPaddingHeader", "sessionKey", "seqKey", "uplinkDataKey":
			valid = token.MatchString(text(value))
		case "xPaddingPlacement":
			valid = in(text(value), "queryInHeader", "query", "header", "cookie")
		case "xPaddingMethod":
			valid = in(text(value), "repeat-x", "tokenish")
		case "sessionPlacement", "seqPlacement":
			valid = in(text(value), "path", "query", "header", "cookie")
		case "uplinkDataPlacement":
			v := text(value)
			valid = in(v, "auto", "body", "header", "cookie") && (!(v == "header" || v == "cookie") || mode == "packet-up")
		case "uplinkHTTPMethod":
			v := text(value)
			valid = len(v) > 0 && len(v) <= 16 && strings.Trim(v, "ABCDEFGHIJKLMNOPQRSTUVWXYZ") == "" && (v != "GET" || mode == "packet-up")
		}
		if !valid {
			return ErrInvalid
		}
	}
	return nil
}
func (e Extra) ValidatedCopy(mode string) (Extra, error) {
	if err := e.Validate(mode); err != nil {
		return nil, err
	}
	if e == nil {
		return nil, nil
	}
	copy := make(Extra, len(e))
	for key, value := range e {
		copy[key] = bytes.Clone(value)
	}
	return copy, nil
}
