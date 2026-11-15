package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCertificateFileBounds(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "private.pem")
	if err := os.WriteFile(path, []byte("synthetic-private-content"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := readCertificateFile(path, 4); err == nil {
		t.Fatal("accepted oversized file")
	}
	if _, err := readCertificateFile(dir, 100); err == nil {
		t.Fatal("accepted directory")
	}
	link := filepath.Join(dir, "current.pem")
	if err := os.Symlink(path, link); err != nil {
		t.Fatal(err)
	}
	if data, err := readCertificateFile(link, 100); err != nil || string(data) != "synthetic-private-content" {
		t.Fatal("rotation symlink not readable")
	}
	var output bytes.Buffer
	err := checkCertificate([]string{"--cert", path, "--key", path, "--server-name", "node.example.invalid"}, &output)
	if err == nil {
		t.Fatal("accepted invalid PEM")
	}
	if strings.Contains(err.Error()+output.String(), "synthetic-private-content") {
		t.Fatal("exposed private input")
	}
	if err := checkCertificate(nil, &output); err == nil {
		t.Fatal("accepted missing arguments")
	}
}
