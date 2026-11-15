import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { accessPolicySchema } from "@palsproxy/contracts";
import { AuthService } from "../src/services/auth.ts";
import { AuthRepository } from "../src/repositories/auth.ts";
import { digest } from "../src/services/setup.ts";
test("access policy updates enforce invitation, lifetime, owner and lockout boundaries", async (t) => {
  const f = await circleFixture(t);
  for (const who of ["owner", "alice"]) {
    const r = await f.request("/auth/password", who, "POST", {
      password: "Test-Access-Password-123!",
    });
    assert.equal(r.status, 200);
  }
  const get = async () =>
    accessPolicySchema.parse(
      await (await f.request("/admin/access", "owner")).json(),
    );
  const original = await get();
  const { revision, member_count, environment, ...input } = original;
  assert.equal(input.session_days, 7);
  assert.equal(input.invitation_days, 3);
  assert.equal((await f.request("/admin/access", "alice")).status, 403);
  assert.equal(
    (
      await f.request("/admin/access", "admin", "PATCH", input, {
        "If-Match": '"' + revision + '"',
      })
    ).status,
    403,
  );
  const save = async (value: typeof input, rev: number) =>
    f.request("/admin/access", "owner", "PATCH", value, {
      "If-Match": '"' + rev + '"',
    });
  assert.equal(
    (
      await save(
        { ...input, password_allowed: false, github_allowed: false },
        revision,
      )
    ).status,
    409,
  );
  const response = await save(
    {
      ...input,
      session_days: 1,
      key_days: 2,
      invitation_days: 5,
      member_invitations: true,
    },
    revision,
  );
  assert.equal(response.status, 200, await response.text());
  const current = await get();
  assert.equal(current.revision, revision + 1);
  assert.equal((await save(input, revision)).status, 409);
  const invitation = await f.request("/invitations", "alice", "POST", {});
  assert.equal(invitation.status, 201);
  const created = await invitation.json();
  assert.ok(
    Math.abs(created.expires_at - Math.floor(Date.now() / 1000) - 5 * 86400) <
      5,
  );
  const auth = await AuthService.create(f.env);
  const token = await auth.issue(f.ids.alice, "password", 1);
  const session = await new AuthRepository(f.db).session(
    await digest(token),
    Math.floor(Date.now() / 1000),
  );
  assert.equal(session!.expires_at - session!.created_at, 86400);
  const tooLong = await f.request("/api-keys", "alice", "POST", {
    name: "Too long",
    scopes: ["members:read"],
    resource_policy: {
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 3,
  });
  assert.notEqual(tooLong.status, 201);
  assert.equal(
    (await save({ ...input, invitations_enabled: false }, current.revision))
      .status,
    200,
  );
  assert.equal(
    (await f.request("/invitations", "owner", "POST", {})).status,
    403,
  );
  const preview = await auth.inspectInvitation(created.url.split("invite=")[1]);
  assert.equal(preview.status, "unavailable");
  const row = await f.db
    .prepare("SELECT expires_at FROM invitations WHERE id=?")
    .bind(created.id)
    .first<{ expires_at: number }>();
  assert.equal(row!.expires_at, created.expires_at);
});

test('last member slot is atomic and disabled login sessions cannot revive',async t=>{
 const f=await circleFixture(t);
 await f.request('/auth/password','owner','POST',{password:'Test-Access-Password-123!'});
 const policy=accessPolicySchema.parse(await(await f.request('/admin/access','owner')).json());
 const {revision,member_count,environment,...input}=policy;
 const invites=[];for(let i=0;i<2;i++)invites.push(await(await f.request('/invitations','owner','POST',{})).json());
 assert.equal((await f.request('/admin/access','owner','PATCH',{...input,member_limit:member_count+1},{'If-Match':'"'+revision+'"'})).status,200);
 const repo=new AuthRepository(f.db);const auth=await AuthService.create(f.env);
 const outcomes=await Promise.allSettled(invites.map(async(invite,i)=>repo.bindGithub({state_hash:'unused',verifier_hash:'unused',invitation_hash:await digest(invite.url.split('invite=')[1]),bootstrap_member_id:null,policy_epoch:auth.policy.github_epoch,expires_at:Math.floor(Date.now()/1000)+60},'provider-'+i,'new-'+i+'@example.invalid','New '+i,Math.floor(Date.now()/1000))));
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 const counts=await f.db.prepare('SELECT COUNT(*) AS n FROM members').first<{n:number}>();assert.equal(counts!.n,member_count+1);
 const consumed=await f.db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE consumed_at IS NOT NULL').first<{n:number}>();assert.equal(consumed!.n,1);
 const key=await f.createKey('owner',['site:manage']);
 const now=accessPolicySchema.parse(await(await f.request('/admin/access','owner')).json());
 const {revision:rev,member_count:count,environment:env,...current}=now;
 assert.equal((await f.request('/admin/access','owner','PATCH',{...current,github_allowed:false},{'If-Match':'"'+rev+'"'})).status,409);
 assert.equal((await f.request('/admin/access',key.token,'PATCH',{...current,github_allowed:false},{'If-Match':'"'+rev+'"'})).status,200);
 assert.equal((await f.request('/admin/access','owner')).status,401);
 assert.equal((await f.request('/admin/access',key.token,'PATCH',current,{'If-Match':'"'+(rev+1)+'"'})).status,200);
 assert.equal((await f.request('/admin/access','owner')).status,401);
});

test('member invitation keys remain scoped to their creator and policy revocation blocks reuse',async t=>{
 const f=await circleFixture(t);await f.request('/auth/password','owner','POST',{password:'Test-Access-Password-123!'});
 const p=accessPolicySchema.parse(await(await f.request('/admin/access','owner')).json());const {revision,member_count,environment,...input}=p;
 await f.request('/admin/access','owner','PATCH',{...input,member_invitations:true},{'If-Match':'"'+revision+'"'});
 const key=await f.createKey('alice',['invitations:read','invitations:write']);
 const response=await f.request('/invitations',key.token,'POST',{});assert.equal(response.status,201);const own=await response.json();
 const other=await(await f.request('/invitations','bob','POST',{})).json();
 const rows=await(await f.request('/invitations',key.token)).json();assert.deepEqual(rows.items.map((r:{id:string})=>r.id),[own.id]);
 assert.notEqual((await f.request('/invitations/'+other.id+'/revoke',key.token,'POST',{})).status,200);
 await f.request('/admin/access','owner','PATCH',input,{'If-Match':'"'+(revision+1)+'"'});
 assert.equal((await f.request('/invitations',key.token,'POST',{})).status,403);
 assert.equal((await f.request('/invitations/'+own.id+'/revoke',key.token,'POST',{})).status,200);
 const auth=await AuthService.create(f.env);assert.equal((await auth.inspectInvitation(own.url.split('invite=')[1])).status,'unavailable');
});
