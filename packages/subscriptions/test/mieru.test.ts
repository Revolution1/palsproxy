import test from 'node:test';
import assert from 'node:assert/strict';
import {parse,stringify} from 'yaml';
import {manualNodeSchema,manualNodeEditSchema,manualNodeSettingsSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';

for(const transport of ['tcp','udp'] as const) for(const ranged of [false,true]) test(`Mieru ${transport} ${ranged?'range':'port'} preserves import, edit and output`,()=>{
 const node=manualNodeSchema.parse({name:'Mieru',protocol:'mieru',server:'node.example.invalid',port:20000,username:'private-user',password:'private-password',transport,...(ranged?{port_range:'20000-20010'}:{}),multiplexing:'MULTIPLEXING_MIDDLE',handshake_mode:'HANDSHAKE_NO_WAIT'});
 const entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.equal(proxy.transport,transport.toUpperCase());
 assert.equal(proxy.username,'private-user');
 assert.equal(proxy['port-range'],ranged?'20000-20010':undefined);
 assert.equal(proxy.port,ranged?undefined:20000);
 assert.deepEqual({...parseSubscription(output).nodes[0],name:node.name},node);
 const {password,...settings}=node;
 assert(manualNodeEditSchema.safeParse(settings).success);
 assert(manualNodeSettingsSchema.safeParse(settings).success);
 const preview=renderRedactedMihomo([entry]);
 for(const value of ['private-user','private-password','node.example.invalid','20000'])assert(!preview.includes(value));
 for(const bad of [{transport:'quic'},{tls:true},{username:''},{username:'bad\nuser'},{port_range:'0-10'},{port_range:'20-10'},{port_range:'1-65536'},{port_range:'30000-30010'},{multiplexing:'unknown'}])assert(!manualNodeSchema.safeParse({...node,...bad}).success);
 for(const bad of [{transport:'quic'},{tls:true},{username:''},{'port-range':'0-10'},{'port-range':'20000-20010',port:20000},{multiplexing:'unknown'},{'traffic-pattern':'unsupported'}])assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,...bad}]})));
});
