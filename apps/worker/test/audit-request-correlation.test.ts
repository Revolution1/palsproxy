import test from 'node:test';
import assert from 'node:assert/strict';
import {circleFixture} from './fixtures/circle.ts';
test('auth and session audit records use server request IDs and retain the original on replay', async t=>{
 const f=await circleFixture(t);
 const password=await f.request('/auth/password','alice','POST',{password:'synthetic-audit-password-12345'},{'X-Request-Id':'untrusted-client-value'});
 assert.equal(password.status,200);
 const requestId=password.headers.get('X-Request-Id');assert.ok(requestId);assert.notEqual(requestId,'untrusted-client-value');
 const row=await f.db.prepare("SELECT request_id FROM audit_events WHERE actor_id=? AND action='auth.password_changed'").bind(f.ids.alice).first();assert.equal(row?.request_id,requestId);
 const headers={'Idempotency-Key':crypto.randomUUID()};
 const first=await f.request('/auth/sessions/revoke-others','alice','POST',{},headers);assert.equal(first.status,200);
 const replay=await f.request('/auth/sessions/revoke-others','alice','POST',{},headers);assert.equal(replay.status,200);
 assert.notEqual(first.headers.get('X-Request-Id'),replay.headers.get('X-Request-Id'));
 const events=await f.db.prepare("SELECT request_id FROM audit_events WHERE actor_id=? AND action='sessions.revoke_others'").bind(f.ids.alice).all();assert.equal(events.results.length,1);assert.equal(events.results[0].request_id,first.headers.get('X-Request-Id'));
});
