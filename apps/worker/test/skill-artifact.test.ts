import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {recipeContextSchema,recipePlanSchema} from "@palsproxy/contracts";
import {circleFixture} from "./fixtures/circle.ts";
const archive=fileURLToPath(new URL("../../web/public/downloads/palsproxy-skill.tar.gz",import.meta.url));
const read=(path:string)=>execFileSync("tar",["-xOf",archive,"palsproxy/"+path],{encoding:"utf8"});
test("downloaded skill includes executable recipe example and discoverable SDK contracts",async t=>{
  for(const path of ["LICENSE","NOTICE.md","SKILL.md","references/workflow.md","references/recipes.md","docs/subscriptions.md","docs/agent-usage.md","docs/source-library.md"]) assert(read(path).trim());
  for (const path of ["SKILL.md", "references/recipes.md", "docs/subscriptions.md", "packages/subscriptions/examples/recipe.js"])
    assert.equal(readFileSync(new URL("../../web/public/skills/palsproxy/" + path, import.meta.url),"utf8"),read(path));
  assert.match(read("SKILL.md"), /\]\(references\/fields\.md\)/);
  assert.match(read("references/fields.md"), /\]\(\.\.\/docs\/agent-usage\.md\)/);
  assert.match(read("references/recipes.md"), /\]\(\.\.\/packages\/subscriptions\/examples\/recipe\.js\)/);
  const context=recipeContextSchema.parse(JSON.parse(read("packages/subscriptions/examples/context.json")));
  const code=read("packages/subscriptions/examples/recipe.js");
  const f=await circleFixture(t,{runtime:true,scriptExecution:true});
  const api=await (await f.request("/openapi.json")).json();
  for(const name of ["RecipeContext","RecipePlan","RecipeTemplate","RecipeDraftTemplate"]) assert(api.components.schemas[name]);
  const created=await f.request("/sources","alice","POST",{name:"Skill fixture",kind:"manual",nodes:[{name:context.nodes[0].name,protocol:"ss",server:"example.invalid",port:443,password:"synthetic-only",cipher:"aes-128-gcm"}]});
  assert.equal(created.status,201);
  const source=await created.json();
  const uploaded=await f.request("/recipes","alice","POST",{name:"Bundled script",bundle:{sdk_version:"1",target:"clash-meta",payload:{kind:"script",language:"javascript",source:code}}});
  assert.equal(uploaded.status,201);
  const recipe=await uploaded.json();
  const inputs=[{source_id:source.id,required:true,selector:{mode:"all"}}];
  const preview=await f.request("/recipes/"+recipe.id+"/versions/1/preview","alice","POST",{inputs});
  assert.equal(preview.status,200);
  const output=await preview.json();
  assert.equal(output.nodes.length,1);
  assert(recipePlanSchema.safeParse({sdk_version:"1",target:"clash-meta",nodes:output.nodes.map((n:any)=>({ref:n.ref})),groups:output.groups,rules:output.rules}).success);
  const subscription=await f.request("/subscriptions","alice","POST",{name:"Skill subscription",target:"clash-meta",inputs,script:{recipe_id:recipe.id,version:1}});
  assert.equal(subscription.status,201);
  const yaml = read("packages/subscriptions/examples/template.yaml");
  const saved = await f.request("/recipes", "alice", "POST", {
    name: "Bundled YAML",
    bundle: { sdk_version: "1", target: "clash-meta", payload: { kind: "template", format: "yaml", source: yaml } },
  });
  assert.equal(saved.status, 201);
  const result = await f.request("/subscriptions", "alice", "POST", {
    name: "YAML subscription", inputs, template: { recipe_id: (await saved.json()).id, version: 1 },
  });
  assert.equal(result.status, 201);
  const previewYaml = await f.request(`/subscriptions/${(await result.json()).id}/configuration-preview`, "alice", "POST", {});
  assert.equal(previewYaml.status, 200);
  assert.match((await previewYaml.json()).yaml, /DOMAIN-SUFFIX,lan,DIRECT/);
});
