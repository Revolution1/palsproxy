package certrequest

import (
	"strings"
	"testing"
)

func TestPublicRequestRejectsTamperingAndPEMGarbage(t *testing.T) {
	dir, intent := fixture(t)
	s, err := Open(dir, "https://panel.invalid", intent.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	input, err := s.Prepare(intent)
	if err != nil {
		t.Fatal(err)
	}
	if err = ValidatePublic(input); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Public){
		func(p *Public) { p.SHA256 = strings.Repeat("0", 64) },
		func(p *Public) { p.ServerName = "other.example.invalid" },
		func(p *Public) { p.CSR = "garbage\n" + p.CSR },
		func(p *Public) { p.CSR += "garbage" },
		func(p *Public) { p.CSR += p.CSR },
	} {
		bad := input
		change(&bad)
		if ValidatePublic(bad) == nil {
			t.Fatal("accepted mismatched public request")
		}
	}
}
