import test from 'node:test';
import assert from 'node:assert/strict';
import {manualNodeSchema} from '@palsproxy/contracts';
import {sourceIdentities} from '../src/services/source-identities.ts';

test('Mieru account budgets span transport and port ranges while separating usernames',async()=>{
 const base={name:'Mieru',protocol:'mieru',server:'NODE.example.invalid',port:20000,username:'user-one',password:'private-password',transport:'tcp'};
 const key='a'.repeat(64),owner=crypto.randomUUID();
 const identity=await sourceIdentities(key,owner,[manualNodeSchema.parse(base)]);
 const range=await sourceIdentities(key,owner,[manualNodeSchema.parse({...base,server:'node.example.invalid',port:30000,port_range:'30000-40000',transport:'udp'})]);
 assert.deepEqual(identity,range);
 assert.notDeepEqual(identity,await sourceIdentities(key,owner,[manualNodeSchema.parse({...base,username:'user-two'})]));
});
