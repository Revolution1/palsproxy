package mierupattern

import (
	"github.com/enfein/mieru/v3/apis/trafficpattern"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	"google.golang.org/protobuf/proto"
	"strings"
	"testing"
)

func TestPatternUsesOfficialValidation(t *testing.T) {
	valid := &pb.TrafficPattern{Seed: proto.Int32(142), TcpFragment: &pb.TCPFragment{Enable: proto.Bool(true), MaxSleepMs: proto.Int32(10)}}
	encoded := trafficpattern.Encode(valid)
	got, err := Parse(encoded)
	if err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(got.Original(), valid) {
		t.Fatal("pattern changed")
	}
	for _, invalid := range []string{"not-base64", encoded + "\n", encoded + " ", strings.Repeat("A", 8196), "////", trafficpattern.Encode(&pb.TrafficPattern{TcpFragment: &pb.TCPFragment{MaxSleepMs: proto.Int32(101)}})} {
		if _, err := Parse(invalid); err == nil {
			t.Fatal("invalid traffic pattern accepted")
		}
	}
	if _, err := Parse(""); err != nil {
		t.Fatal("default configuration rejected")
	}
}
