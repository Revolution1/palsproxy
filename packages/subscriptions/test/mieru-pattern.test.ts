import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validMieruTrafficPattern} from '../../contracts/src/mieru-pattern.ts';
import {manualNodeSchema,managedNodeSettingsSchema} from '@palsproxy/contracts';

test('Mieru traffic pattern validation agrees with pinned official Go vectors',async()=>{
 const vectors: Array<{name:string;encoded:string;valid:boolean}>=JSON.parse(await readFile(new URL('./fixtures/mieru-pattern-vectors.json',import.meta.url),'utf8'));
 for(const v of vectors){assert.equal(validMieruTrafficPattern(v.encoded),v.valid,v.name);const node={name:'Mieru',protocol:'mieru',server:'node.example.invalid',port:443,username:'alice',password:'test-password',traffic_pattern:v.encoded};assert.equal(manualNodeSchema.safeParse(node).success,v.valid,v.name);const settings={protocol:'mieru',listen:'127.0.0.1',port:443,server:'node.example.invalid',server_port:443,traffic_pattern:v.encoded};assert.equal(managedNodeSettingsSchema.safeParse(settings).success,v.valid,v.name);}
 for(const invalid of ['', 'not base64', 'CI4B\n','CI4B ', 'mAYB','GgOYBgE='])assert(!validMieruTrafficPattern(invalid));
});
import {parse,stringify} from 'yaml';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
import {parseSubscription} from '../src/import.ts';
test('Mieru pattern survives Clash output/import and is removed from preview',()=>{
 const node=manualNodeSchema.parse({name:'Mieru pattern',protocol:'mieru',server:'node.example.invalid',port:443,username:'alice',password:'test-password',traffic_pattern:'CI4B'});
 const entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};const text=renderMihomo([entry]),proxy=parse(text).proxies[0];assert.equal(proxy['traffic-pattern'],'CI4B');assert.deepEqual({...parseSubscription(text).nodes[0],name:node.name},node);assert(!renderRedactedMihomo([entry]).includes('CI4B'));assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,'traffic-pattern':'GgIQZQ=='}]})));
});
