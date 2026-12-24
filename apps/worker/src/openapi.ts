import { backendAllows } from "./database/backend-capabilities.ts";
import type { Bindings } from "./types.ts";
import { upstreamRequestSchema, releasePolicySchema,patchPolicySchema,upgradePlanSchema, resumeRolloutSchema, bootHeader, notificationsHeader, updateAckHeader, candidateHeader, logQueryHeader, diagnosticAnswerSchema, diagnosticQuerySchema, agentVersionHeader, releaseVersionSchema, subscriptionTargetSchema } from "@palsproxy/contracts";
import {agentTelemetrySchema} from '@palsproxy/contracts';
import {operationStateSchema} from "@palsproxy/contracts";
import {sourceAttentionReasonSchema} from "@palsproxy/contracts";
import {certificateRenewalInputSchema} from "@palsproxy/contracts";
import {automaticCertificateInputSchema} from "@palsproxy/contracts";
import {certificateOrderResponses} from "@palsproxy/contracts";
import {agentCertificateReceivedSchema,certificateTaskResponses,certificateTaskCreateSchema,certificateSigningRequestSchema} from "@palsproxy/contracts";
import {dnsMutationResponses,dnsMutationRequests,} from "@palsproxy/contracts";
import {dnsBindingDetachSchema} from "@palsproxy/contracts";
import {dnsOperationResponses,dnsOperationRequests,} from "@palsproxy/contracts";
import {nodeDNSPreviewInputSchema} from "@palsproxy/contracts";
import {dnsConnectionResponses,dnsConnectionRequests} from "@palsproxy/contracts";
import {nodeDNSExpectationInputSchema} from "@palsproxy/contracts";
import {recipeSharingInputSchema,recipeCopyInputSchema} from "@palsproxy/contracts";
import {activityResultSchema, activityObjectSchema, recipePreviewInputSchema, builtinPreviewInputSchema} from "@palsproxy/contracts";
import {sourceNodeRequests,sourceNodeResponseNames,} from '@palsproxy/contracts';
import {sourceSharingRequests,sourceSharingResponseNames,} from '@palsproxy/contracts';
import {routingRulesInputSchema,recipeCreateSchema,recipeBundleSchema,recipeApplicationInputSchema,recipeResponseNames} from "@palsproxy/contracts";
import { nodeDNSCheckInputSchema } from "@palsproxy/contracts";
import { agentPresenceSchema } from "@palsproxy/contracts";
import { nodeStateSchema, nodeProvisionUpdateSchema, nodeProvisionSchema, nodeArchiveSchema } from "@palsproxy/contracts";
import { apiRelease } from "@palsproxy/contracts";
import { agentUsageBatchSchema } from "@palsproxy/contracts";
import { machineDeleteSchema, machineRevokeSchema } from "@palsproxy/contracts";
import { machineCalibrationSchema, machineRecordSchema } from "@palsproxy/contracts";
import { machineEnrollmentIssueSchema, machineInputSchema, machineHeartbeatSchema, machineEnrollmentInputSchema } from "@palsproxy/contracts";
import {
  subscriptionRequestSchemas,
  subscriptionResponseNames,
} from "@palsproxy/contracts";
import {
  distributionRequestSchemas,
  distributionResponseNames,

} from "@palsproxy/contracts";
import {
  sourceRequestSchemas,
  sourceResponseNames,

} from "@palsproxy/contracts";
import {
  implementedOperations,
  setupSchema,
  createResponseJsonSchemas,
  authRequestSchemas,
  circleRequestSchemas,
  circleResponseNames,

  z,
} from "@palsproxy/contracts";
const jsonResponse = (description: string, name: string) => ({
  description,
  ...(name === "AgentExchange" ? {
    headers: {
      [notificationsHeader]: {description:"Connect the optional same-origin Agent notification socket after an accepted exchange.",schema:{type:"string",enum:["1"]}},
      [updateAckHeader]: {description:"The rollout received the installed version confirmation.",schema:{type:"string",enum:["1"]}},
      [logQueryHeader]: {
        description: "Optional JSON task for this boot. Only sent to opted-in Agents on an accepted heartbeat. See AgentDiagnosticAck.next.",
        schema: { type:"string",maxLength:512 },
      },
      [agentVersionHeader]: {
        description: "本站批准本机分批升级时返回目标版本。切换前校验清单、架构包和候选版本授权。",
        schema: z.toJSONSchema(releaseVersionSchema),
      },
    },
  } : {}),
  ...(name==="AgentControlSnapshot"?{headers:{[candidateHeader]:{description:"Only returned for the admitted machine and exact staged release.",schema:z.toJSONSchema(releaseVersionSchema)}}}:{}),
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/" + name } },
  },
});
const responseNames: Record<string, string> = {
 setReleasePolicy:"ReleasePolicy",setAutomaticPatches:"PatchPolicy", startUpstreamBuild:"SiteUpgrade", getAvailableUpdate:"AvailableUpdate", getSiteUpgrade:"SiteUpgrade", startSiteUpgrade:"SiteUpgrade",
 getSiteAgentRollout:"SiteAgentRollout",
 resumeAgentRollout:"SiteAgentRollout",
 getAgentRollout:"AgentRollout",
 getAgentCapacity:"AgentCapacity",
 ...certificateTaskResponses,...certificateOrderResponses,
 ...sourceNodeResponseNames,
 ...sourceSharingResponseNames,
 getSourceHistory:'SourceHistory',
 ...recipeResponseNames,
  reportAgentPresence:"Ok",
  reportAgentUsage:"AgentUsageAcknowledgement",
  getAgentControlSnapshot: "AgentControlSnapshot",
  getAgentConfiguration: "AgentConfiguration",
  calibrateMachineTraffic: "Ok",
  updateMachineRecord: "Ok",
  getMachineDeleteImpact: "MachineDeleteImpact",
  resetMachinePairing: "Ok",
  deleteMachine: "Ok",
  revokeMachine: "Ok",
  issueMachineEnrollment: "MachineEnrollmentIssued",
  updateNode:"NodeUpdated",
  setNodeState:"Ok",
  getNodeArchiveImpact:"NodeArchiveImpact",
  detachNodeDNSBinding:"Ok",
  getNodeDNSBinding:"NodeDNSBinding",
  archiveNode:"Ok",
  getMachinePresence:"MachinePresence",
  getMachineTraffic:"MachineTraffic",
  getPresenceHistory:"PresenceHistory",
  getResourceHistory:"ResourceHistory",
  getMachineCertificates:"MachineCertificates",
  checkNodeDNS:"NodeDNSCheck",
  getTraffic:"Traffic",
  getMachineUsageSummary:"MachineUsageSummary",
  getMachineUsage:"MachineUsage",
  getNode:"NodeDetail",
  listNodes:"Nodes",
  createNode:"NodeCreated",
  createMachine: "Machine",
  updateMachine: "Ok",
  ...dnsOperationResponses,
  ...dnsMutationResponses,
  ...dnsConnectionResponses,
  previewNodeDNSBinding:"NodeDNSPreview", getNodeDNSPreview:"NodeDNSPreview",
  getNodeDNSExpectation: "NodeDNSExpectation",
  setNodeDNSExpectation: "Ok",
  getNodeDNSObservation: "NodeDNSObservation",
  getNodeHealth: "NodeHealth",
  getMachineFleet: "MachineFleet",
  listMachines: "Machines",
  getMachine: "Machine",
  enrollMachine: "MachineEnrollment",
  queryAgentDiagnostics: "AgentDiagnosticPage",
  answerAgentDiagnostics: "AgentDiagnosticAck",
  exchangeAgentControl: "AgentExchange",
  reportAgentTelemetry: "MachineHeartbeatAck",
  reportMachineHeartbeat: "MachineHeartbeatAck",
  ...circleResponseNames,
  ...sourceResponseNames,
  ...subscriptionResponseNames,
  ...distributionResponseNames,
  getHealth: "Health",
  getCapabilities: "Capabilities",
  getBootstrap: "Bootstrap",
  getSystemStatus: "SystemStatus",
  initializeInstance: "SetupResponse",
  getAuthMethods: "AuthMethods",
  inspectInvitation: "InvitationPreview",
  getSession: "Session",
  listMySessions: "Sessions",
  revokeOtherSessions: "SessionRevocation",
  passwordLogin: "Ok",
  bootstrapPassword: "Ok",
  setPassword: "Ok",
  logout: "Ok",
  startGithubLogin: "Authorization",
  createInvitation: "Invitation",
};
const requests: Record<string, unknown> = Object.fromEntries(
  Object.entries({
 configureCertificateRenewal:certificateRenewalInputSchema,startAutomaticCertificate:automaticCertificateInputSchema,ackAgentCertificateReceived:agentCertificateReceivedSchema,createCertificateTask:certificateTaskCreateSchema,submitAgentCertificateCSR:certificateSigningRequestSchema,
 previewRecipeVersion:recipePreviewInputSchema,
 previewBuiltinSubscription:builtinPreviewInputSchema,
 previewRoutingRules:routingRulesInputSchema,updateRoutingRules:routingRulesInputSchema,
 copyBuiltinRecipe:recipeCopyInputSchema,setRecipeSharing:recipeSharingInputSchema,copyRecipeShare:recipeCopyInputSchema,
 applyRecipeVersion:recipeApplicationInputSchema,createRecipe:recipeCreateSchema,appendRecipeVersion:recipeBundleSchema,
    reportAgentPresence:agentPresenceSchema,
    ...dnsOperationRequests,
    ...dnsMutationRequests,
    ...dnsConnectionRequests,
    previewNodeDNSBinding:nodeDNSPreviewInputSchema,
    setNodeDNSExpectation:nodeDNSExpectationInputSchema,
    checkNodeDNS:nodeDNSCheckInputSchema,
    reportAgentUsage:agentUsageBatchSchema,
    calibrateMachineTraffic: machineCalibrationSchema,
    updateMachineRecord: machineRecordSchema,
    resetMachinePairing: machineRevokeSchema,
    deleteMachine: machineDeleteSchema,
    revokeMachine: machineRevokeSchema,
    issueMachineEnrollment: machineEnrollmentIssueSchema,
    updateNode:nodeProvisionUpdateSchema,
    setNodeState:nodeStateSchema,
    detachNodeDNSBinding:dnsBindingDetachSchema,
    archiveNode:nodeArchiveSchema,
    createNode:nodeProvisionSchema,
    createMachine: machineInputSchema,
    updateMachine: machineInputSchema,
    enrollMachine: machineEnrollmentInputSchema,
    startUpstreamBuild: upstreamRequestSchema,
    setReleasePolicy: releasePolicySchema,
    setAutomaticPatches: patchPolicySchema,
    startSiteUpgrade: upgradePlanSchema,
    resumeAgentRollout: resumeRolloutSchema,
    queryAgentDiagnostics: diagnosticQuerySchema,
    answerAgentDiagnostics: diagnosticAnswerSchema,
    exchangeAgentControl: agentTelemetrySchema,
    reportAgentTelemetry: agentTelemetrySchema,
    reportMachineHeartbeat: machineHeartbeatSchema,
    ...authRequestSchemas,
    ...circleRequestSchemas,
    ...sourceRequestSchemas,
    ...sourceNodeRequests,
    ...sourceSharingRequests,
    ...subscriptionRequestSchemas,
    ...distributionRequestSchemas,
  }).map(([key, schema]) => [key, z.toJSONSchema(schema, { io: "input" })]),
);
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "PalsProxy API",
    version: apiRelease,
    description:
      "实例、身份、圈子、来源与个人订阅。订阅下载凭证与 API Key 独立；每次下载重新授权和分配 IP 名额。",
  },
  components: {
    schemas: createResponseJsonSchemas(),
    securitySchemes: {
      MachineEnrollmentToken: {type:"http",scheme:"bearer",description:"pe_ 一次性配对令牌，仅配对使用。同机器凭证可在令牌有效期内重试恢复。"},
      MachineCredential: {type:"http",scheme:"bearer",description:"pm_ 机器凭证，仅机器上报使用。"},
      SetupSecret: {
        type: "http",
        scheme: "bearer",
        description: "仅初始化。",
      },
      ApiKey: {
        type: "http",
        scheme: "bearer",
        description: "pp_ 成员密钥。所有业务操作使用所属成员当前权限，资源归属、分享范围和管理角色由服务端检查。",
      },
      SessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: "__Host-palsproxy_session",
        description:
          "本地 HTTP 名称为 palsproxy_session。会话写请求需同源 Origin。",
      },
    },
  },
  paths: implementedOperations.reduce<Record<string, Record<string, unknown>>>(
    (paths, op) => {
      const parameters: unknown[] = [];
      if(op.id==='listOperations')parameters.push({in:'query',name:'state',required:false,schema:{type:'string',enum:['attention',...operationStateSchema.options]}},{in:'query',name:'task_id',required:false,schema:{type:'string',format:'uuid'}},{in:'query',name:'kind',required:false,schema:{type:'string',enum:['sync','generation','script']}});
      if(op.id==='controlOperation')parameters.push({in:'header',name:'Idempotency-Key',required:true,schema:{type:'string',minLength:16,maxLength:128}},{in:'path',name:'kind',required:true,schema:{type:'string',enum:['sync','generation']}});
      if (op.id === "getManagedSources") parameters.push(
        {name:"source_id",in:"query",required:false,schema:{type:"string",format:"uuid"}},
        {name:"attention",in:"query",required:false,schema:{type:"string",enum:["any",...sourceAttentionReasonSchema.options]}},
        {in:"query",name:"q",required:false,schema:{type:"string",maxLength:100},description:"Literal source or owner name search, applied before pagination."},
        {in:"query",name:"state",required:false,schema:{type:"string",enum:["quarantined","review","clear"]}},
      );
      if (op.id === "listInvitations") parameters.push(
        { in:"query", name:"q", required:false, schema:{type:"string",maxLength:254}, description:"邀请邮箱字面包含搜索，分页前执行。" },
        { in:"query", name:"status", required:false, schema:{type:"string",enum:["active","expired","consumed","revoked"]} },
      );
      if (op.id === "listMembers" || op.id === "listManagedMembers") parameters.push(
        { in: "query", name: "q", required: false, schema: { type: "string", maxLength: 80 }, description: "昵称字面包含搜索，分页前执行，ASCII 字母不区分大小写。" },
        { in: "query", name: "group_id", required: false, schema: { type: "string", format: "uuid" }, description: op.id === "listMembers" ? "按分组筛选公开成员。仅可使用自己的分组，含归档组。" : "管理员仅可用自己的分组筛选。" },
      );
      if (op.id === "listManagedMembers") parameters.push(
        {in:"query", name:"role", required:false, schema:{type:"string",enum:["owner","admin","member"]}},
        {in:"query", name:"status", required:false, schema:{type:"string",enum:["active","suspended","pending_verification"]}},
      );
      if (op.id === "listSubscriptions") parameters.push(
        { in: "query", name: "q", required: false, schema: { type: "string", maxLength: 80 }, description: "按名称字面包含搜索，分页前执行，ASCII 字母不区分大小写。" },
        { in: "query", name: "status", required: false, schema: { type: "string", enum: ["active", "paused"] } },
        { in: "query", name: "target", required: false, schema: { type: "string", enum: ["clash-meta", "sing-box", "surge"] } },
      );
      if (op.id === "listSources") parameters.push({in:"query",name:"owner_id",required:false,schema:{type:"string",format:"uuid"},description:"按来源所有者筛选，仍只返回当前调用者可见的来源。"});
      if (op.id === "listSources") parameters.push(
        { in: "query", name: "view", required: false, schema: { type: "string", enum: ["all", "mine", "friends", "shared", "visible_shared"], default: "all" }, description: "服务端按当前调用者分类后分页，shared 只含自己的正在分享来源；visible_shared 返回当前身份有权查看的有效非私有来源，可结合 owner_id。" },
        { in: "query", name: "q", required: false, schema: { type: "string", maxLength: 80 }, description: "按名称字面包含搜索，在分页前执行。" },
        { in: "query", name: "kind", required: false, schema: { type: "string", enum: ["manual", "subscription_url", "managed"] } },
        { in: "query", name: "status", required: false, schema: { type: "string", enum: ["active", "archived"] } },
      );
      if(op.id==="connectAgentNotifications")parameters.push({in:"header",name:bootHeader,required:true,schema:{type:"string",format:"uuid"}},{in:"header",name:"Upgrade",required:true,schema:{type:"string",enum:["websocket"]}});
      if(op.id==="getAgentControlSnapshot")parameters.push({in:"header",name:candidateHeader,required:false,schema:z.toJSONSchema(releaseVersionSchema),description:"Staged candidate only. Consumes the one-time rollout grant when admitted."});
      if(op.id==="exchangeAgentControl")parameters.push({in:"header",name:updateAckHeader,required:false,schema:{type:"string",enum:["1"]}});
      if (op.id==="exchangeAgentControl") parameters.push({in:"header",name:logQueryHeader,required:false,schema:{type:"string",enum:["1"]},description:"Accept owner-requested diagnostics on this heartbeat."});
      if (op.method !== "GET" && op.id !== "initializeInstance" && op.authentication !== "machine")
        parameters.push({
          in: "header",
          name: "Origin",
          required: op.authentication !== "session_or_key",
          schema: { type: "string", format: "uri" },
          description:
            "会话写请求必须等于 APP_ORIGIN；Bearer 可省略，若携带仍需匹配。",
        });
      if(op.path.includes("{version}"))parameters.push({in:"path",name:"version",required:true,schema:{type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER}});
      if(op.path.includes("{taskId}"))parameters.push({in:"path",name:"taskId",required:true,schema:{type:"string",format:"uuid"}});
      if(op.id==='selectCertificateDeployment')parameters.push({in:'header',name:'If-Match',required:true,schema:{type:'string',pattern:'^"[1-9][0-9]*"$'},description:'Current machine revision. Same task replay only returns historical intent.'});
      if(op.id==='cancelCertificateTask'||op.id==='resumeCertificateWorkflow'||op.id==='cancelCertificateWorkflow')parameters.push({in:'header',name:'If-Match',required:true,schema:{type:'string',pattern:'^"[1-9][0-9]*"$'},description:op.id==='cancelCertificateTask'?'Current task revision. Retry original value after an unknown result.':'Current workflow revision. Reread after an uncertain response; never blindly retry with a newer revision.'});
      if(op.path.includes("{nodeId}"))parameters.push({in:"path",name:"nodeId",required:true,schema:{type:"string",format:"uuid"}});
      if(op.path.includes("{linkId}"))parameters.push({in:"path",name:"linkId",required:true,schema:{oneOf:[{type:"string",const:"default"},{type:"string",format:"uuid"}]}});
      if(op.path.includes("{historyId}"))parameters.push({in:"path",name:"historyId",required:true,schema:{type:"string",format:"uuid"}});
      if (op.path.includes("{id}"))
        parameters.push({
          in: "path",
          name: "id",
          required: true,
          schema: { type: "string", format: "uuid" },
        });
      if (op.path.includes("{slug}")) parameters.push({in:"path",name:"slug",required:true,schema:{type:"string",pattern:"^[a-z][a-z0-9-]{0,63}$"}});
      if (op.id === "getBuiltinRecipe" || op.id === "copyBuiltinRecipe")
        parameters.push({in:"query",name:"rules",required:false,schema:{type:"string",enum:["active"]},description:"Include a snapshot of current site rules for the latest official smart routing script. Omit to get the original fixed version."});
      if (op.id === "listRecipeShares" || op.id === "listBuiltinRecipes") parameters.push({in:"query",name:"kind",required:false,schema:{type:"string",enum:["template","script"]}});
      if (op.id === "listRecipeDependencies") parameters.push({in:"query",name:"version",required:false,schema:{type:"integer",minimum:1},description:"按固定版本筛选本人订阅。"});
      if (op.id === "listRecipes") parameters.push({in:"query",name:"kind",required:false,schema:{type:"string",enum:["template","script"]}});
      if (op.id === "listAdminAudit") {
 parameters.push({in:"query",name:"actor_id",required:false,schema:{type:"string",format:"uuid"}});
      }
      if (op.id === "listActivity" || op.id === "listAdminAudit") {
        parameters.push({in:"query",name:"result",required:false,schema:{type:"string",enum:activityResultSchema.options}});
        parameters.push({in:"query",name:"object",required:false,schema:{type:"string",enum:activityObjectSchema.options}});
        parameters.push({in:"query",name:"resource_id",required:false,schema:{type:"string",minLength:1,maxLength:128}});
        for (const name of ["from","to"]) parameters.push({in:"query",name,required:false,schema:{type:"string",format:"date-time"},description:"UTC 时间，from 包含、to 不包含；from 必须早于 to。"});
      }
      if(op.id === "listMachines") {parameters.push({in:"query",name:"q",required:false,schema:{type:"string",maxLength:80},description:"Literal server-name substring, applied before pagination."});parameters.push({in:"query",name:"connection",required:false,schema:{type:"string",enum:["all","pending","connected","stale","unknown","revoked"],default:"all"},description:"Control connection at query time, not proxy health."});}
      if (op.id === "listNodes") parameters.push({in:"query",name:"status",required:false,schema:{type:"string",enum:["active","archived"],default:"active"}});
      if (op.id === "getResourceHistory") for (const name of ["from","to"]) parameters.push({in:"query",name,required:true,schema:{type:"string",format:"date-time"},description:"UTC milliseconds, at most 24 hours, ordered by server receipt time."});
      if (op.id === "getPresenceHistory") for (const name of ["node_id","from","to"]) parameters.push({in:"query",name,required:name!=="node_id",schema:{type:"string",format:name==="node_id"?"uuid":"date-time"},description:"毫秒 UTC，最多 24 小时；省略 node_id 查询整机去重人数。"});
      if (op.id === "getMachineTraffic") for (const name of ["node_id","from","to"]) parameters.push({in:"query",name,required:true,schema:{type:"string",format:name==="node_id"?"uuid":"date-time"},description:"from/to 为毫秒精度 UTC，范围大于零且不超过 24 小时。"});
      if (op.id === "downloadSubscription")
        parameters.push({
          in: "query",
          name: "target",
          required: false,
          schema: { type: "string", enum: subscriptionTargetSchema.options },
          description: "选择输出格式。auto 按客户端识别，未知客户端使用 V2Ray。省略时使用订阅当前保存的格式。",
        }, {
          in: "path",
          name: "token",
          required: true,
          schema: { type: "string", pattern: "^ps_[a-f0-9]{64}$" },
          description:
            "私密订阅凭证，仅用于下载。不得记录完整 URL 或将链接当作 API Key。",
        });
      if(op.id==="getTraffic") for(const name of ["machine_id","machine_ids","source_id","source_ids"]) parameters.push({name,in:"query",description:"Specify exactly one target. machine_ids (owner only) and source_ids accept up to 50 comma-separated UUIDs for summaries.",schema:{type:"string"}});
      if (op.id === "getMachineUsage" || op.id === "getMachinePresence") parameters.push({name:"node_id",in:"query",required:false,schema:{type:"string",format:"uuid"},description:"Restrict rows to one node within this authorized server, before pagination."});
      if (op.id === "getManagedSources" || op.id === "previewGroupChange" || (op.id.startsWith("list") && op.id !== "listSubscriptionLinks") || op.id === "getSourceUsage" || (op.id === "getMachineUsage" || op.id === "getMachinePresence"))
        parameters.push({
          in: "query",
          name: "cursor",
          required: false,
          schema: op.id === "listRefreshEgressLogs" ? {type:"string",pattern:"^[1-9][0-9]{0,14}$"} : op.id === "listOperations" ? {type:"string",pattern:"^(sync|generation|script):[a-f0-9-]{36}$"} : op.id === "listSubscriptionSourceUpdates" ? {type:"string",maxLength:240,pattern:"^[A-Za-z0-9_-]+$"} : (op.id === "listSubscriptionHistory" || op.id === "listSubscriptionGenerations" || op.id === "listRecipeVersions") ? {type:"string",pattern:"^[1-9][0-9]*$"} : (op.id === "listActivity" || op.id === "listAdminAudit") ? {oneOf:[{type:"string",format:"uuid"},{type:"string",pattern:"^[a-f0-9]{64}$"}]} : op.id === "listMySessions" ? { type: "string", pattern: "^[0-9]{1,12}\.[a-f0-9]{32}$" } : (op.id === "getMachineUsage" || op.id === "getMachinePresence") ? {type:"string",minLength:73,maxLength:73} : { type: "string", format: "uuid" },
          description: "上一页 next_cursor；每页最多 50 条。",
        });
      if (
        [
          "deleteRecipeVersion", "deleteRecipe", "appendRecipeVersion", "setRecipeSharing", "copyRecipeShare",
          "updateSubscription", "restoreSubscription", "requestSubscriptionGeneration",
          "cloneSubscription", "deleteSubscription",
          "updateNode",
          "detachNodeDNSBinding", "archiveNode",
          "recoverNodeDNSOperation", "retryNodeDNSOperation", "cancelNodeDNSOperation", "setNodeState", "setNodeDNSExpectation", "rotateDNSConnection", "revokeDNSConnection",
          "updateMachine",
          "createNode",
          "calibrateMachineTraffic",
          "updateMachineRecord",
          "resetMachinePairing",
          "deleteMachine",
          "revokeMachine",
          "issueMachineEnrollment",
          "setSubscriptionStatus",
          "adjustSubscriptionQuota",
          "resetSubscriptionCredentials",
          "createSubscriptionLink", "renameSubscriptionLink", "setSubscriptionLinkStatus",
          "setSourceDistribution",
          "mergeSourceDistribution",
          "refreshSource",
          "updateSourceUpstream",
          "updateSourceImportSettings",
          "updateSource",
          "updateSourceRecord",
          "updateSourceLifecycle",
          "saveSourceSharing",
          "createSourceNode", "updateSourceNode", "deleteSourceNode", "updateSourceNodeMetadata",
          "renameSourceNodes", "replaceSourceNodes",
          "updateMember",
          "updateGroup",
          "deleteGroup",
          "previewGroupChange",
          "setGroupMembers",
          "updateSiteSettings", "updateRoutingRules", "previewRoutingRules",
          "updateSourceGovernance",
          "updateUsagePolicy",
          "updateStorageRetention",
          "updateAccessPolicy",
          "updateNotice", "publishNotice", "withdrawNotice",
        ].includes(op.id)
      )
        parameters.push({
          in: "header",
          name: "If-Match",
          required: true,
          schema: { type: "string", pattern: '^"[1-9][0-9]*"$' },
          description: '带双引号的当前 revision，例如 "1"。',
        });
      if (
        [
          "detachNodeDNSBinding", "confirmNodeDNSMutation", "confirmNodeDNS", "cancelNodeDNSOperation", "revokeOtherSessions", "setNodeDNSExpectation", "createDNSConnection", "rotateDNSConnection", "revokeDNSConnection",
          "deleteRecipeVersion", "deleteRecipe", "createRecipe", "appendRecipeVersion", "copyRecipeShare", "copyBuiltinRecipe",
          "initializeInstance",
          "adjustSubscriptionQuota", "resetSubscriptionCredentials", "createSubscription", "restoreSubscription", "requestSubscriptionGeneration",
          "cloneSubscription",
          "createSubscriptionLink",
          "createMachine",
          "createNode",
          "issueMachineEnrollment",
          "createSource",
          "createSourceNode",
          "updateSourceNodeMetadata",
          "createGroup", "createNotice",
          "createApiKey",
          "createInvitation",
        ].includes(op.id)
      )
        parameters.push({
          in: "header",
          name: "Idempotency-Key",
          required: true,
          schema: { type: "string", pattern: "^[A-Za-z0-9_-]{16,128}$" },
        });
      if (op.id === "githubCallback")
        parameters.push(
          ...["state", "code"].map((name) => ({
            in: "query",
            name,
            required: true,
            schema: { type: "string" },
            description:
              "GitHub 返回参数，同时需要一次性 OAuth 浏览器 cookie。",
          })),
        );
      const request =
        op.id === "initializeInstance" ? z.toJSONSchema(setupSchema, { io: "input" }) : requests[op.id];
      const security =
        op.authentication === "machine_enrollment" ? [{ MachineEnrollmentToken: [] }] :
        op.authentication === "machine" ? [{ MachineCredential: [] }] :
        op.authentication === "session_or_key"
          ? [{ SessionCookie: [] }, { ApiKey: [] }]
          : op.authentication === "session"
            ? [{ SessionCookie: [] }]
            : op.authentication === "optional_session"
              ? [{}, { SessionCookie: [] }]
              : op.id === "initializeInstance"
                ? [{ SetupSecret: [] }]
                : [];
      const success =
        op.id === "downloadSubscription"
          ? {
              "200": {
                description:
                  "按目标生成完整配置或节点列表。有效订阅耗尽时返回零个可用节点。禁止缓存，HEAD 不分发凭证。",
                headers:{
                  "Subscription-Userinfo": {description:"折算上传、下载与有效上限，单位为字节。不限额时仅按本人授权展示套餐合计。",schema:{type:"string"}},
                  "PalsProxy-Usage":{description:"base64url 编码的 v1 JSON，自建用量和获准披露的共享套餐分项。",schema:{type:"string"}}
                },
                content: { "text/yaml": { schema: { type: "string" } }, "text/plain": { schema: { type: "string" } }, "application/json": { schema: { type: ["object", "array"] } } },
              },
            }
          : op.id === "githubCallback"
            ? {
                "303": {
                  description: "跳转本站首页，失败用安全错误码 fragment。",
                },
              }
            : op.id==="connectAgentNotifications" ? {"101":{description:"Receive diagnostics.query tasks for this authenticated boot. Return pages using answerAgentDiagnostics."}}
            : op.id === "getOpenApi"
              ? { "200": { description: "OpenAPI 3.1 文档" } }
              : {
                  [["createNodeProbe","requestSubscriptionGeneration"].includes(op.id) ? "202" : ["startAutomaticCertificate","createCertificateTask",
                    "createDNSConnection", "createRecipe", "appendRecipeVersion", "copyRecipeShare", "copyBuiltinRecipe",
                    "createSubscription", "cloneSubscription", "createSubscriptionLink",
                    "createMachine",
          "createNode",
                    "createSource",
                    "createInvitation",
                    "createGroup",
                    "createApiKey",
                  ].includes(op.id)
                    ? "201"
                    : "200"]: jsonResponse("成功", responseNames[op.id]),
                };
      paths[op.path] = {
        ...paths[op.path],
        [op.method.toLowerCase()]: {
          operationId: op.id,
          ...(op.id==="setReleasePolicy"?{description:"Owner only. Choose stable or preview for upstream production builds. Include the current revision. Manual mode may approve one exact panel version. Saving never triggers a deployment."}:{}),
          ...(op.id==="setAutomaticPatches"?{description:"Owner only. Submit current policy revision and UTC hour (0-23) or null to disable. Only explicitly rehearsed patches without database changes."}:{}),
          ...(op.id==="startUpstreamBuild"?{description:"Owner only. Trigger one manual upstream production build for the exact discovered version, deployment commit and policy revision. GitHub verification failures do not trigger a build or consume the revision. Respect Retry-After for release_check_rate_limited (429). Check OAuth App settings for release_check_denied (503), or try again later for release_check_unavailable (503). Read getSiteUpgrade for status and after any uncertainty."}:{}),
          ...(op.id==="getAvailableUpdate"?{description:"Owner only. Check published panel versions in the saved upstream channel or the verified recommendation for self-hosted sites. Informational only, never starts an update."}:{}),
          ...(op.id==="getSiteUpgrade"?{description:"Owner only. Read the persistent receipt and reviewed plan. No secrets."}:{}),
          ...(op.id==="startSiteUpgrade"?{description:"Owner only. Confirm the exact current plan. Refresh on conflict."}:{}),
          ...(op.id==="getSiteAgentRollout"?{description:"Site owner or administrator only. The shared slot can be waiting even when all Agents are current. A resumable preparation pause includes paused_at in Unix milliseconds."}:{}),
          ...(op.id==="resumeAgentRollout"?{description:"Site owner or administrator only. Retry preparation on the same machine using the observed target and paused_at. Returns 409 for a stale or non-resumable pause."}:{}),
          ...(op.id==="queryAgentDiagnostics"?{description:"Owner only. Return up to 50 structured events. wait_for_agent=false requires a socket and waits up to 8s, true allows up to 80s including heartbeat delivery. Omit for automatic selection. Unix seconds, [from,until), maximum 24 hours. Reuse the same window and filter with next as before. No server-side log storage."}:{}),
          ...(op.id==="answerAgentDiagnostics"?{description:"Authenticated Agent answer for a pending query only. Socket delivery returns next=null immediately. A heartbeat reply can wait 10 seconds for a follow-up."}:{}),
          ...(op.id in certificateOrderResponses ? {description: "Staging CA order only; no DNS challenge execution, certificate issuance or deployment. No request body. Start claims once; recover only looks up the original issuer receipt; explicit retry reuses the original claim with current write authority. Submitted is an unresolved outcome, not issuance success. Issuer/account changes reject forwarding. Responses omit CSR and claim IDs and use no-store.", } : {}),
          ...(op.id in certificateTaskResponses?{description:"Certificate preparation in the operator-selected staging or production environment; no CA order, DNS challenge or listener deployment. Create uses body request_id for exact-intent replay. Reads omit CSR/key material. Cancellation requires the task revision in If-Match and supports retry of that original revision. Submitted orders remain held unless the original CA authorization has a verified terminal failure, TXT cleanup is confirmed, and issuance has not started. Task expiry alone never releases an unresolved external operation. Agent polling returns only current awaiting_csr intents for the authenticated machine; CSR submission rechecks task authorization and preserves the first CSR. All responses are no-store.",...(op.authentication==='session_or_key'?{}:{} )}:{}),
          ...(['getCertificateRenewal','configureCertificateRenewal'].includes(op.id)?{description:'Persistent renewal authorization. Enable only for the current selected completed automatic deployment, with request_id and policy revision (0 when absent). Disable fences child progress without removing the loaded certificate. Scheduled children reuse the original node/DNS/issuer pins and current Key validity and ownership. Lifetime-relative renewal, never a fixed 90-day assumption. Conflicts require rereading; no blind retries.'}:{}),
          ...(['startAutomaticCertificate','getCertificateWorkflow','resumeCertificateWorkflow','cancelCertificateWorkflow'].includes(op.id)?{description:'Automatic certificate workflow. Set renew_after_install=true with deploy=true to authorize renewal after confirmed Agent loading. Omit for a one-time request. Submit fixed request_id and exact node/DNS revisions; replay the same intent after an unknown response. Continues independently of browser session. The original Key validity and current resource ownership remain enforced. GET returns safe workflow metadata only. Resume requires current workflow If-Match and unchanged valid authorization/issuer; it recovers original external results, never blindly repeats writes. Cancel stops new work and reconciles original outcomes before releasing the task; deployed certificates cannot be cancelled here. Cleanup requires unchanged current DNS/Key grants and a bounded cleanup window. Resume never resets that window. Completion requires Agent receipt and fresh matching loading when deploy=true; no guarantee of public client trust.'}:{}),
          ...(op.id==='getCertificateProgress'?{description:'Read-only safe certificate progress from one authorized database snapshot. Does not dispatch CA/DNS operations or imply automatic execution. Checks current ownership of the server and DNS connection. Phase and attention distinguish expired authorization, unresolved external outcomes and actual fresh loading; no CSR, issuer claims, certificates or provider secrets.'}:{}),
          ...(["getCertificateDeployment","selectCertificateDeployment"].includes(op.id)?{description:"Certificate deployment intent only, not listener success. POST uses the current machine revision in If-Match and no body; requires the original task certificate received by its Agent. Replaying the same request returns its historical deployment without reselecting or advancing configuration. GET reports received_at, optional deployment and loading. selected/configuration_current do not prove loading; loading.state=loaded requires a fresh matching Agent presence report with original task/CSR/fingerprint, valid certificate and current running configuration. Stale observations never imply current loading or independent endpoint reachability. No certificate/key material."}:{}),
          ...(op.id==="ackAgentCertificateReceived"?{description:"Machine-only receipt after original-key and trust validation and local persistence. Exact request, CSR hash and fingerprint required. Replay preserves first receipt. Does not acknowledge listener deployment."}:{}),
          ...(["previewNodeDNSBinding","getNodeDNSPreview"].includes(op.id) ? {description:"Initial domain binding preview only; no external DNS writes and no binding activation. Both reads and writes check ownership of the machine and DNS connection. Body binds node and connection revisions. Host comes from current node configuration; client cannot supply record ownership. Each POST refreshes the latest preview (not an idempotent execution command). Five-minute expiry, changed node/grant versions or revoked access invalidate reads. Reads include consumed=true once an operation has used the preview; do not offer it as a new confirmation. An existing prepared operation can still resume against its own preview. Use confirmNodeDNS for explicit initial creation; preview alone does not execute.",}:{}),
          ...(op.id === "resetMachinePairing" ? {description:"Invalidate credentials and return a paired or revoked server to pending. Keep nodes and usage. Read the new revision before enrollment."}:{}),
          ...(["getMachineDeleteImpact","deleteMachine"].includes(op.id)?{description:"Owner only. Preview affected nodes, subscriptions referencing the managed source, and DNS. Confirm the exact impact with If-Match. Deletion archives nodes, removes the managed source and revokes credentials. Usage, audit history, external DNS and host files remain."}:{}),
          ...(["archiveNode","getNodeArchiveImpact"].includes(op.id)?{description:"Owner-private node archival. GET impact checks current machine ownership; it returns pending DNS presence and retained record count, not provider credentials or record contents. Archive checks ownership and requires the current machine If-Match/node revision. Pending DNS operations block archival, including after impact was read. Bound records require retain_dns_records=true and remain at the provider; the active binding is detached and immutable history retained. Archival never deletes DNS, never clears pending operation locks, and does not prove the remote process has stopped. Commit rechecks pending operations and retention acknowledgement."}:{}),
          ...(op.id==="detachNodeDNSBinding"?{description:"Detach only the selected active binding of an active owned node; no provider I/O, record deletion or node configuration change. Checks current ownership of the machine and binding connection, including receipt replay. Body operation_id pins binding identity and retain_dns_records must be true; If-Match is the binding revision, not the node or machine revision. Idempotency-Key commits the immutable manual history and encrypted receipt with active binding removal in one transaction. Pending DNS operations block detachment. Local credential revocation does not prevent detachment. Same-key retries cannot detach a later binding. Read binding state after an unknown result; original intent remains immutable.",}:{}),
          ...(op.id==="getNodeDNSBinding"?{description:"Owner-private active binding and latest detached snapshot. Checks ownership of the machine and each returned binding connection, including replacements. No provider I/O; snapshots do not prove current DNS, propagation or node health. Reads remain available after node archive or local credential revocation. Provider IDs, versions and credentials are omitted.",}:{}),
          ...(op.id in dnsMutationResponses ? {description:"Preview or explicitly confirm an update/deletion of an existing owned binding. Preview input pins node, connection and binding revisions plus binding operation identity. GET rechecks current versions, permissions and five-minute expiry; consumed indicates a stored operation already used the preview. Preview contains safe address changes only, not provider IDs or fingerprints. Confirmation requires Idempotency-Key and action matching the preview; delete additionally requires acknowledge_dns_deletion:true. It can disrupt DNS-dependent clients, does not stop the server or immediately clear public DNS caches. Same-key replay preserves operation identity; after unknown outcome use shared DNS operation status/retry/recover. Confirmed updates/deletions atomically preserve prior snapshots. Reads and writes check ownership of the machine and binding connection.",}:{}),
          ...(op.id in dnsOperationResponses ? {description:"Owner-private initial DNS execution. Reads and writes check current machine and DNS connection ownership. Confirm accepts only preview_id, requires Idempotency-Key, atomically persists the operation and receipt, then executes once; replay keeps the operation ID and returns current status. After timeout/error GET latest status. Retry uses current operation revision in If-Match: prepared may submit once after fresh checks; submitting/unconfirmed/conflict only read and reconcile. Recover requires If-Match plus explicit connection_id and connection_revision. It only reads submitted unresolved operations, checks original and replacement grants at commit, requires the same zone/hostname, and uses the replacement connection for the resulting binding. It never changes original intent or resubmits. Cancel uses If-Match and Idempotency-Key and only releases prepared operations. Unknown results never automatically release the domain or repeat a write. confirmed means provider records matched the stored intent, not public DNS propagation or proxy health. The kind field distinguishes create/update/delete. Status, retry, cancellation and replacement-access recovery support all three stored operation kinds; confirmNodeDNS still prepares initial creation only. A confirmed deletion has confirmed_record_count=0 and historical evidence, not an active binding. No credentials, raw snapshots or fingerprints are returned.",}:{}),
          ...(op.id in dnsConnectionResponses ? {description:"Owner-private DNS connection metadata. Saving does not contact the provider or verify write permission. Tokens are write-only and encrypted; rotation requires the current connection revision. Revocation erases the stored token and stops new use, but does not revoke the provider token itself or remove DNS records. Members manage DNS connections they currently own. Replay preserves the original receipt without restoring an old credential."}:{}),
          ...(op.id === "setNodeDNSExpectation" ? {description:"Save only diagnostic expected addresses. If-Match is dns-expectation revision from GET, not machine or node revision; body node_revision binds the current node config. The current member must own the server. Idempotency-Key replays the prior receipt without restoring old settings. Empty family expects no records, both empty disable comparison. No DNS provider or proxy configuration changes."}:{}),
          ...(op.id === "previewGroupChange" ? { description: "只读预览分组名称、状态和可选完整名单的变更，或使用 action=delete 预览删除；删除提案通过 DELETE 提交，其余通过 PATCH。If-Match 为当前组版本。仅分组创建者可操作。仅汇总当前可见的分组分享，每页最多50条，total_sources 为授权内总数。next_cursor 非空时以 cursor 查询下一页，正文携带相同提案及首份 preview_token；状态变化返回409，必须从第一页重新预览，不能拼接不同时点的页面。计数表示授权变化，不能代表在线或实际分发，已发布的分组公告也随名单更新。返回 preview_token 随相同提案提交（删除用 DELETE，其余用 PATCH），在最终事务核验状态，变化返回409并重新预览。" } : {}),
          ...(op.id === "deleteGroup" ? { description: "删除分组，保留成员与来源。仅限分组创建者，要求 If-Match；先以 {action:delete} 预览，再携 preview_token 提交相同动作。最终事务删除名单、清理自己来源的该组引用并提升来源版本。通过其他分组获得的授权保留；只有该组授权的成员失去访问。确认过期返回409；已不存在的组在当前授权核验后返回成功，可安全重试丢失响应。" } : {}),
          ...(op.id === "updateGroup" ? { description: "仅限分组创建者，要求 If-Match。可选 member_ids 与名称在同一事务保存，名单替换且仅可含有效成员，最多100人；省略保持原名单，空数组清空。修改名单要求当前和目标均为 active，归档组先独立恢复。校验失败整次回滚。分组分享按当前有效名单自动更新，明确排除优先。" } : {}),
          ...(op.id === "revokeOtherSessions" ? {description: "退出本人除当前会话外的其他登录会话。需10分钟内认证的浏览器会话和幂等键，正文为空对象。同一当前会话和请求键重试返回原计数，保留首次执行后新建的会话。API Key 不可调用；不撤销 API Key 或订阅链接。"} : {}),
          ...(op.id === "listActivity" ? {description: "本人活动按时间降序分页。target 为当前授权下的对象元数据，失权/移除时为 null；按当前成员对目标资源的实际访问权显示。parent_id 指向节点的服务器或命名链接的订阅；version 为当前可读资产版本，不代表历史版本。结果按记录事件解释，recorded 不证明后台任务完成。同步终态的事件 id 等于任务 UUID，resource_id 为来源 ID。error_code 仅在当前有权读取来源时返回，否则为 null；历史事件不表示当前任务状态。"} : {}),
          ...(op.id === "listMySessions" ? {description: "本人有效登录会话，按登录时间降序分页。只返回独立公开 ID、登录方式、登录/到期时间和当前会话标记；不是在线设备。需浏览器会话，API Key 不可读。"} : {}),
          ...(op.id === "calibrateMachineTraffic" ? {description: "Set the provider’s used bytes for the current server cycle, or send null to clear. Use quota.period_start and quota.revision (If-Match) from getTraffic. Does not change subscription counters."} : {}),
          ...(op.id === "updateSourceRecord" ? {description: "仅手动/URL 来源可写记录；自建来源只读服务器同一份记录，通过 updateMachineRecord 与机器权限维护。"} : {}),
          ...(op.id === "updateSource" ? {description: "purposes 包含名称、可选节点标签和一个目标：hostname（完整域名）、suffix（本域及子域）或 cidr（IPv4/IPv6 网络起始地址与前缀长度），省略保留，空数组清除。record 省略时保留。自建来源不能改变记录，名称等编辑应省略 record；显式改变记录返回 source_kind_mismatch。"} : {}),
          ...(["listSources", "getSource"].includes(op.id) ? {description: "会话和有效 API Key 均以所属成员当前权限读取来源目录和详情。分享、排除及撤回在下次读取时生效，响应不包含上游地址或节点凭据。接收者读取他人来源时，sharing.groups 和 sharing.excluded_member_ids 均返回空数组。"} : {}),
          ...(op.id === "getPublicMember" ? { description: "有效会话及 Key 均可读取成员公开资料、调用者自己的有效分组标签及当前可见分享数。停用或不存在返回 404。" } : {}),
          ...(op.id === "updateMyProfile" ? {description:"Edit display name and optional biography. The read-only avatar_url comes from the linked GitHub account."} : {}),
          ...(op.id === "createGroup" ? { description: "任何有效成员均可创建自己的私有分组，管理员使用相同规则。" } : {}),
          ...(op.id === "setGroupMembers" ? { description: "仅分组创建者可用 If-Match 替换有效分组名单。分享和已发布的分组公告随名单变化。" } : {}),
          ...(["createNotice", "updateNotice", "publishNotice", "withdrawNotice", "listManagedNotices"].includes(op.id) ? { description: "限管理角色。全体公告可共同管理，分组公告仅创建者可管理，且只能选择自己当前有效的分组。" } : {}),
          ...(op.id === "listGroups" ? {description: "所有成员仅能列出自己的个人分组，包括管理员。member_ids 为有效组员；member_preview 最多三人的公开昵称与头像，按昵称/ID 排序。完整名单用 listMembers 的 group_id 并保留游标。"} : {}),
          ...(op.id === "updateSourceImportSettings" ? { description: "仅当前 URL 来源所有者可修改。If-Match 为来源 revision。保存设置不抓取、不改变当前节点/原 URL/最后检测格式；取消旧同步且最终禁止旧结果提交。upstream_headers 省略保留，{} 清空，否则替换全部；仅 User-Agent(256)/Accept(512)/Authorization(2048) 可打印 ASCII，值加密不回显，remote.header_names 仅含名称。HTTP 认证按 origin 参与严格名额关联，合并时重验全部受影响本地来源的当前归属。refresh_interval_seconds 省略保留委托，null 关闭，3600/21600/43200/86400 显式授权周期；会话委托退出后继续，Key 委托绑定原 Key 与来源当前归属，失效后须显式重新授权。所有者 remote.refresh 返回状态及预计时间，其他成员不返回委托信息。暂停刷新时可修改，归档/删除后拒绝。响应不确定先读当前来源，不盲目重放。" } : {}),
          ...(op.id === "updateSourceUpstream" ? { description: "只写新 URL。原 URL 不回显，空值无效；仅成功抓取/校验后原子更换。upstream_headers 省略保留，{} 清空，否则替换全部。若跨 origin 且已配置自定义头，省略会在抓取前返回 source_headers_origin_changed；明确清空或重新填写后才可继续，失败保留旧 URL/头/节点。同源重定向保留显式头，跨源重定向移除并不在返回原站时恢复。" } : {}),
          ...(op.id === "createSource" ? { description: "创建默认私有来源。可选 distribution 为初始 IP 策略，省略沿用关闭默认值。策略与来源原子保存，重复账户合并取严格策略并保留 IP 历史，受影响的已有本地来源均须属于当前成员。URL 来源可选 refresh_interval_seconds 为 3600/21600/43200/86400，默认 21600 秒，显式 null 使用手动刷新。周期委托与首次同步、来源归属原子保存，所有者 remote.refresh 返回实际计划。201 只表示已保存，remote.sync 为实际导入状态。响应丢失时以同一 Idempotency-Key 和完全相同正文重试；更改正文前先读取现有来源核对，避免重复创建。" } : {}),
          ...(op.id === "getSourceUsageSummaries" ? { description: "只读批量统计，正文 sources 为1至50个唯一 id/revision。每项必须属于当前调用者，每项来源均须属于当前调用者。整批校验，任一版本或授权变化返回409且不返回部分结果。复用单来源全量 summary（含自用）与账户共同策略/去重IP观测，不返回成员身份、订阅名称或IP。last_distributed_at 为全量记录最大时间，null 表示无记录。来源状态与账户版本在最终读取事务复核；读取不预留名额或增加分发记录。" } : {}),
          ...(op.id === "getSourceUsage" ? { description: "仅当前来源所有者可读取；站点管理角色不绕过所有权。summary 在成员分页前全量统计，含自用；authorization 是当前所有者/全圈/个人分组/无授权途径，is_excluded 独立于暂停/归档。current_access/access_reason 解释当前权限与来源状态，不保证连接健康。budget 为账户关联去重窗口计数与共同生效策略，不含源/账户身份或 IP；自建来源为 null。索引未就绪时计数可能不完整，满额只约束新 IP，不能推断某成员的 IP 或受限结果。observed_at 为响应读取时间，budget.observed_at/window_start 为独立名额观测时间与下界。读取不预留 IP 或增加分发记录，历史不代表实际在线/流量。" } : {}),
          ...(["previewSourceSharing", "saveSourceSharing"].includes(op.id) ? { description: "仅当前来源所有者可修改，只能引用自己的有效分组。distribution=null 不改 IP 策略；提供 distribution 时重验全部共用本地额度来源的归属。预览不保存，最多列出各 50 位变更成员；人数不含所有者，不代表在线或分发名额。分组分享的 groups 只提交每组的 id，访问随当前有效名单实时变化，显式排除优先。保存需要来源 If-Match；策略内 revision 单独校验。可提供相同提案的 preview_token 以核对预览状态。" } : {}),

          ...(op.id === "createApiKey" ? {description:"Use a recent signed-in session. Supply name and expires_in_days (1 through the site key_days limit, or explicit null for no expiry). Non-expiring keys return expires_at=null and retain current member permissions until revoked or access is disabled."} : {}),
          ...(op.id === "previewSubscriptionConfiguration" ? {description:"Render a redacted preview of the caller’s own current subscription using currently available sources and the bound personal assets. On a format-blocked 409, error.incompatible lists excluded names and protocols after rechecking access. Select another format. This read does not consume distribution capacity."} : {}),
          ...(op.id === "appendRecipeVersion" ? {description:"Append an immutable version. If-Match uses the asset revision returned by private list/version reads, not the content version or latest_version. Version numbers are never reused after deletion."} : {}),
          ...(op.id === "deleteRecipeVersion" ? {description:"Delete only an unbound, unshared fixed version. If-Match uses asset revision; Idempotency-Key is required. The last version must be removed through whole-asset deletion. Other versions and subscription bindings remain unchanged."} : {}),
          ...(op.id === "getRoutingRules" ? {description:"Active built-in service rules. Managers also receive the previous snapshot. Custom and template rules can reference builtin:exchanges or builtin:<service> using RULE-SET."} : {}),
          ...(op.id === "previewRoutingRules" ? {description:"Manager only. Validate a replacement or rollback and compare sets with previous. No write. Use the original If-Match for activation."} : {}),
          ...(op.id === "updateRoutingRules" ? {description:"Manager only. Atomically replace the service rules or roll back one revision. Effective on the next generation."} : {}),
          ...(op.id === "copyBuiltinRecipe" ? {description:"Create a private copy of the selected built-in version for the current member. Existing subscriptions keep their bindings."} : {}),
          ...(op.id === "copyRecipeShare" ? {description:"Copy the currently published version into a private asset owned by the caller. If-Match is the sharing revision. Replaying a completed copy checks current access to the copy, even after publication is withdrawn."} : {}),
          ...(op.id === "setRecipeSharing" ? {description:"Owner-only explicit publication of a fixed version. published_version=null withdraws future access; independent copies remain. If-Match is the sharing revision. Uploading does not change sharing."} : {}),
          ...(op.id === "cloneSubscription" ? {
            description: "Copy a subscription owned by the caller. Checks the original revision and current access to its sources before creating the copy.",
          } : {}),
          ...(["createSource", "updateSource", "updateSourceImportSettings", "updateSourceUpstream"].includes(op.id)
            ? {

              }
            : {}),
          ...(["previewBuiltinSubscription", "previewRecipeVersion"].includes(op.id) ? {
            description: "Read-only client trial. target selects the output renderer and defaults to Mihomo. List exports omit groups and rules. auto previews V2Ray. Reports incompatible protocols and validates the chosen renderer. The response omits connection credentials and does not consume a distribution slot.",
          } : {}),
          ...(op.id === "previewRecipeVersion" ? {"x-script-execution": {capability:"script_sdk_versions",version:"1",busy_status:503,retry_after_seconds:1}} : {}),
          ...(["createNodeProbe","cancelNodeProbe"].includes(op.id)?{}:{}),
          security,
          parameters,
          ...(request
            ? {
                requestBody: {
                  required: true,
                  content: { "application/json": { schema: request } },
                },
              }
            : {}),
          responses: {
            ...success,
            ...(["refreshSource", "updateSourceUpstream"].includes(op.id) ? {
              "202": jsonResponse("An existing runner has the source sync job. Read the source for progress.", "Ok"),
            } : {}),
            ...(op.id === "initializeInstance"
              ? { "201": jsonResponse("初始化成功", "SetupResponse") }
              : {}),
            ...Object.fromEntries(
              [400, 401, 403, 404, 409, 413, 429, 500, 503].map((n) => [
                String(n),
                jsonResponse(
                  "读取 error.code、retryable 和 request_id",
                  "ApiError",
                ),
              ]),
            ),
          },
        },
      };
      return paths;
    },
    {},
  ),
};

export function backendOpenAPI(env: Bindings) {
  if (env.DATABASE_PROVIDER !== "postgres") return openapi;
  return {
    ...openapi,
    paths: Object.fromEntries(
      Object.entries(openapi.paths)
        .map(([path, methods]) => [
          path,
          Object.fromEntries(
            Object.entries(methods).filter(([method]) =>
              backendAllows(env, method.toUpperCase(), path),
            ),
          ),
        ])
        .filter(([, methods]) => Object.keys(methods).length),
    ),
  };
}
