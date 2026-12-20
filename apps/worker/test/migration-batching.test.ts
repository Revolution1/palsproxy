import { testDatabase } from "./fixtures/d1.ts";
import { createTestWorker } from "./fixtures/miniflare.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {migrationStatements} from './fixtures/migration-statements.ts';

test('file-batched initialization preserves the sequential migration schema and seeded settings',async t=>{
 const runtime=createTestWorker({modules:true,script:'export default {fetch(){return new Response("fixture")}}',compatibilityDate:'2026-08-06',d1Databases:{SEQUENTIAL:'sequential'}});
 t.after(()=>runtime.dispose());
 const sequential=await runtime.getD1Database('SEQUENTIAL');
 const { db: batched } = await testDatabase(t);
 const directory=new URL('../../../packages/database/migrations/',import.meta.url);
 for(const file of (await readdir(directory)).filter(file=>file.endsWith('.sql')).sort()){
  const statements=migrationStatements(await readFile(new URL(file,directory),'utf8'));
  for(const statement of statements)await sequential.prepare(statement).run();
 }
 const schema="SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name";
 assert.deepEqual((await batched.prepare(schema).all()).results,(await sequential.prepare(schema).all()).results);
 for(const table of ['usage_policy','access_policy']){
  assert.deepEqual((await batched.prepare('SELECT * FROM '+table).all()).results,(await sequential.prepare('SELECT * FROM '+table).all()).results);
 }
 assert.deepEqual((await batched.prepare('PRAGMA foreign_key_check').all()).results,[]);
 assert.equal(await batched.prepare('PRAGMA foreign_keys').first('foreign_keys'),1);
 await batched.prepare('CREATE TABLE isolated_fixture (id INTEGER PRIMARY KEY)').run();
 const { db: other } = await testDatabase(t);
 assert.deepEqual((await other.prepare(schema).all()).results,(await sequential.prepare(schema).all()).results);
});
