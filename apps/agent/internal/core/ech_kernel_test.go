package core

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"encoding/json"
	"github.com/google/uuid"
	"golang.org/x/crypto/cryptobyte"
	"palsproxy/agent/internal/echconfig"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
)

// Isolated RFC ECH fixture, not a product key generator. Production handshakes
// and key parsing below are performed by the retained Xray and Go TLS libraries.
func kernelECHFixture(t *testing.T) (string, []byte) {
	t.Helper()
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	var config cryptobyte.Builder
	config.AddUint16(0xfe0d)
	config.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) {
		b.AddUint8(1)
		b.AddUint16(0x20)
		b.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(key.PublicKey().Bytes()) })
		b.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddUint16(1); b.AddUint16(1) })
		b.AddUint8(0)
		name := []byte("public.example.test")
		b.AddUint8(uint8(len(name)))
		b.AddBytes(name)
		b.AddUint16(0)
	})
	raw, err := config.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	var keys, list cryptobyte.Builder
	keys.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(key.Bytes()) })
	keys.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(raw) })
	list.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(raw) })
	private, err := keys.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	public, err := list.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(private), public
}

func TestECHKernelEncryptedHandshakeAndProxy(t *testing.T) {
	fixture := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	fixture.Close()
	certificate := fixture.TLS.Certificates[0]
	private, err := x509.MarshalPKCS8PrivateKey(certificate.PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Certificate[0]})
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(cert)
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			conn, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { defer conn.Close(); io.Copy(conn, conn) }()
		}
	}()
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			reservation, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reservation.Addr().(*net.TCPAddr).Port)
			reservation.Close()
			input := TLSNode{ServerName: "example.com", Certificate: cert, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots}
			stream, err := tlsStream(input)
			if err != nil {
				t.Fatal(err)
			}
			keys, public := kernelECHFixture(t)
			if path := os.Getenv("PALSPROXY_ECH_TEST_MATERIAL"); path != "" {
				data, err := os.ReadFile(path)
				if err != nil || len(data) > 8192 {
					t.Fatal("ECH fixture unavailable")
				}
				var material struct {
					Keys   string `json:"ech_server_keys"`
					Public string `json:"ech_config_list"`
				}
				if json.Unmarshal(data, &material) != nil {
					t.Fatal("invalid ECH fixture")
				}
				keys = material.Keys
				public, err = base64.StdEncoding.Strict().DecodeString(material.Public)
				if err != nil {
					t.Fatal("invalid ECH public fixture")
				}
			}
			input.ECHServerKeys = keys
			invalidRaw, _ := base64.StdEncoding.DecodeString(keys)
			invalidRaw[5] ^= 0x40
			for _, bad := range []string{"secret-sentinel", keys + "\n", base64.StdEncoding.EncodeToString(invalidRaw)} {
				if _, err := echconfig.PublicList(bad); err == nil || strings.Contains(err.Error(), bad) {
					t.Fatal("invalid ECH keys were accepted or exposed")
				}
			}
			noTLS := input
			noTLS.DisableTLS = true
			if _, err := startTLSNodeSettings(noTLS, protocol, map[string]any{}); err == nil {
				t.Fatal("ECH without TLS accepted")
			}
			reality := input
			reality.Reality = &Reality{}
			if _, err := startTLSNodeSettings(reality, protocol, map[string]any{}); err == nil {
				t.Fatal("ECH with Reality accepted")
			}

			machineID := uuid.NewString()
			memberPassword := strings.Repeat("b", 64)
			if protocol != "trojan" {
				memberPassword = probeidentity.UUID(memberPassword)
			}
			snapshot := nodeconfig.Snapshot{MachineID: machineID, Revision: 1, Nodes: []nodeconfig.Node{{ID: uuid.NewString(), MachineID: machineID, Revision: 1, ECHServerKeys: keys, ECHConfigList: base64.StdEncoding.EncodeToString(public), Settings: nodeconfig.Settings{Protocol: protocol, Listen: "127.0.0.1", Port: port, Server: "node.example.test", ServerPort: port, ServerName: "example.com", CertificateRef: "main", ECH: &echconfig.Options{PublicName: "public.example.test"}}, Members: []nodeconfig.Member{{ID: uuid.NewString(), Password: memberPassword}}}}}
			payload, _ := json.Marshal(snapshot)
			if _, err := nodeconfig.Parse(payload, machineID); err != nil {
				t.Fatal("ECH private snapshot", err)
			}
			snapshot.Nodes[0].Settings.ECH.PublicName = "wrong.example.test"
			payload, _ = json.Marshal(snapshot)
			if _, err := nodeconfig.Parse(payload, machineID); err == nil {
				t.Fatal("mismatched ECH public name accepted")
			}
			snapshot.Nodes[0].Settings.ECH.PublicName = "public.example.test"

			derived, err := echconfig.PublicList(keys)
			if err != nil || derived != base64.StdEncoding.EncodeToString(public) {
				t.Fatal("ECH public/private binding", err)
			}
			stream, err = tlsStream(input)
			if err != nil {
				t.Fatal(err)
			}
			secret := strings.Repeat("a", 64)
			user := map[string]any{"email": "alice", "password": secret}
			if protocol != "trojan" {
				secret = probeidentity.UUID(secret)
				user = map[string]any{"email": "alice", "id": secret}
				if protocol == "vless" {
					user["flow"] = ""
				}
			}
			settings := map[string]any{"clients": []any{user}}
			if protocol == "vless" {
				settings["decryption"] = "none"
			}
			server, err := startNodeSettings("127.0.0.1", port, protocol, settings, stream)
			if err != nil {
				t.Fatal(err)
			}
			defer server.Close()
			address := net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port)))
			// Explicit ECHAccepted proves encryption was negotiated, rather than plain TLS fallback.
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			defer cancel()
			raw, err := (&net.Dialer{}).DialContext(ctx, "tcp", address)
			if err != nil {
				t.Fatal(err)
			}
			encrypted := tls.Client(raw, &tls.Config{MinVersion: tls.VersionTLS13, ServerName: "example.com", RootCAs: roots, EncryptedClientHelloConfigList: public})
			if err = encrypted.HandshakeContext(ctx); err != nil {
				raw.Close()
				t.Fatal("ECH handshake", err)
			}
			if !encrypted.ConnectionState().ECHAccepted {
				t.Fatal("ECH fell back to ordinary TLS")
			}
			encrypted.Close()
			// A different ECH configuration must fail, never silently retry clear SNI.
			_, wrongPublic := kernelECHFixture(t)
			wrongRaw, err := (&net.Dialer{}).DialContext(ctx, "tcp", address)
			if err != nil {
				t.Fatal(err)
			}
			wrongTLS := tls.Client(wrongRaw, &tls.Config{MinVersion: tls.VersionTLS13, ServerName: "example.com", RootCAs: roots, EncryptedClientHelloConfigList: wrongPublic})
			wrongErr := wrongTLS.HandshakeContext(ctx)
			if wrongErr == nil || wrongTLS.ConnectionState().ECHAccepted {
				wrongTLS.Close()
				t.Fatal("wrong ECH configuration accepted")
			}
			wrongTLS.Close()

			for _, security := range []string{"none", "reality"} {
				bad := snapshot.Nodes[0].Settings
				bad.Security = security
				if client, err := NewDiagnosticClient(DiagnosticConnection{Settings: bad, ECHConfigList: base64.StdEncoding.EncodeToString(public)}, "127.0.0.1", port, secret, cert); err == nil {
					client.Close()
					t.Fatal("diagnostic client ignored ECH in incompatible security mode")
				}
			}
			client, err := NewDiagnosticClient(DiagnosticConnection{Settings: snapshot.Nodes[0].Settings, ECHConfigList: base64.StdEncoding.EncodeToString(public)}, "127.0.0.1", port, secret, cert)
			if err != nil {
				t.Fatal(err)
			}
			defer client.Close()
			conn, err := client.DialContext(ctx, "tcp", echo.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			defer conn.Close()
			conn.SetDeadline(time.Now().Add(3 * time.Second))
			if _, err = conn.Write([]byte("encrypted")); err != nil {
				t.Fatal(err)
			}
			data := make([]byte, 9)
			if _, err = io.ReadFull(conn, data); err != nil || string(data) != "encrypted" {
				t.Fatal("ECH proxy transfer", err)
			}
		})
	}
}
