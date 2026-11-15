# Scripts and templates

Read live GET /api/v1/capabilities and GET /api/v1/openapi.json. The latter publishes RecipeContext, RecipePlan, RecipeTemplate and RecipeDraftTemplate under components.schemas. The JavaScript SDK is a default-exported function build(ctx), optionally async. It returns a RecipePlan object, **not YAML, raw proxies, or a full Clash configuration**.

The package includes [a complete script](../packages/subscriptions/examples/recipe.js), [synthetic context](../packages/subscriptions/examples/context.json), and [subscription documentation](../docs/subscriptions.md). The example selects SS nodes; change that filter for your candidates. Empty selections cannot produce a valid plan.

## Input and output

ctx.sdkVersion is "1"; the returned plan uses sdk_version: "1". ctx.target is "clash-meta". ctx.nodes contains only {ref,name,protocol}; ref is source UUID + ':' + node UUID. Preserve those references; never invent IDs or return credentials. ctx.params contains resolved declared parameters when supplied. Node access already reflects current authorization; no fetch, imports, Node globals or credentials are available in the isolated executor.

Return nodes: [{ref, name?}], groups: [{id,name,type:"select",members:[{kind:"node",ref}]}], rules: [{type:"MATCH",policy:{kind:"group",id}}], plus sdk_version and target. Group references use {kind:"group",id}; builtins use {kind:"builtin",name:"DIRECT"|"REJECT"}. Groups must be nonempty, acyclic and reference selected nodes/existing groups. Exactly one MATCH must be last. DOMAIN and DOMAIN-SUFFIX rules need value and policy. See the live schemas for limits.

## Upload, preview, apply

1. POST /api/v1/recipes with {name,bundle:{sdk_version:"1",target:"clash-meta",payload:{kind:"script",language:"javascript",source:<file text>}}}, plus Idempotency-Key. state=stored does not validate execution.
2. POST /api/v1/recipes/{id}/versions/{version}/preview with {inputs:[{source_id,required:true,selector:{mode:"all"}}]}. Use the live input schema for optional filters/parameters. A successful preview is read-only and does not reserve distribution capacity.
3. For a standalone script, create/update the subscription with **script:{recipe_id,version}** and **template:null**. For a JSON template alone, use template:{recipe_id,version} and script:null. To combine them, bind both fixed versions and use a schema_version:2 draft-slot JSON template. Existing subscriptions with a script in the legacy template field remain compatible. Use the dedicated script field for new subscriptions and preserve unrelated settings during updates.
4. Append an immutable version with POST /recipes/{id}/versions, body bundle, fresh Idempotency-Key and If-Match containing the quoted current asset revision. Preview the new version. Existing subscriptions remain pinned until explicitly updated; use the current subscription revision and preserve its other settings. An authorized version update preserves existing link identity.

For JSON templates, upload payload {kind:"template",format:"json",source:JSON.stringify(template)}. RecipeTemplate schema_version:1 expands {kind:"nodes"} selectors. RecipeDraftTemplate schema_version:2 binds script.nodes/groups/rules for a combined pipeline; it requires a separate script binding. Do not confuse either JSON template with RecipePlan.

## Failure handling

recipe_script_failed means execution did not yield a usable result; inspect the default export, field spelling and example first. Runtime exception text is intentionally suppressed because it may contain private inputs. Validation can reject unavailable references, cycles, invalid rule order or an empty selection. Do not repeatedly append guessed formats. Check live schemas and reproduce with synthetic input in the repository's isolated local checker, or report the failed step and stable code. Never print raw node data, source URLs, returned configurations or secret link tokens in diagnostic logs.
