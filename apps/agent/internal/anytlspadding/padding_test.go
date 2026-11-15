package anytlspadding

import "testing"

func TestBoundedPaddingScheme(t *testing.T) {
	for _, scheme := range []string{"", "stop=0", "stop=8\n0=30-30\n1=100-400,c,500-1000", "stop=2\n0=65535-1"} {
		if !Valid(scheme) {
			t.Fatalf("valid scheme rejected: %q", scheme)
		}
	}
	for _, scheme := range []string{"stop=-1", "stop=129", "stop=01", "stop=2\nstop=3", "0=30-30", "stop=2\n0=999999999-999999999", "stop=2\n0=65535-65535,1-1", "stop=2\n0=0-1", "stop=2\n128=1-1", "stop=2\n0=1-1\n0=2-2", "stop=2\n0=nope"} {
		if Valid(scheme) {
			t.Fatalf("invalid scheme accepted: %q", scheme)
		}
	}
}
