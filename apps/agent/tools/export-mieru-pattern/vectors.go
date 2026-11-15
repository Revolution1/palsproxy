package main

import (
	"encoding/json"
	"github.com/enfein/mieru/v3/apis/trafficpattern"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	"google.golang.org/protobuf/proto"
	"os"
	"sort"
)

func exportVectors() {
	patterns := map[string]*pb.TrafficPattern{
		"seed": {Seed: proto.Int32(142)}, "negative seed": {Seed: proto.Int32(-1)},
		"all fields":     {Seed: proto.Int32(9), UnlockAll: proto.Bool(true), TcpFragment: &pb.TCPFragment{Enable: proto.Bool(true), MaxSleepMs: proto.Int32(10)}, Nonce: &pb.NoncePattern{Type: pb.NonceType(0).Enum(), ApplyToAllUDPPacket: proto.Bool(true), MinLen: proto.Int32(1), MaxLen: proto.Int32(12), CustomHexStrings: []string{"deadbeef", ""}}, Padding: &pb.PaddingPattern{MaxMiddlePaddingLen: proto.Int32(255), MaxEndPaddingLen: proto.Int32(0)}, LowEntropy: &pb.LowEntropyPattern{Mode: pb.LowEntropyMode(0).Enum(), MaskRotation: pb.LowEntropyMaskRotation(0).Enum()}},
		"fragment bound": {TcpFragment: &pb.TCPFragment{MaxSleepMs: proto.Int32(101)}}, "nonce bound": {Nonce: &pb.NoncePattern{MinLen: proto.Int32(13)}}, "nonce order": {Nonce: &pb.NoncePattern{MinLen: proto.Int32(5), MaxLen: proto.Int32(2)}}, "nonce hex": {Nonce: &pb.NoncePattern{CustomHexStrings: []string{"x"}}}, "padding bound": {Padding: &pb.PaddingPattern{MaxEndPaddingLen: proto.Int32(256)}}, "entropy enum": {LowEntropy: &pb.LowEntropyPattern{Mode: pb.LowEntropyMode(999).Enum()}},
	}
	type vector struct {
		Name    string `json:"name"`
		Encoded string `json:"encoded"`
		Valid   bool   `json:"valid"`
	}
	values := []vector{}
	for name, p := range patterns {
		values = append(values, vector{name, trafficpattern.Encode(p), trafficpattern.Validate(p) == nil})
	}
	sort.Slice(values, func(i, j int) bool { return values[i].Name < values[j].Name })
	_ = json.NewEncoder(os.Stdout).Encode(values)
}
