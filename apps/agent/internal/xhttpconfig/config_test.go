package xhttpconfig_test

import (
	"encoding/json"
	"errors"
	"github.com/xtls/xray-core/infra/conf"
	"github.com/xtls/xray-core/transport/internet/splithttp"
	"palsproxy/agent/internal/xhttpconfig"
	"testing"
)

func fixture(t *testing.T, raw string) xhttpconfig.Extra {
	t.Helper()
	var e xhttpconfig.Extra
	if err := json.Unmarshal([]byte(raw), &e); err != nil {
		t.Fatal(err)
	}
	return e
}
func TestServerExtraUsesLockedXrayConfig(t *testing.T) {
	for _, mode := range []string{"auto", "packet-up", "stream-up", "stream-one"} {
		e := fixture(t, `{"xPaddingBytes":"200-300","xPaddingObfsMode":true,"xPaddingPlacement":"cookie","xPaddingMethod":"tokenish","sessionPlacement":"header","sessionKey":"X-Pals-Session","seqPlacement":"query","seqKey":"pals_seq","noSSEHeader":true,"scMaxEachPostBytes":2048,"scMaxBufferedPosts":20,"scStreamUpServerSecs":"10-30","serverMaxHeaderBytes":16384}`)
		if e.Validate(mode) != nil {
			t.Fatal("valid server settings rejected")
		}
		raw, _ := json.Marshal(map[string]any{"mode": mode, "host": "node.example.invalid", "path": "/extra", "extra": e})
		var input conf.SplitHTTPConfig
		if json.Unmarshal(raw, &input) != nil {
			t.Fatal("bad fixture")
		}
		built, err := input.Build()
		if err != nil {
			t.Fatal("upstream rejected server extra")
		}
		config := built.(*splithttp.Config)
		if config.XPaddingBytes.From != 200 || config.XPaddingBytes.To != 300 || !config.NoSSEHeader || config.SessionKey != "X-Pals-Session" || config.ScMaxBufferedPosts != 20 || config.ServerMaxHeaderBytes != 16384 || config.Mode != mode || config.Path != "/extra" {
			t.Fatal("extra parameters lost or replaced path/mode")
		}
	}
	e := fixture(t, `{"uplinkHTTPMethod":"GET","uplinkDataPlacement":"header","uplinkDataKey":"X-Pals-Data","uplinkChunkSize":512}`)
	if e.Validate("packet-up") != nil || e.Validate("auto") == nil || e.Validate("stream-up") == nil {
		t.Fatal("mode-specific fields not enforced")
	}
}
func TestServerExtraRejectsClientOnlyAndMalformedFields(t *testing.T) {
	for _, raw := range []string{`{"headers":{"Authorization":"synthetic-secret"}}`, `{"xmux":{"maxConnections":2}}`, `{"downloadSettings":{}}`, `{"noGRPCHeader":true}`, `{"scMinPostsIntervalMs":1}`, `{"xPaddingBytes":0}`, `{"xPaddingBytes":"300-200"}`, `{"xPaddingBytes":"0200"}`, `{"xPaddingBytes":65537}`, `{"uplinkChunkSize":63}`, `{"scMaxBufferedPosts":0}`, `{"scMaxBufferedPosts":1025}`, `{"serverMaxHeaderBytes":-1}`, `{"serverMaxHeaderBytes":1048577}`, `{"scStreamUpServerSecs":"0-10"}`, `{"sessionKey":"bad\r\nheader"}`, `{"sessionPlacement":"body"}`, `{"xPaddingObfsMode":null}`, `{"xPaddingObfsMode":"true"}`, `{"xPaddingBytes":[]}`, `{"extra":{"xPaddingBytes":200}}`} {
		if err := fixture(t, raw).Validate("packet-up"); !errors.Is(err, xhttpconfig.ErrInvalid) || err.Error() != "invalid XHTTP extra settings" {
			t.Fatal("invalid server extra accepted or error disclosed content")
		}
	}
	e := fixture(t, `{"xPaddingBytes":200}`)
	copy, err := e.ValidatedCopy("packet-up")
	if err != nil {
		t.Fatal(err)
	}
	e["xPaddingBytes"][0] = '9'
	if string(copy["xPaddingBytes"]) != "200" {
		t.Fatal("server settings retained mutable input")
	}
}
