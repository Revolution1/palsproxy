// Export the descriptor subset from the pinned upstream module; no hand-coded wire parser.
package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/types/descriptorpb"
	"os"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--vectors" {
		exportVectors()
		return
	}
	source := protodesc.ToFileDescriptorProto(pb.File_appctl_proto_base_proto)
	selected := map[string]bool{"TrafficPattern": true, "TCPFragment": true, "NoncePattern": true, "PaddingPattern": true, "LowEntropyPattern": true}
	out := &descriptorpb.FileDescriptorProto{Name: proto.String("palsproxy/mieru_traffic_pattern.proto"), Package: source.Package, Syntax: source.Syntax}
	enums := map[string]bool{}
	for _, m := range source.MessageType {
		if selected[m.GetName()] {
			out.MessageType = append(out.MessageType, m)
			for _, f := range m.Field {
				if f.GetType() == descriptorpb.FieldDescriptorProto_TYPE_ENUM {
					enums[f.GetTypeName()] = true
				}
			}
		}
	}
	names := map[string][]string{}
	for _, e := range source.EnumType {
		if enums["."+source.GetPackage()+"."+e.GetName()] {
			out.EnumType = append(out.EnumType, e)
			for _, v := range e.Value {
				names[e.GetName()] = append(names[e.GetName()], v.GetName())
			}
		}
	}
	data, err := proto.Marshal(out)
	if err != nil {
		panic(err)
	}
	enumJSON, _ := json.Marshal(names)
	fmt.Println("// Generated from Mieru v3.39.0; original GPL-3.0-or-later license retained beside this file.")
	fmt.Println("// Regenerate: cd apps/agent && go run ./tools/export-mieru-pattern")
	fmt.Println("import {fileDesc,messageDesc} from '@bufbuild/protobuf/codegenv2';")
	fmt.Printf("const file=fileDesc(%q);\n", base64.StdEncoding.EncodeToString(data))
	fmt.Println("export const mieruPatternDescriptor=messageDesc(file,0);")
	fmt.Printf("export const mieruPatternEnums=%s as const;\n", enumJSON)
}
