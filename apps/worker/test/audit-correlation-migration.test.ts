import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {circleFixture} from './fixtures/circle.ts';
import {migrationStatements} from './fixtures/migration-statements.ts';

test('0115 preserves history and only backfills proven task identities',async t=>{
 const f=await circleFixture(t);
 const source=await(await f.request('/sources','alice','POST',{name:'Migration',kind:'subscription_url',url:'https://private.invalid/sub'})).json();
 const id=source.remote.sync.id;
 await f.db.prepare("INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,'source.sync_failed',?,?)").bind(id,f.ids.alice,source.id,new Date().toISOString()).run();
 const unknown=crypto.randomUUID();
 await f.db.prepare("INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,'source.sync_failed',?,?)").bind(unknown,f.ids.alice,source.id,new Date().toISOString()).run();
 const before=await f.db.prepare('SELECT id,actor_id,action,resource_id,created_at,request_id FROM audit_events ORDER BY id').all();
 await f.db.prepare('ALTER TABLE audit_events DROP COLUMN task_id').run();
 await f.db.prepare('ALTER TABLE audit_events DROP COLUMN resource_revision').run();
 const migration=await readFile(new URL('../../../packages/database/migrations/0115_audit_resource_correlation.sql',import.meta.url),'utf8');
 for(const sql of migrationStatements(migration))await f.db.prepare(sql).run();
 assert.deepEqual((await f.db.prepare('SELECT id,actor_id,action,resource_id,created_at,request_id FROM audit_events ORDER BY id').all()).results,before.results);
 const rows=await f.db.prepare('SELECT id,task_id,resource_revision FROM audit_events WHERE id IN (?,?)').bind(id,unknown).all();
 assert.deepEqual(rows.results.find(row=>row.id===id),{id,task_id:id,resource_revision:null});
 assert.deepEqual(rows.results.find(row=>row.id===unknown),{id:unknown,task_id:null,resource_revision:null});
 assert.equal((await f.request('/admin/audit','owner')).status,200);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
