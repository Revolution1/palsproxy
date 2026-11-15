// Run only your own trusted code locally. This is not a script sandbox.
// From the repository root: node packages/subscriptions/examples/recipe-local.ts
import assert from 'node:assert/strict';
import { recipeContext,prepareRecipe } from '../src/recipe.ts';
import type { RenderNode } from '../src/render.ts';
const fixture:RenderNode[]=[{source_id:'10000000-0000-4000-8000-000000000001',node_id:'20000000-0000-4000-8000-000000000001',node:{name:'Example SS',protocol:'ss',server:'example.invalid',port:443,password:'synthetic-only',cipher:'aes-128-gcm',udp:true}}];
// Future isolated execution receives this safe context, not fixture credentials.
export default function build(ctx:ReturnType<typeof recipeContext>){
 const nodes=ctx.nodes.filter(node=>node.protocol==='ss');
 return {sdk_version:ctx.sdkVersion,target:ctx.target,nodes:nodes.map(node=>({ref:node.ref})),groups:[{id:'daily',name:'Daily',type:'select',members:nodes.map(node=>({kind:'node',ref:node.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'daily'}}]};
}
const result=prepareRecipe(fixture,build(recipeContext(fixture)));
assert.equal(result.nodes.length,1);
console.log('Recipe draft valid: 1 selected node, 1 group. No credentials printed.');
