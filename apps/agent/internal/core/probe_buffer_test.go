package core

import (
	"github.com/xtls/xray-core/common/buf"
	"io"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type probeTestReader struct{}

func (probeTestReader) ReadMultiBuffer() (buf.MultiBuffer, error) {
	return buf.MultiBuffer{buf.FromBytes([]byte("123")), buf.FromBytes([]byte("456789"))}, nil
}

type probeTestWriter struct{ bytes int32 }

func (w *probeTestWriter) WriteMultiBuffer(data buf.MultiBuffer) error {
	w.bytes += data.Len()
	buf.ReleaseMulti(data)
	return nil
}
func TestXrayProbeBufferBudgets(t *testing.T) {
	var upload, download atomic.Int64
	reader := &probeBufferReader{Reader: probeTestReader{}, remaining: 4, counter: &upload}
	data, err := reader.ReadMultiBuffer()
	if data.Len() != 4 || err != io.EOF || upload.Load() != 4 {
		t.Fatal("reader exceeded diagnostic budget")
	}
	buf.ReleaseMulti(data)
	if data, err := reader.ReadMultiBuffer(); data != nil || err != io.EOF {
		t.Fatal("reader resumed after exhausted budget")
	}
	sink := &probeTestWriter{}
	writer := &probeBufferWriter{Writer: sink, remaining: 4, counter: &download}
	if err := writer.WriteMultiBuffer(buf.MultiBuffer{buf.FromBytes([]byte("1234"))}); err != nil {
		t.Fatal(err)
	}
	if err := writer.WriteMultiBuffer(buf.MultiBuffer{buf.FromBytes([]byte("overflow"))}); err != io.ErrShortWrite {
		t.Fatal("writer exceeded diagnostic budget")
	}
	if sink.bytes != 4 || download.Load() != 4 {
		t.Fatal("excess bytes reached target or accounting")
	}
}
func TestProbeBackendMustActuallySupportUserInstallation(t *testing.T) {
	runtime := &Runtime{state: "running", applied: 1, instance: &Instance{accountProxy: &accountProxyServer{}}}
	profile := probeidentity.Profile{ID: "11111111-1111-4111-8111-111111111111", Username: "probe_" + strings.Repeat("a", 32), Password: strings.Repeat("b", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
	if runtime.InstallProbe(1, profile) == nil {
		t.Fatal("unimplemented diagnostic authentication reported success")
	}
}
