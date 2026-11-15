import test from "node:test";
import assert from "node:assert/strict";
import {managedNodeSettingsSchema} from "@palsproxy/contracts";
const base={protocol:"mieru",transport:"tcp",listen:"127.0.0.1",port:20000,server:"example.invalid",server_port:30000};
test("managed Mieru ranges are bounded and map equal-sized intervals",()=>{
 for(const fields of [{},{listen_port_end:20000},{listen_port_end:20063,server_port_end:30063}]) assert.ok(managedNodeSettingsSchema.safeParse({...base,...fields}).success);
 for(const fields of [{listen_port_end:20064,server_port_end:30064},{listen_port_end:19999},{listen_port_end:20001},{server_port_end:30001},{listen_port_end:null},{server_port_end:65536}]) assert.equal(managedNodeSettingsSchema.safeParse({...base,...fields}).success,false);
 assert.equal(managedNodeSettingsSchema.safeParse({...base,protocol:"shadowsocks",cipher:"aes-128-gcm",transport:undefined,listen_port_end:20001,server_port_end:30001}).success,false);
});
