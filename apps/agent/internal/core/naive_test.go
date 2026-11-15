package core

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/sagernet/quic-go/http3"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/common/uot"
	"golang.org/x/net/http2"
	codec "palsproxy/naivecodec"
)

type naiveTestFlush struct{}

func (naiveTestFlush) Flush() {}

func TestNaiveTLSMembersAndRevocation(t *testing.T) {
	certificateServer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	certificate := certificateServer.TLS.Certificates[0]
	certificateServer.Close()
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Certificate[0]})
	private, err := x509.MarshalPKCS8PrivateKey(certificate.PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(certPEM)
	directory := t.TempDir()
	if err := os.Chmod(directory, 0700); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"cert.pem": certPEM, "ca.pem": certPEM, "key.pem": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})} {
		if err := os.WriteFile(filepath.Join(directory, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	store, err := control.OpenCertificateStore(directory, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "ca.pem"}})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for _, version := range []string{"http1", "http2", "http3", "http1-uot", "http2-uot", "http3-uot"} {
		t.Run(version, func(t *testing.T) {
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(listener.Addr().(*net.TCPAddr).Port)
			listener.Close()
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
					go func() { defer conn.Close(); conn.SetDeadline(time.Now().Add(15 * time.Second)); io.Copy(conn, conn) }()
				}
			}()
			accounts := []ProxyAccount{{ID: uuid.NewString(), Username: "opaque-naive-alice", Password: strings.Repeat("a", 64)}, {ID: uuid.NewString(), Username: "opaque-naive-bob", Password: strings.Repeat("b", 64)}}
			input := Naive{Transport: TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "127.0.0.1", Certificate: certPEM, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots}, Accounts: accounts}
			machineID, nodeID := uuid.NewString(), uuid.NewString()
			runtime := NewFleet(machineID, store)
			input.HTTP3 = strings.HasPrefix(version, "http3")
			input.UDPOverTCP = strings.HasSuffix(version, "-uot")
			if input.HTTP3 {
				address := net.JoinHostPort("127.0.0.1", fmt.Sprint(port))
				occupied, err := net.ListenPacket("udp", address)
				if err != nil {
					t.Fatal(err)
				}
				instance, err := StartNaive(input)
				if err == nil {
					instance.Close()
					t.Fatal("occupied HTTP/3 port was accepted")
				}
				occupied.Close()
				released, err := net.Listen("tcp", address)
				if err != nil {
					t.Fatal("failed start retained TCP listener", err)
				}
				released.Close()
			}
			apply := func(revision uint64, value Naive) error {
				members := make([]nodeconfig.Member, len(value.Accounts))
				for i, account := range value.Accounts {
					members[i] = nodeconfig.Member{ID: account.ID, Username: account.Username, Password: account.Password}
				}
				return runtime.Apply(nodeconfig.Snapshot{MachineID: machineID, Revision: revision, Nodes: []nodeconfig.Node{{ID: nodeID, MachineID: machineID, Revision: revision, Settings: nodeconfig.Settings{Protocol: "naive", QUIC: value.HTTP3, UDPOverTCP: value.UDPOverTCP, Listen: value.Transport.Listen, Port: value.Transport.Port, Server: "127.0.0.1", ServerPort: value.Transport.Port, ServerName: value.Transport.ServerName, CertificateRef: "main"}, Members: members}}})
			}
			sample := func() (Usage, error) { values, err := runtime.Samples(); return values[nodeID], err }
			if err := apply(1, input); err != nil {
				t.Fatal(err)
			}
			defer runtime.Close()
			if len(runtime.AppliedCertificates()) != 1 {
				t.Fatal("missing applied certificate metadata")
			}
			address := net.JoinHostPort("127.0.0.1", fmt.Sprint(port))
			tlsConfig := &tls.Config{RootCAs: roots, ServerName: input.Transport.ServerName, MinVersion: tls.VersionTLS12}
			newClient := func() (http.RoundTripper, func()) {
				if strings.HasPrefix(version, "http3") {
					transport := &http3.Transport{TLSClientConfig: tlsConfig}
					return transport, func() { transport.Close() }
				}
				transport := &http2.Transport{TLSClientConfig: tlsConfig}
				return transport, transport.CloseIdleConnections
			}
			client, closeClient := newClient()
			defer func() { closeClient() }()
			dial := func(account ProxyAccount, padding bool, destinations ...string) (net.Conn, int, func(), error) {
				destination := echo.Addr().String()
				if len(destinations) > 0 {
					destination = destinations[0]
				}
				authorization := "Basic " + base64.StdEncoding.EncodeToString([]byte(account.Username+":"+account.Password))
				if strings.HasPrefix(version, "http1") {
					conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 3 * time.Second}, "tcp", address, tlsConfig)
					if err != nil {
						return nil, 0, func() {}, err
					}
					conn.SetDeadline(time.Now().Add(5 * time.Second))
					header := ""
					if padding {
						header = "Padding: " + codec.PaddingHeader() + "\r\n"
					}
					_, err = fmt.Fprintf(conn, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: %s\r\nX-Forwarded-For: 203.0.113.7\r\n%s\r\n", destination, destination, authorization, header)
					if err != nil {
						conn.Close()
						return nil, 0, func() {}, err
					}
					reader := bufio.NewReader(conn)
					response, err := http.ReadResponse(reader, &http.Request{Method: "CONNECT"})
					if err != nil {
						conn.Close()
						return nil, 0, func() {}, err
					}
					return codec.NewConn(&socksBufferedConn{Conn: conn, reader: reader}), response.StatusCode, func() { conn.Close() }, nil
				}
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				reader, writer := io.Pipe()
				request, err := http.NewRequestWithContext(ctx, "CONNECT", "https://"+address, reader)
				if err != nil {
					cancel()
					reader.Close()
					writer.Close()
					return nil, 0, func() {}, err
				}
				request.Host = destination
				request.Header.Set("Proxy-Authorization", authorization)
				request.Header.Set("X-Forwarded-For", "203.0.113.7")
				if padding {
					request.Header.Set("Padding", codec.PaddingHeader())
				}
				response, err := client.RoundTrip(request)
				if err != nil {
					cancel()
					reader.Close()
					writer.Close()
					return nil, 0, func() {}, err
				}
				conn := codec.NewHTTP2Conn(response.Body, writer, naiveTestFlush{}, echo.Addr())
				return conn, response.StatusCode, func() { cancel(); conn.Close(); reader.Close(); writer.Close() }, nil
			}
			udpEcho, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer udpEcho.Close()
			go func() {
				data := make([]byte, 65535)
				for {
					n, peer, err := udpEcho.ReadFrom(data)
					if err != nil {
						return
					}
					_, _ = udpEcho.WriteTo(data[:n], peer)
				}
			}()
			for index, account := range accounts {
				conn, status, close, err := dial(account, true)
				if err != nil || status != 200 {
					t.Fatal("authenticated request rejected", status, err)
				}
				payload := bytes.Repeat([]byte{byte(index + 1)}, (index+1)*512)
				for range 10 {
					if _, err := conn.Write(payload); err != nil {
						close()
						t.Fatal(err)
					}
					result := make([]byte, len(payload))
					if _, err := io.ReadFull(conn, result); err != nil || !bytes.Equal(result, payload) {
						close()
						t.Fatal("padded stream changed", err)
					}
				}
				close()
			}
			for _, account := range accounts {
				stream, status, closeStream, err := dial(account, true, uot.RequestDestination(2).String())
				if !input.UDPOverTCP {
					if err != nil || status != 400 {
						t.Fatal("disabled UDP accepted", status, err)
					}
					closeStream()
					continue
				}
				if err != nil || status != 200 {
					t.Fatal("UDP request rejected", status, err)
				}
				packets := uot.NewLazyConn(stream, uot.Request{Destination: M.SocksaddrFromNet(udpEcho.LocalAddr())})
				payload := bytes.Repeat([]byte("u"), 8192)
				if _, err = packets.Write(payload); err != nil {
					t.Fatal(err)
				}
				result := make([]byte, len(payload))
				if _, err = io.ReadFull(packets, result); err != nil || !bytes.Equal(payload, result) {
					t.Fatal("UDP payload mismatch", err)
				}
				closeStream()
			}
			for _, negative := range []struct {
				account ProxyAccount
				padding bool
				status  int
			}{{ProxyAccount{Username: accounts[0].Username, Password: "wrong"}, true, 407}, {accounts[0], false, 400}} {
				_, status, close, err := dial(negative.account, negative.padding)
				close()
				if err != nil || status != negative.status {
					t.Fatal("invalid request admission", status, err)
				}
			}
			before, err := sample()
			if err != nil {
				t.Fatal(err)
			}
			for _, member := range before.Members {
				expected := int64(5120)
				if member.MemberID == accounts[1].ID {
					expected = 10240
				}
				if input.UDPOverTCP {
					expected += 8192
				}
				if member.UploadBytes != expected || member.DownloadBytes != expected || member.ActiveIPs != 0 {
					t.Fatal("incorrect payload accounting or forwarded IP trusted", member)
				}
			}
			held, status, closeHeld, err := dial(accounts[0], true)
			if err != nil || status != 200 {
				t.Fatal(err)
			}
			defer closeHeld()
			if _, err := held.Write([]byte{1}); err != nil {
				t.Fatal(err)
			}
			if _, err := io.ReadFull(held, make([]byte, 1)); err != nil {
				t.Fatal(err)
			}
			live, err := sample()
			if err != nil {
				t.Fatal(err)
			}
			for _, member := range live.Members {
				if member.ActiveIPs != 0 {
					t.Fatal("forwarded header affected live IP count")
				}
			}
			input.Accounts = accounts[1:]
			if err := apply(2, input); err != nil {
				t.Fatal(err)
			}
			if _, err := held.Read(make([]byte, 1)); err == nil {
				t.Fatal("revoked stream remained open")
			}
			closeHeld()
			_, status, close, err := dial(accounts[0], true)
			close()
			if err != nil || status != 407 {
				t.Fatal("revoked account admitted", status, err)
			}
			conn, status, close, err := dial(accounts[1], true)
			if err != nil || status != 200 {
				t.Fatal("remaining member rejected", status, err)
			}
			payload := []byte("still authorized")
			if _, err := conn.Write(payload); err != nil {
				close()
				t.Fatal(err)
			}
			received := make([]byte, len(payload))
			if _, err := io.ReadFull(conn, received); err != nil || !bytes.Equal(received, payload) {
				close()
				t.Fatal("remaining member transfer failed", err)
			}
			close()
			after, err := sample()
			if err != nil || after.Epoch == before.Epoch || len(after.Members) != 1 {
				t.Fatal("replacement accounting mismatch", err)
			}
			if conn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", address, &tls.Config{ServerName: input.Transport.ServerName}); err == nil {
				conn.Close()
				t.Fatal("untrusted certificate accepted")
			} else {
				var verification *tls.CertificateVerificationError
				if !errors.As(err, &verification) {
					t.Fatal("unexpected trust failure", err)
				}
			}
			input.Accounts = nil
			if err := apply(3, input); err != nil {
				t.Fatal(err)
			}
			if runtime.State().CoreState != "stopped" || len(runtime.AppliedCertificates()) != 0 {
				t.Fatal("empty audience left active state")
			}
			if input.HTTP3 {
				released, err := net.ListenPacket("udp", address)
				if err != nil {
					t.Fatal("empty audience retained HTTP/3 listener", err)
				}
				released.Close()
			}
			if conn, err := net.DialTimeout("tcp", address, time.Second); err == nil {
				conn.Close()
				t.Fatal("empty audience left listener open")
			}
			// An old pooled HTTP/2 or HTTP/3 session must not admit a member
			// while the listener and its entire audience are stopped.
			_, stoppedStatus, closeStopped, stoppedErr := dial(accounts[1], true)
			closeStopped()
			if stoppedErr == nil && stoppedStatus == http.StatusOK {
				t.Fatal("stopped audience admitted a cached client session")
			}
			// EOF/GOAWAY processing in a retired pool is asynchronous. Check
			// recovery with a fresh transport after an explicit full stop.
			closeClient()
			client, closeClient = newClient()
			input.Accounts = accounts[1:]
			if err := apply(4, input); err != nil {
				t.Fatal(err)
			}
			restored, status, closeRestored, err := dial(accounts[1], true)
			if err != nil || status != 200 {
				t.Fatal("audience restore failed", status, err)
			}
			if _, err := restored.Write(payload); err != nil {
				closeRestored()
				t.Fatal(err)
			}
			if _, err := io.ReadFull(restored, received); err != nil || !bytes.Equal(received, payload) {
				closeRestored()
				t.Fatal("restored transfer failed", err)
			}
			closeRestored()

		})
	}
}
