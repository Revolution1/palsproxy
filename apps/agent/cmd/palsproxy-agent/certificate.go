package main

import (
	"crypto/x509"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"palsproxy/agent/internal/control"
	"time"
)

// Follow certificate symlinks so external certificate managers can rotate files.
// Bound reads and reject non-regular files before reading their contents.
func readCertificateFile(path string, limit int64) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("certificate input must be a readable regular file")
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, errors.New("unable to open certificate input")
	}
	defer file.Close()
	info, err = file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("invalid certificate input file")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || len(data) == 0 || int64(len(data)) > limit {
		return nil, errors.New("certificate input is empty, unreadable or oversized")
	}
	return data, nil
}

func checkCertificate(args []string, output io.Writer) error {
	flags := flag.NewFlagSet("check-certificate", flag.ContinueOnError)
	flags.SetOutput(output)
	certPath := flags.String("cert", "", "External PEM certificate chain")
	keyPath := flags.String("key", "", "External PEM private key")
	name := flags.String("server-name", "", "Expected TLS server name")
	caPath := flags.String("ca", "", "Explicit private CA bundle; otherwise use system roots")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *certPath == "" || *keyPath == "" || *name == "" {
		return errors.New("provide --cert, --key and --server-name without extra arguments")
	}
	cert, err := readCertificateFile(*certPath, 1024*1024)
	if err != nil {
		return err
	}
	key, err := readCertificateFile(*keyPath, 64*1024)
	if err != nil {
		return err
	}
	var roots *x509.CertPool
	if *caPath != "" {
		ca, err := readCertificateFile(*caPath, 1024*1024)
		if err != nil {
			return err
		}
		roots = x509.NewCertPool()
		if !roots.AppendCertsFromPEM(ca) {
			return errors.New("invalid private CA bundle")
		}
	}
	pair, err := control.ValidateCertificate(cert, key, *name, roots, time.Now())
	if err != nil {
		return err
	}
	fmt.Fprintf(output, "Certificate valid; expires %s. No proxy was started.\n", pair.Leaf.NotAfter.UTC().Format(time.RFC3339))
	return nil
}
