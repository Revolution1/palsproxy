import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("parameter definitions stay with fixed asset versions and feed real script/template preview independently", async (t) => {
  const f = await circleFixture(t, {runtime:true, scriptExecution:true});
  const source = await (await f.request("/sources", "alice", "POST", {
    name:"Parameter input", kind:"manual", nodes:[{name:"Node", protocol:"ss", server:"secret.invalid", port:443, password:"synthetic-private", cipher:"aes-128-gcm"}],
  })).json();
  const inputs = [{source_id:source.id, required:true, selector:{mode:"all"}}];
  const bundle = {sdk_version:"1",target:"clash-meta",payload:{kind:"script",language:"javascript",description:"Group nodes by prefix.",
    parameterDefinitions:{prefix:{type:"string",label:"Prefix",default:"v1"},label:{type:"string",label:"Label",required:true,minLength:1,maxLength:30}},
    source:"export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:ctx.params.prefix+'-'+ctx.params.label,type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
  }};
  const upload = await f.request("/recipes", "alice", "POST", {name:"Parameterized script",bundle});
  assert.equal(upload.status,201,await upload.clone().text());
  const script = await upload.json();
  const path = `/recipes/${script.id}/versions/1/preview`;
  const invoke = (params?:unknown) => f.request(path,"alice","POST",{inputs,...(params===undefined?{}:{params})});
  for (const params of [undefined, {label:1}, {label:""}, {label:"fine",secret:"DO-NOT-ECHO"}]) {
    const bad=await invoke(params);
    assert.equal(bad.status,400);
    const text=await bad.text();
    assert(!text.includes("DO-NOT-ECHO"));
    assert.equal(JSON.parse(text).error.code,"invalid_recipe_parameters");
  }
  const good=await invoke({label:"Preview"});
  assert.equal(good.status,200);
  assert.equal((await good.json()).groups[0].name,"v1-Preview");
  const next=structuredClone(bundle);
  next.payload.description="Updated description";
  next.payload.parameterDefinitions.prefix.default="v2";
  assert.equal((await f.request(`/recipes/${script.id}/versions`,"alice","POST",next,{"If-Match":'"1"'})).status,201);
  assert.equal((await (await invoke({label:"Pinned"})).json()).groups[0].name,"v1-Pinned");
  const stored=await (await f.request(`/recipes/${script.id}/versions/1`,"alice")).json();
  assert.equal(stored.bundle.payload.parameterDefinitions.prefix.default,"v1");
  assert.equal(stored.bundle.payload.description, bundle.payload.description);
  assert.equal((await (await f.request(`/recipes/${script.id}/versions/2`, "alice")).json()).bundle.payload.description, next.payload.description);
  for (const description of ["  ", "x".repeat(2001), 123, {en:"English only"}]) {
    assert.equal((await f.request("/recipes","alice","POST",{name:"Invalid",bundle:{...bundle,payload:{...bundle.payload,description}}})).status,400);
  }
  const templateBundle={sdk_version:"1",target:"clash-meta",payload:{kind:"template",format:"json",description:"Apply client settings to script output.",
    parameterDefinitions:{port:{type:"number",label:"Port",integer:true,minimum:1,maximum:65535,default:7894},lan:{type:"boolean",label:"LAN",default:false}},
    source:JSON.stringify({schema_version:2,base:{},parameter_bindings:{"mixed-port":"port","allow-lan":"lan"},bindings:{nodes:"script.nodes",groups:"script.groups",rules:"script.rules"}}),
  }};
  const template=await (await f.request("/recipes","alice","POST",{name:"Parameterized template",bundle:templateBundle})).json();
  const body={inputs,script:{recipe_id:script.id,version:1},params:{port:7898,lan:true},script_params:{label:"Combined"}};
  const combined=await f.request(`/recipes/${template.id}/versions/1/preview`,"alice","POST",body);
  assert.equal(combined.status,200,await combined.clone().text());
  const result=await combined.json();
  assert.deepEqual(result.settings,{"mixed-port":7898,"allow-lan":true});
  assert.equal(result.groups[0].name,"v1-Combined");
  assert(!JSON.stringify(result).includes("synthetic-private"));
  assert.equal((await f.request(path,"alice","POST",{inputs,params:{label:"X"},script_params:{label:"Y"}})).status,400);
  const invalid=structuredClone(bundle);
  invalid.payload.parameterDefinitions.label.minLength=100;
  assert.equal((await f.request("/recipes","alice","POST",{name:"Invalid defaults",bundle:invalid})).status,400);
  assert.equal((await f.request(`/recipes/${template.id}/versions/1/preview`,"bob","POST",body)).status,404);
  for(const table of ["subscriptions","source_ip_issues"])
    assert.equal(await f.db.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"),0);
  const api=await (await f.request("/openapi.json")).json();
  assert.ok(api.paths["/api/v1/recipes/{id}/versions/{version}/preview"].post.requestBody);
  const variants = api.paths["/api/v1/recipes"].post.requestBody.content["application/json"].schema.properties.bundle.properties.payload.oneOf;
  for (const {properties} of variants) {
    assert.equal(properties.description.anyOf[0].maxLength, 2000);
    const definitions = properties.parameterDefinitions.additionalProperties.oneOf;
    assert.equal(definitions.length, 4);
    assert(definitions.every((field:any) => field.properties.description.anyOf[0].maxLength === 400));
  }
  const defaultBundle={...bundle,payload:{...bundle.payload,parameterDefinitions:{...bundle.payload.parameterDefinitions,label:{...bundle.payload.parameterDefinitions.label,required:false,default:"Default"}}}};
  const defaults=await (await f.request("/recipes","alice","POST",{name:"Default values",bundle:defaultBundle})).json();
  const saved=await f.request("/subscriptions","alice","POST",{name:"Default parameter binding",target:"clash-meta",inputs,script:{recipe_id:defaults.id,version:1}});
  assert.equal(saved.status,201,await saved.clone().text());
  const subscription=await saved.json();
  const link=await (await f.request(`/subscriptions/${subscription.id}/link`,"alice")).json();
  const download=await f.dispatch(link.url,{method:"GET",headers:{}});
  assert.equal(download.status,200);
  const config=await download.text();
  assert(config.includes("v1-Default"));
  const update = {name:"Custom parameters",target:"clash-meta",inputs,
    template:null,
    script:{recipe_id:defaults.id,version:1,params:{label:"Saved",prefix:"custom"}}};
  const subscriptionPath = `/subscriptions/${subscription.id}`;
  const put = (body:unknown, revision:number) => f.request(subscriptionPath,"alice","PUT",body,{"If-Match":JSON.stringify(String(revision))});
  const read = async () => (await f.request(subscriptionPath,"alice")).json();
  const output = async (url=link.url) => {
    const result=await f.dispatch(url,{method:"GET",headers:{}});
    assert.equal(result.status,200,await result.clone().text());
    return result.text();
  };
  const changed=await put(update,1);
  assert.equal(changed.status,200,await changed.clone().text());
  assert.deepEqual((await read()).template,update.template);
  assert.deepEqual((await read()).script,update.script);
  let rendered=await output();
  const generated=await f.request(subscriptionPath+"/configuration-preview","alice","POST",{});
  assert.equal(generated.status,200,await generated.clone().text());
  const generatedBody=await generated.json();
  assert(generatedBody.yaml.includes("custom-Saved"));
  assert(!generatedBody.yaml.includes("synthetic-private"));
  assert(rendered.includes("custom-Saved"));
  const clone=await f.request(subscriptionPath+"/clone","alice","POST",{name:"Copied parameters"},{"If-Match":'"2"'});
  assert.equal(clone.status,201,await clone.clone().text());
  const copied=await clone.json();
  assert.deepEqual(copied.template,update.template);
  assert.deepEqual(copied.script,update.script);
  const copiedLink=await (await f.request(`/subscriptions/${copied.id}/link`,"alice")).json();
  assert((await output(copiedLink.url)).includes("custom-Saved"));
  const invalidSave=await put({...update,script:{...update.script,params:{label:7}}},2);
  assert.equal(invalidSave.status,400);
  assert.equal((await invalidSave.json()).error.code,"invalid_recipe_parameters");
  assert.equal((await read()).revision,2);
  // Ordinary edits omit bindings and preserve their exact overrides.
  assert.equal((await put({name:"Renamed",target:"clash-meta",inputs},2)).status,200);
  assert.deepEqual((await read()).script,update.script);
  assert((await output()).includes("custom-Saved"));
  // Empty overrides reset to this pinned version's defaults, not the latest version.
  assert.equal((await put({...update,script:{...update.script,params:{}}},3)).status,200);
  rendered=await output();
  assert(rendered.includes("v1-Default"));
  assert.deepEqual((await read()).script.params,{});
  assert.equal((await put({name:"Built in",target:"clash-meta",inputs,template:null,script:null},4)).status,200);
  assert.equal((await read()).script,null);
  const persisted=await f.db.prepare("SELECT template_params,script_params FROM subscriptions WHERE id=?").bind(subscription.id).first();
  assert.deepEqual(persisted,{template_params:null,script_params:null});
  assert(!(await output()).includes("custom-Saved"));
  assert((await output(copiedLink.url)).includes("custom-Saved"));
});
