import type { zhCN } from "./zh-CN";
export const en: typeof zhCN = {
 heartbeat:{cached:"Showing data from the last successful update ({{time}}). Current status is unconfirmed.", checking:"Updating", failed:"Status update failed", hint:"The latest Agent status is unconfirmed. This page will retry automatically."},
 traffic:{upload:"Upload",download:"Download",partial:"Cycle history was partly pruned. Balance unavailable.",noReports:"No usage reports this month","title": "Traffic by member", "mine": "My traffic", "day": "Today", "month": "This month", "lifetime": "All time", "active": "{{value}} active this month", "left": "{{value}} left of {{limit}} · resets on day {{day}}", "over": "{{value}} over {{limit}} · resets on day {{day}}", "quota": "Cycle usage", "reset": "Reset day (UTC, capped at month end)", "hint": "Daily and monthly totals use UTC receipt time. All-time totals include archived nodes. The optional quota is informational and its reset day only affects the cycle balance.", "period": "Period", "nodes": "All nodes", "members": "All members", "empty": "No traffic for this selection", "total": "Total", "share": "Share", "error": "Traffic unavailable"},
 databaseBudget:{"postgresDescription": "This deployment uses PostgreSQL. D1 row-write protection does not apply; check database and Cloudflare usage in their provider consoles.","title": "Database write protection", "description": "Counts this project after protection is enabled, not remaining Cloudflare account quota. Ordinary work cannot use cleanup or recovery reserves. Deployment settings control quotas and batch sizes.", "mode": {"enforce": "Admission protection enabled", "off": "Write protection disabled"}, "reset": "Reference daily quota: {{quota}} rows, safety margin: {{margin}}%. Accounting uses UTC days. Next reset (display timezone): {{time}}. The current request has not settled yet.", "pools": {"reads": "Read request counters", "ordinary": "Ordinary work", "retention": "History cleanup", "recovery": "Management and recovery"}, "usage": "Charged {{spent}} · Held {{held}} · Budget {{limit}} rows", "tripped": "An operation exceeded its cost estimate. This pool is closed to new work. Check batch sizes and deployment budgets."},
 storageRetention:{watermarks:"The stop threshold must be at least 5 percentage points below the start threshold. Budget is clamped to the configured deployment profile limit.",title:"Automatic history retention",description:"Retain more history while storage is available. Reclaim the oldest eligible detail above the high watermark, stopping at the low watermark; Agent counts do not need manual retention settings.",enabled:"Enable automatic retention",usage:"Database: {{mb}} MB · effective budget {{budget}} MB (decimal MB)",protected:"Protection boundary: {{date}}. At least 8 days, the current UTC month and each runtime's latest baseline remain protected.",last:"Last check: {{date}} · reclaimed {{count}} detail records",safety:"Reclamation permanently removes old detailed samples while retaining receipt identity and cumulative baselines. Raising the budget cannot restore history. A budget below protected data triggers an alert; this does not guarantee Cloudflare quotas. Only Agent usage details are reclaimed.",truncated:"Automatic retention removed older detailed samples in this range. The curve may be incomplete; current day/month totals and cumulative counters remain protected.",status:{pending:"Above high watermark; waiting for the next background check",idle:"Below the cleanup threshold",reclaiming:"Reclaiming eligible history in bounded batches",protected:"Storage pressure remains; this batch contains protected data or no eligible details. Review the budget and workload.",disabled:"Automatic retention is disabled"},fields:{budget_bytes:"Database budget (MB)",high_percent:"Start cleanup at (%)",low_percent:"Stop cleanup at (%)",minimum_days:"Minimum detail retention (days, at least 8)"}},
 agentCapacity:{configured:"This site allows {{max}} paired Agents. {{remaining}} slots remain.",ledger:"Includes write protection overhead: {{writes}} reference DO written rows and {{requests}} DO requests per Agent per day, plus instance maintenance reserves.",shortBasis:"Assumes 1 node, up to 4 members and the default economy cadence per Agent. This is not a verified platform limit.",details:"View estimate assumptions and limits","loading": "Loading Agent budget", "unavailable": "Agent capacity could not be checked", "unavailableHint": "Retry before adding or pairing an Agent. The server still enforces pairing slots.", "free": "Free daily quota protection · estimated capacity", "paid": "Paid budget profile configured", "unconfigured": "Deployment budget profile is not configured", "count": "Suggested Agent limit: {{max}}. Paired: {{paired}} (including offline); reserved: {{reserved}}; remaining: {{remaining}}.", "basis": "Assumes 1 node and up to 4 members per Agent, control/heartbeat every minute and task/usage delivery about every 5 minutes; Daily planning envelope: {{writes}} written rows, {{reads}} read rows and {{requests}} requests per Agent, including cold-path allowance and retention, plus instance reserves and {{headroom}}% headroom.", "full": "No pairing slots remain. The server rejects new pairings. Revoke retired Agents or adjust the deployment profile first.", "workload": "Node or member counts exceed the reference workload. Review the higher expected usage first.", "configure": "An administrator must configure a Free or Paid budget profile. The Cloudflare plan is not detected automatically; no safe capacity is claimed while unconfigured.", "caveat": "A daily quota estimate from local measurements, not verified Free capacity. CPU peaks, total storage and full-day cloud usage remain unverified. Usage history keeps growing. Custom high-frequency Agents, subscriptions, other applications and retries consume additional quota; provider limits may still be reached."},
 siteDNS:{"checkHint": "The site manages records for this assigned domain. Check public DNS resolution here; the result does not verify TLS or proxy connectivity.","certificateHint": "DNS is configured after saving. TLS connectivity also requires a matching certificate; automatic issuance depends on the site certificate settings.","certificateWaiting": "The site will request a certificate using its configured CA environment after DNS is configured. Check this page for progress.", "certificateDisabled": "Automatic certificates are not enabled for this site. A matching certificate is still required before connecting.", "createHint": "Enter the server’s public IP. A stable domain will be allocated using {{template}} when you save.","editHint":"The assigned domain is retained. To change its destination, replace the server address with a public IP. DNS updates run after saving. TLS identity stays bound to the assigned domain.","title": "Automatic node domain", "waiting_address": "Waiting for confirmed public addresses", "pending": "DNS configuration queued", "submitting": "Submitting DNS records", "unconfirmed": "Checking the DNS operation result", "configured": "DNS records configured", "conflict": "DNS conflict requires review", "failed": "DNS configuration failed", "cleaning": "Cleaning up DNS records", "cleaned": "DNS records removed", "hint": "DNS configuration does not establish certificate readiness or node connectivity."},
 ssPlugin:{"title":"SS plugin","none":"No plugin","hint":"Match the upstream configuration. Plugins wrap TCP only; UDP still uses SS datagrams to the same upstream address and port. This configures an existing source, without installing server plugins.","mode":"Obfuscation mode","host":"Plugin Host (optional)","path":"WebSocket path","tls":"Enable plugin TLS","mux":"Enable plugin multiplexing","obfsHint":"simple-obfs TLS mode is obfuscation, not certificate-protected TLS. An empty Host uses www.bing.com. Surge supports this plugin only.","wsHint":"An empty Host uses the node address. With TLS it also sets the certificate name; verification stays enabled. Surge does not support this plugin.","version":"Protocol version","password":"Plugin shared password","keepPassword":"Leave blank to keep the saved plugin password. It is never read back or displayed.","newPassword":"Enter the upstream plugin password, separate from the SS password. Switching plugin type requires a new value.","fingerprint":"Client fingerprint","defaultFingerprint":"Client default","restlsScript":"Restls traffic padding rules","authHint":"Currently supported by Mihomo. sing-box and Surge reject this plugin explicitly. Host must match the upstream TLS name; certificate verification stays enabled. Restls rules use a bounded numeric format, not JavaScript.","requiredHost":"Plugin TLS Host"},
 tuic:{"relay":"UDP relay mode","relayHint":"native uses QUIC datagrams; quic relays UDP through reliable QUIC streams with additional overhead. This client connection setting does not change sharing slots or traffic quotas.","native":"native · Datagrams (default)","quic":"quic · Reliable streams","alpnHint":"Separate values with commas; order is preserved. Leave empty for h3. Managed nodes apply this to the server and subscriptions; external sources must match their upstream."},
 chachaPorts:{"hint":"Each member receives an independent key and a dedicated port in this node’s range. No TLS certificate is required. Clients use their own assigned port automatically.","rangeHint":"Leave blank for one member. Matching listener and published ranges support up to 64 members. Open the complete TCP/UDP range in the firewall or port mapping.","draftCapacity":"Member capacity after saving and Agent application: {{count}}.","draftWaiting":"Members waiting with this capacity: {{count}}. Expand the range to admit them.","title":"Member port capacity","capacity":"Port capacity","assigned":"Assigned members","waiting":"Waiting members","waitingHint":"Waiting members cannot obtain this node. Edit the node to expand its port range; existing subscription links can be kept.","sharingHint":"Some managed protocols allocate a separate port per member. If capacity is exhausted, existing assignments are retained and new members wait. The server owner can expand capacity in the node settings."},
 multiplex:{"enable":"Enable connection multiplexing","hint":"Reuse an authenticated connection for several streams. Requires compatible server and Mihomo or sing-box. Enable only when the server supports it. Surge is unsupported.","protocol":"Multiplex protocol","connections":"Maximum connections (optional)","padding":"Enable padding","brutal":"Enable TCP Brutal","brutalHint":"Requires Linux and the tcp-brutal kernel module. These are transport bandwidth parameters, not traffic quotas. Confirm support on your server before enabling.","up_mbps":"Upload (Mbps)","down_mbps":"Download (Mbps)","invalid":"Use whole numbers: 1–32 connections, bandwidth 1–1,000,000 Mbps."},
 ech:{"dns":"Look up ECH configuration via DNS","queryName":"ECH lookup domain (optional)","dnsHint":"Leave blank to use the node’s TLS server name.","enable":"Enable ECH","publicName":"ECH public name","client":"Public ECH configuration","serverHint":"Encrypts the server name in the TLS handshake and requires an ECH-capable client. The panel generates and privately stores keys. Changing the public name or re-enabling rotates keys; ordinary edits retain them.","clientHint":"Enter the upstream Base64 ECHConfigList. Only public client configuration is accepted here; do not enter server private keys. Clearing and saving removes ECH."},
xhttpExtra:{"title":"XHTTP advanced parameters","configured":"Configured","hint":"Optional Xray-style extra JSON, up to 32 KiB. Import a local file or upload through the node API. Parameters are validated and projected separately for the server and client; existing saved contents are not displayed.","file":"Import extra JSON","keepHint":"Advanced parameters are saved securely and retained during ordinary edits. Upload a file to replace them, or choose Clear to remove them when you save.","invalidFile":"Use a valid extra JSON object within 32 KiB. Unknown fields, unsafe TLS options and invalid ranges are rejected.","invalidMode":"These parameters do not match the selected XHTTP mode. Adjust the file or mode before saving.","replaceHint":"This local preview will replace the saved parameters after you save the node.","preview":"Imported extra JSON preview","clearing":"Advanced parameters will be removed when you save. Cancel leaves the saved configuration unchanged.","clear":"Clear advanced parameters","keep":"Keep saved parameters","reset":"Discard imported parameters"},

vlessEncryption:{"client":"Client encryption (optional)","sourceHint":"Paste the public encryption value supplied by the upstream. Leave blank or use none to disable. Never paste the server decryption value.","enabled":"Enable VLESS additional encryption","mode":"Encryption mode","rtt":"Handshake mode","authentications":"Authentication chain (in order)","authentication":"Authentication {{index}}","removeAuthentication":"Remove authentication {{index}}","addAuthentication":"Add authentication","managedHint":"The server generates and encrypts private keys. Ordinary edits preserve them; changing the authentication chain or re-enabling encryption creates new keys. Refresh client subscriptions after changes.","advanced":"Session and padding settings","reuse_seconds":"Minimum session reuse (seconds)","reuse_seconds_max":"Maximum session reuse (optional)","client_padding":"Client padding (optional)","server_padding":"Server padding (optional)","advancedHint":"Maximum must be at least the minimum, up to 86400 seconds. Leave padding blank for the core default. Padding uses probability-min-max segments separated by dots, alternating length and delay.","compatibility":"Requires a compatible Mihomo client; sing-box is unsupported. This is separate from TLS/Reality and does not replace either. 1-RTT is the default. With 0-RTT, the first request after a server reload may fail while the client resets its ticket; the next connection must handshake again.","summary":"VLESS additional encryption"},

sourceAliases: {unavailable:"Source unavailable",invalid:"Use a unique alias starting with a letter (letters, digits, _ or - only).",required:"Required source aliases: {{aliases}}","title":"Source aliases","hint":"An alias tells the plan which source to use. If it asks for daily, enter daily under the source you want. This does not rename the source or its nodes. Leave blank if the plan needs no alias.","label":"Source {{index}} alias"},
 mieru:{"trafficPattern":"Traffic pattern (optional)","patternHint":"Paste the Base64 traffic pattern exported by Mieru. Clients and server must use the same pattern. Leave blank for the default.",managedHint:"Mieru uses its own encrypted transport without a TLS certificate. Each member receives separate credentials.",listen_port_end:"Last listening port (optional)",server_port_end:"Last published port (optional)",managedRangeHint:"Leave blank for one port. Ranges start at the listening and published ports above, must contain the same number of ports, and allow at most 64 ports. Configure your firewall or port mapping for the entire range.","transportHint":"The transport between the client and Mieru server. Both TCP and UDP can carry application TCP and UDP requests.","udpHint":"Allow clients to forward application UDP requests through this node. Both server transports support this.","MULTIPLEXING_OFF":"Off","MULTIPLEXING_LOW":"Low","MULTIPLEXING_MIDDLE":"Medium","MULTIPLEXING_HIGH":"High","HANDSHAKE_STANDARD":"Standard handshake","HANDSHAKE_NO_WAIT":"Send immediately (0-RTT)","portRange":"Port range (optional)","rangeHint":"Use the upstream range. Its first port is recorded automatically; leave blank to use a single port.","multiplexing":"Multiplexing","handshake":"Handshake mode","default":"Client default"},
 naive:{http3:"Use HTTP/3 (QUIC)",udp:"Enable UDP over TCP",hint:"Naive uses TLS and individual accounts with a compatible sing-box client. HTTP/3 needs UDP access on the same port. UDP over TCP carries UDP destination traffic inside authenticated connections and requires server support."},
 reality:{noTLS:"No TLS",noTLSHint:"This connection uses no TLS layer. Match the upstream configuration; SNI, ALPN and certificates do not apply.","target":"Reality target address","managedHint":"Use a TLS 1.3 target and its SNI. The server generates and encrypts the key pair; clients receive the public key through their subscription.","security":"Connection security","publicKey":"Reality public key","shortID":"Short ID (optional)","fingerprint":"Client fingerprint","sourceHint":"Use the public key, Short ID and SNI supplied by the upstream. Reality uses TCP transport."},
 portHopping:{enabled:"Port hopping",ports:"Public UDP ports",interval:"Hop interval (seconds)",managed:"Clients rotate through these ports. Forward every listed public UDP port to this node’s listening port before enabling it for clients.",source:"Use the ports provided by the upstream. Separate ports with commas and ranges with a hyphen.",forwarding:"Forward all listed public UDP ports to this server’s UDP port {{port}}. Verify the forwarding on your firewall or load balancer."},
 obfuscation:{xplus:"XPlus obfuscation",enabled:"Salamander obfuscation",password:"Obfuscation password",preserve:"Leave blank to retain the existing password. Enter a password when enabling obfuscation for the first time.",managed:"The server generates and stores the password. Clients receive it through their subscriptions."},
 ss2022:{singleKeyHint:"Use one standard Base64 key encoding 32 bytes. This cipher does not accept a colon-separated key chain.",cipherChange:"Saving this cipher change rotates every member’s credential. Ask members to refresh their existing subscription links after saving.","keyHint":"Each key is standard Base64 encoding of {{bytes}} bytes. Join multiple keys with colons in the order provided by the upstream.","managedHint":"Server and member keys are generated automatically. Changing the cipher rotates member keys; clients need to refresh their subscription."},
 quicNode:{upload:"Client upload bandwidth (Mbps)",download:"Client download bandwidth (Mbps)",congestion:"Congestion control",uuidHint:"Leave blank when editing to keep the current UUID."},
 anytlsNode:{padding:"Padding scheme (optional)",paddingHint:"Leave blank for protocol defaults. Use one entry per line, such as stop=8. Sizes and the total per record are limited to 65535 bytes."},
 socksNode:{connectionHint:"SOCKS5 uses individual member accounts for TCP and UDP. With TLS, the certificate name must match the connection address."},
 httpNode:{authentication:"Use username and password",plainHint:"HTTP uses individual proxy accounts. Enable TLS to encrypt the client-to-server connection.",username:"Proxy username",tls:"Use TLS"},
 certificateRenewal:{"title":"Automatic renewal","active":"Enabled","disabled":"Off","attention":"Action needed","hint":"Renewals use the actual certificate lifetime and keep the existing certificate until a replacement is loaded.","next":"Next renewal: {{time}}","running":"A renewal task is recorded. Its progress is shown in the certificate task above.","requiresLoaded":"Complete one automatic certificate deployment before enabling renewal.","enable":"Enable automatic renewal","disable":"Turn off automatic renewal","confirm":"Confirm","enableHint":"Authorize future renewals for this exact node configuration, DNS access and issuer. Each renewal creates a separate task. Changes to permissions or configuration stop automatic progress.","disableHint":"Stop future renewals and further work on the current renewal task. The loaded certificate stays in place. Unresolved work may still require cancellation and cleanup.","errors":{"authorization_changed":"Configuration or access changed. Check the original settings before enabling renewal again.","execution_unavailable":"The original issuer is unavailable. Check its configuration.","renewal_failed":"The renewal needs attention. Inspect the original task; the previous certificate has not been automatically removed."}},
 certificateWorkflow:{applyProduction:"Automatically manage trusted certificate",productionWarning:"The site is configured for the production CA. This requests a publicly trusted certificate for the exact TLS name. Renewal runs automatically after installation. The current certificate stays in place during issuance.",environments:{staging:"Test CA",production:"Production CA"},completedHint:"This task completed with confirmed Agent receipt and required loading evidence. Current health is shown below.",cancelledHint:"Stopped. Original results were reconciled and validation records are settled. You can request another certificate.","cancel":"Stop certificate task","confirmCancel":"Confirm stop and cleanup","cancelHint":"Stop further issuance and deployment, then reconcile original results and clean the exact validation record. Unknown external results keep this task reserved. A certificate already selected for deployment cannot be stopped here; this does not roll back a loaded certificate.","stoppingHint":"Stopping new work and checking original results. The task remains reserved until validation records and in-flight results are settled.","title":"Automatic certificate task","apply":"Automatically manage test certificate","confirm":"Confirm automatic certificate management","warning":"This site currently uses the test CA. Ordinary clients may not trust this certificate. Issuance, installation and renewal run in the background. The current certificate stays in place during issuance.","connection":"DNS access for the exact TLS name","noConnection":"No matching access on this page. Browse the next page or add access for this TLS name in the DNS section below.","more":"Next access page","first":"Back to first page","resume":"Continue original task after fixing the issue","states":{"active":"In progress","attention":"Action needed","cancel_requested":"Stopping","completed":"Completed","cancelled":"Cancelled","failed":"Failed"},"stages":{"preparing":"Waiting for the Agent certificate request","order":"Preparing the original order","dns":"Configuring domain validation records","challenge":"Waiting for domain validation","cleanup":"Cleaning validation records","issuance":"Waiting for issuance","delivery":"Waiting for Agent receipt","loading":"Checking current Agent loading"},"errors":{"authorization_changed":"Authorization, node configuration or expiry changed. Check the original task first.","stage_budget_exhausted":"This stage reached its retry limit. Fix the issue before continuing the original task.","authorization_failed":"Domain validation failed. Check DNS and validation records.","execution_unavailable":"Execution is unavailable. Check the original result before continuing."}},
 operations:{"onDemand": "On request", "guidance": {"queued": "Waiting for the background runner. Refresh later for the result.", "running": "The background runner has started. Refresh later for the result.", "pending": "Waiting to check the currently saved configuration.", "unknown": "The final result is unconfirmed. Check the audit trail before deciding what to do next."},unavailable:"Unavailable","showAll":"Show all tasks","title":"Operations and tasks","description":"Inspect execution records, locate failures, and control supported tasks.","kind":"Task type","all":"All types","refresh":"Refresh","components":"Components","fetcher":"Source fetcher","scripts":"Script runner","generation":"Generation scheduler","agents":"Paired servers","configured":"Configured","unconfigured":"Not configured","scheduled":"Scheduled","observation":"Sampled at {{time}}. Configuration is not a health check; paired servers are not an online count.","kinds":{"sync":"Source sync","generation":"Subscription generation","script":"Script execution"},"states":{"unknown":"Completion unknown","queued":"Queued","running":"Running","pending":"Pending","succeeded":"Succeeded","failed":"Failed","cancelled":"Cancelled"},"times":"Started: {{start}} · Finished: {{end}}","error":"Error code","cancel":"Cancel task","retry":"Queue again","empty":"No matching execution records.","boundary":"Syncs are individual tasks; generations show the latest state of the current configuration. Scripts retain seven days of execution metadata and cannot be replayed or interrupted here. Missing completion does not prove a script is still running.","cancelImpact":"Cancellation prevents this sync from committing its result. An upstream request already sent cannot be recalled. Future automatic refreshes remain enabled.","retryImpact":"Queue the current subscription configuration again, subject to source access and usage budgets. This does not replay old configuration or bypass quarantine.","back":"Back"},
 governance:{"adminReleaseNext": "An administrator can release quarantine. The source owner then reviews the source and resumes distribution.", "ownerReviewNext": "Waiting for the source owner to review and resume distribution.", "recordState": "Source record: {{state}}","title":"Resource governance","hint":"Review source sharing and errors, quarantine problematic sources, and let their owners resolve them.","search":"Search sources or owners","state":"Governance status","all":"All statuses","searchButton":"Search","source":"Source","owner":"Owner","sharing":"Sharing","actions":"Actions","empty":"No matching sources.","quarantine":"Quarantine source","release":"Release quarantine","states":{"quarantined":"Quarantined","review":"Owner review required","clear":"Not quarantined"},"boundary":"Only governance metadata is shown here, never private subscription URLs, node credentials, or configuration. Quarantine cannot recall third-party credentials already downloaded; managed node permissions take effect after the Agent syncs.","target":"Source: {{name}}","quarantineImpact":"Quarantine pauses refreshing and distribution, cancels pending syncs, and forces dependent subscriptions to be checked again. The owner can still inspect and repair the source.","releaseImpact":"The source stays paused after release until its owner reviews and resumes it. Sharing and previously issued credentials are not automatically restored.","changed":"The source status changed. Close this dialog and choose an action again.","reason":"Reason","reasonHint":"Explain the reason and required action. The source owner can read this message; maximum 500 characters.","ownerQuarantined":"An administrator paused refreshing and distribution. Resolve the stated issue and ask an administrator to release quarantine.","ownerURLReview":"Quarantine was released. Resume refreshing and complete a new sync, then review the content before resuming distribution.","ownerReview":"Quarantine was released, but distribution remains paused. Review the nodes and sharing scope before confirming distribution."},
 usageSettings:{"title":"Usage and limits","description":"Inspect recorded PalsProxy usage and control resource and execution budgets.","refresh":"Refresh usage","day":"Daily budgets reset at 00:00 UTC. Failed executions also count.","sampled":"Sampled: {{time}}","current":"Sources {{sources}} · Subscriptions {{subscriptions}} · Active build leases {{builds}} · Content storage {{bytes}} bytes","observation":"These are instance measurements, not Cloudflare billing, upstream traffic or online devices.","groups":{"resources":"Resources and refresh","execution":"Execution and request budgets","storage":"Content storage"},"metrics":{"builds":"Builds today","fetches":"Fetches today","scripts":"Scripts today","requests":"Business requests today"},"fields":{"sources_per_member":"Sources per member","subscriptions_per_member":"Subscriptions per member","refresh_minutes":"Minimum automatic refresh interval (minutes)","concurrent_builds":"Concurrent build limit","daily_builds":"Daily builds","daily_fetches":"Daily fetches","daily_scripts":"Daily script executions","daily_requests":"Daily business requests","content_bytes":"Content storage limit (MiB)"},"notes":{"sources_per_member":"Undeleted manual and URL sources, including archived records. Managed node sources are excluded.","subscriptions_per_member":"All saved subscriptions, including paused ones. Deletion releases capacity.","refresh_minutes":"Automatic refreshes are spaced from the most recent fetch for that source. You can refresh manually at any time.","concurrent_builds":"Current valid build leases, not total Worker concurrency. Lowering this does not cancel existing leases.","daily_builds":"Counts admitted background generation attempts, including failures.","daily_fetches":"Counts attempts to fetch upstream content, including failures.","daily_scripts":"Isolated script calls in previews, generation and downloads. Plain templates do not count.","daily_requests":"Business API calls passing identity and scope checks, and valid subscription downloads. Budget denials do not count; later failures are not refunded.","content_bytes":"1 MiB = 1,048,576 bytes. Includes encrypted snapshots, asset versions and generated content, including retained history. Excludes metadata and indexes."},"reduced":"You are lowering limits. Review the impact.","impactTitle":"After saving","impact":"Lower limits do not delete resources or interrupt admitted tasks. Further creation or execution is blocked when usage exceeds the new allowance. Archiving, pausing and failures do not refund usage.","recovery":"Daily counters reset on the next UTC day. Raise a budget to restore admission. Authentication and administration remain reachable when the business request budget is exhausted."},
 notices:{"adminTitle":"Announcements","title":"Circle notices","adminHint":"Prepare a draft, choose its audience, then publish it in the site.","readerHint":"Only currently visible published notices appear. Refreshes every two seconds; withdrawn notices disappear on the next refresh.","refresh":"Refresh notices","create":"New announcement","edit":"Edit draft","editorHint":"Saving creates a draft, not a publication. Body text is plain text, up to 3,000 characters.","titleField":"Announcement title","bodyField":"Announcement body","audience":"Audience","all":"All members","groups":"Selected groups","selected":"{{count}} groups selected","saveDraft":"Save draft","draft":"Draft","published":"Published","withdrawn":"Withdrawn","neverPublished":"Not published yet","publishedAt":"Published: {{time}}","withdrawToEdit":"Withdraw before editing. Publish again after saving.","withdraw":"Withdraw","publish":"Publish","withdrawHint":"New member requests will no longer see this notice. Already read content cannot be recalled.","publishHint":"The selected audience will be able to read the full body in the site. Check the content and audience.","empty":"No notices to display."},
 accessSettings:{"title":"Registration and access","description":"Manage how friends join and how long new sessions and keys remain valid.","inviteOnly":"Public registration is closed. Joining requires an invitation.","members":"Current members: {{count}}.","readOnly":"Only the site owner can change these policies.","invitation_days":"New invitation lifetime (days)","member_limit":"Member limit","session_days":"New session lifetime (days)","key_days":"Maximum new API Key lifetime (days)","invitations_enabled":"Accept invited members","member_invitations":"Allow members to create their own invitations","password_allowed":"Allow email and password login","github_allowed":"Allow GitHub login","environmentBlocked":"Deployment configuration disables this method or it is not configured. The panel cannot override it.","impactTitle":"What changes after saving","impact":"Lifetimes apply only to new invitations, sessions and keys. Existing credentials are never extended. Lowering the member limit preserves members and stops new joins when full. Disabling a login method invalidates its existing sessions.","recovery":"You cannot disable your current session method or the last usable owner login method. Sign in using another method first. Deployment errors require operator recovery.","invitesDisabled":"Current policy does not allow you to create invitations. You can still review and revoke existing invitations."},
 adminAudit: {"chooseMember":"Filter by member","chooseMemberHint":"Search by nickname and select the member whose actions you want to see.","selectedMember":"Selected member","clearMember":"Clear member filter",task:"Related task",revision:"Resource version",filter:"Filter","title":"Audit log","description":"Review actions across the circle by actor and resource. Recorded results do not describe current task state.","actor":"Actor ID","system":"System or historical account","onlyActor":"Filter by actor","allResults":"All results","details":"View details","safeDetails":"Read-only metadata excludes credentials, raw configuration and private subscription content. Missing request references are not inferred from event IDs.","event":"Event ID","object":"Resource ID","action":"Action","request":"Request reference","error":"Error code","unrecorded":"Not recorded"},
 adminOverview: {"inventory":"Site counts","recentFailures":"Recent sync failures","failureWindow":"The five latest failures within 24 hours. Counts refer to tasks, not distinct sources.","noFailures":"No sync failures recorded in the last 24 hours.","inspectTask":"View task","title":"Administration overview","hint":"See sources, servers and tasks that need attention.","refresh":"Refresh counts","sampled":"Sampled: {{time}}","manage":"Manage","active_members":"Active members","suspended_members":"Suspended members","active_invitations":"Available invitations","sources":"Sources","subscriptions":"Subscriptions","machines":"Server records","paired_machines":"Paired servers","sync_pending":"Pending sync tasks","sync_failed_24h":"Failed syncs in 24 hours","notes":{"active_members":"Members with active status; not online users.","suspended_members":"Currently suspended members.","active_invitations":"Unused, unrevoked and unexpired. Administrators see their own invitations; owners see all.","sources":"Undeleted sources, including paused or archived records.","subscriptions":"Saved subscriptions including paused ones.","machines":"All server records including pending and revoked pairing.","paired_machines":"Credential pairing only; not heartbeat, listener or protocol health.","sync_pending":"Currently queued or running source sync tasks.","sync_failed_24h":"Sync tasks finished with failure in the last 24 hours, not distinct failed sources."}},

 siteSettings: {basic:"Basic information",intro:"Make this space your own.",cancel:"Cancel",helpLink:"Help and support","site_name":"Site name","description":"Description","help_url":"Help link (HTTPS, optional)","timezone":"Default timezone (for example Asia/Shanghai)","default_language":"Default language","preview":"Preview before saving","defaultsHint":"The site language does not override the user’s selected language. Dates use the site timezone."},

  inviteAdmin: {
    reveal: "Recover link",
    link: "Invitation link",
    recoveryHint:
      "Only the creator can recover an unused active invitation within 24 hours, with a login within 10 minutes. If unavailable, revoke and create a new invitation. Closing clears the link.",
    creator: "Created by",
    created: "Created",
    used: "Used",
    unused: "Not used",
  },

  memberAdmin: {"details":"{{name}} · User details","viewDetails":"Details","metadataOnly":"Account metadata only. Administration does not grant access to private nodes or subscriptions.","accountId":"Account ID","sessions":"Valid sessions","keys":"Valid API keys","credentialsHint":"Counts include currently usable, unexpired credentials only. Devices, tokens and private configuration are not shown.","readOnly":"This account is read-only here. Unbound accounts must finish signing in; only owners can change management roles.","lastOwner":"This is the last active owner and cannot be suspended or demoted. Assign another owner first.","publicProfile":"View public profile","close":"Close",joined:"Joined",
    currentState: "Current: {{status}}",
    afterSave: "After saving: {{status}}",
    memberAffected: "{{name}}",
    otherMembers: "Other members",
    suspendImpact: "Sign-in will be blocked. Existing sessions, API keys and subscription links will stop working immediately.",
    suspendShares: "Sources shared by {{name}} will become unavailable. Sources shared by other active members will still be available.",
    restoreImpact: "They can sign in again. Old sessions, API keys and subscription links will remain revoked.",
    restoreShares: "Sources shared by {{name}} will be available again according to their current sharing settings.",
    roleImpact: "The role will change from {{from}} to {{to}}.",
    suspendMember: "Suspend {{name}}",
    restoreMember: "Restore {{name}}",
    accountInformation: "Account information",
    allRoles: "All roles", allStates: "All statuses" },

  automationTasks: {
    title: "Tasks for your agent",
    sources: {
    dynamicGroupsHint: "Sharing includes current and future members of selected groups. Exclusions take priority.",
      title: "Sources",
      permissions:
        "Use your key to add and maintain your sources, including their sharing settings.",
      prompt:
        "Read this instance’s capabilities and OpenAPI first. Add the subscription URL supplied privately on my machine as a private source. Check synchronization; retain the source and explain any failure. Never log the URL or node credentials.",
    },
    subscriptions: {
    revoked: "Revoked",
      title: "Subscriptions",
      permissions:
        "Use sources you can currently access to create your own subscription and retrieve its default link.",
      prompt:
        "Create a subscription from my selected sources. Verify supported client formats and source access first; use the single-submit flow with a default link. For an existing subscription, show source-change impact and await confirmation before saving. Deliver links securely.",
    },
    assets: {
      title: "Routing library",
      permissions:
        "Use your key to upload and test personal scripts with sources available to you. Review the result before applying it to your subscriptions.",
      prompt:
        "Read the skill and instance capabilities. For an existing plan, fetch the exact recipe_id and version I provide. Check the script or template locally. Add a description for the plan and each parameter, with examples and default behavior. Upload a new version and preview with my selected sources. Show results and omissions. Wait for my confirmation before applying and keep the subscription link.",
    },
    machines: {
      title: "Endpoints",
      permissions:
        "Use your key to manage servers and DNS connections you own.",
      prompt:
        "Inspect the selected server’s heartbeat, applied configuration, node traffic and certificate observations. Distinguish stale data from zero. Explain impact before authorized changes and check Agent ACK afterwards. Saved configuration is not proof of application; do not claim unavailable issuance or renewal flows work.",
    },
  },

  keyResources: {
    namesHint: "Names reflect your current account’s directory access, not permission to perform every action with this key.",
    namesError: "Could not refresh resource names. Previous names are hidden.",
    retryNames: "Retry names",
    namesUnknown: "Name not confirmed",
    namesUnavailable: "Not in the currently accessible directory",
    namesLoading: "Loading name…",
    selected: "{{count}} selected",
    inspect: "Resource IDs",
    noExisting: "No existing resources selected.",
    createHint: "May create resources when the action scope allows it. Only resources created by this key are added automatically.",
    idHint: "Exact authorized IDs. A saved grant does not restore a deleted resource or override current access.",
    account: "Personal account",
    administration: "Administration",
  recipes: "Templates / scripts",
    groups: "Groups",
    machines: "Servers",
    subscriptions: "Subscriptions",
    sources: "Sources",
    members: "Members",
    dns_connections: "DNS connections",
    createAllowed: "Creation allowed",
    scopeHint:
      "The resources selected here limit this key’s extra permissions.",
  },

  automationGuide: {
    download: "Download skill",
    verifyInstall: "Ask your agent to read palsproxy/SKILL.md and report the instance URL and available operations without making changes. If it cannot load the skill, provide the extracted SKILL.md path explicitly.",
    neverUsed: "No record",
    lastUsed:
      "Last authenticated request: {{date}}; this does not imply operation success",
    title: "Connect your coding agent",
    description:
      "Your agent and the website use the same APIs. Check which operations this instance supports before connecting.",
    capabilities: "Instance capabilities",
    install:
      "Download and extract the skill archive. Place the entire palsproxy folder in the skill directory supported by your agent; keep references beside SKILL.md. Reload the agent’s skills if required.",
    configure:
      "Set the instance URL and create a key. Your key uses your current account permissions.",
    discover:
      "Ask your agent to read capabilities and OpenAPI first to confirm supported actions, parameters and version requirements.",
    review:
      "Preview and review results before explicitly applying them. Re-read the current version after conflicts; check grants after authorization failures instead of blindly resubmitting.",
    secret:
      "The Key is shown only once. Supply it through private local configuration; do not paste it into chat, commit it to Git or log it.",
    resources: "{{count}} selected resources",
  },

  keyPresets: {
    machineManage: "Maintain server nodes",
    label: "Choose permissions by task",
    custom: "Custom permissions",
    sources: "Maintain sources",
    subscriptions: "Subscription history and extra links",
    machines: "Read server status",
    hint: "Switching presets clears selected resources and creation grants.",
  },

  dnsMutation: {
    update: "Update DNS records",
    delete: "Delete DNS records",
    hint: "Review provider records before confirming this change. Previewing does not change DNS.",
    preview: "Review changes",
    confirm: "Confirm change",
    back: "Back to edit",
    before: "Before",
    after: "After",
    unchanged: "The current records already match. No change is needed.",
    deleteWarning:
      "Deleting these managed records may prevent clients using this hostname from connecting. It does not stop the server or immediately clear public DNS caches. To stop management while keeping records, use “Detach DNS binding”.",
    acknowledge:
      "I confirm deletion of these DNS records and understand it may affect client connections.",
    uncertain:
      "The result is not confirmed. Retry the original request or return to the saved operation status; do not create another change.",
    accessRequired: "DNS access is revoked. Restore valid access first.",
    pending:
      "Refresh and resolve the current DNS operation before changing the binding.",
    resumeHint:
      "Continue the same unsubmitted operation without creating another change.",
    resumeError:
      "Return and refresh the operation status before submitting or checking the result again.",
    changes: {
      create: "Add record",
      update: "Change record",
      delete: "Delete record",
    },
  },
  dnsMutationStatus: {
    consumed: "Used preview",
    consumedHint:
      "This preview has already been used by an operation and cannot be confirmed again. It preserves the original proposal; see the operation status below for current results.",
    preparedHint:
      "The change is prepared but has not been submitted. Confirm through its change preview, or cancel this operation.",
    deleted: "Deletion confirmed",
    deletedHint:
      "Read-back confirmed the managed records were absent and the previous snapshot was saved. Public DNS caches may persist; the server is not stopped.",
    kinds: {
      create: "Create records",
      update: "Update records",
      delete: "Delete records",
    },
  },
  dnsDetach: {
    title: "Detach DNS binding",
    hint: "Stop managing this binding while keeping external DNS records and historical evidence. Node configuration and connections are not changed.",
    recordsRemain:
      "These records will not be deleted at the provider. A future binding must check existing records and will not adopt them automatically.",
    confirm: "Detach and keep records",
    uncertain:
      "The detach result is not confirmed. Retry the original request; a later binding will not be detached.",
    retry: "Retry original detach",
    detachedHint:
      "The active binding was manually detached without requesting external DNS deletion. This is the last confirmed snapshot, not proof that these records still exist.",
  },
  dnsBinding: {
    deleted: "Latest DNS deletion",
    deletedAt: "Deletion confirmed: {{time}}",
    deletedHint:
      "Provider read-back confirmed these managed records were absent. This is the snapshot before deletion; public DNS caches may persist and the server is not stopped.",
    title: "DNS binding records",
    active: "Active binding",
    detached: "Latest detached binding",
    empty:
      "No managed binding is recorded. Manually configured DNS is not adopted automatically.",
    connection: "Connection: {{name}}",
    accessSaved: "Saved access",
    confirmedAt: "Records confirmed: {{time}}",
    detachedAt: "Detached: {{time}}",
    snapshotHint:
      "This is the last confirmed provider snapshot. It does not prove current DNS, propagation or node health.",
    detachedHint:
      "Archiving detached the active binding without requesting external DNS deletion. This is historical evidence, not proof that these records still exist.",
    changed:
      "The node configuration changed. This binding snapshot belongs to an earlier version; review the connection settings.",
  },
  nodeArchiveImpact: {
    affectedMembers_one: "{{count}} member may be affected.",
    affectedMembers_other: "{{count}} members may be affected.",
    changed:
      "The endpoint or server changed. Close and refresh before checking again.",
    pending:
      "This endpoint has an unfinished DNS operation. Cancel an unsubmitted operation or reconcile a submitted result before archiving.",
    resolve: "Open connection and certificate settings",
    retained:
      "Archiving detaches the active binding and keeps evidence of {{count}} DNS records. Provider records will not be deleted.",
    acknowledge: "I understand that archiving does not delete DNS records",
    unavailable:
      "The endpoint cannot be archived in its current state. Refresh its details.",
  },
  dnsRecovery: {
    previewUnavailable:
      "The original preview is no longer available. Use the saved operation status below. Do not create new changes to check an earlier operation.",
    title: "Check the original operation",
    use: "Check with this connection",
    hint: "Read the original operation’s records without adding or overwriting DNS. The connection must allow the same zone and hostname. Access and versions are checked again before saving.",
    submit: "Check original operation",
    unknown:
      "The result is unconfirmed. Close and refresh the status, then choose valid access to check again. DNS will not be written again.",
    back: "Back and refresh",
    help: "Access changed or expired? Expand the connections below and use valid access to check the original operation.",
  },
  dnsOperation: {
    changedRecovery:
      "The node configuration changed. This checks the original domain and records only; it does not write DNS again or overwrite the current node configuration.",
    title: "DNS operation status",
    confirmedPreview: "Confirmed preview",
    updated: "Status updated: {{time}}",
    changed:
      "The node configuration changed. This operation cannot continue. Review the saved status.",
    stale:
      "The preview expired or the configuration changed. Cancel an unsubmitted operation before generating a new preview.",
    resume: "Continue confirmation",
    cancel: "Cancel unsubmitted operation",
    recover: "Check provider records",
    empty: "No DNS changes have been submitted.",
    confirm: "Confirm DNS changes",
    regenerate:
      "This operation was cancelled. Generate a new preview to continue.",
    cancelHint:
      "Cancel only an operation that has not been submitted. Provider records will not be deleted.",
    confirmHint:
      "The selected connection will add these records. Access, configuration and existing records are checked again before submission.",
    uncertain:
      "The request result is not confirmed. Read the saved status before creating another operation.",
    retrySame:
      "No completed result was found for this request. Retry the original request with the same request identifier.",
    checkResult: "Read operation result",
    backRefresh: "Back and refresh",
    retryOriginal: "Retry original request",
    confirmCancel: "Confirm cancellation",
    confirmWrite: "Confirm and write DNS",
    states: {
      prepared: "Awaiting submission",
      submitting: "Checking submission result",
      unconfirmed: "Result unconfirmed",
      conflict: "Records do not match",
      confirmed: "Records confirmed",
      cancelled: "Cancelled",
    },
    hints: {
      prepared:
        "The operation is saved but has not been submitted to the provider.",
      submitting:
        "Submission has started. Check provider records instead of creating another operation.",
      unconfirmed:
        "Provider records do not fully match yet. Checking reads records without writing again.",
      conflict:
        "Provider records differ from this operation. Review external changes. The operation remains reserved and records will not be overwritten.",
      confirmed:
        "Verified {{count}} records and saved the binding. This does not prove global DNS propagation or node connectivity.",
      cancelled:
        "The unsubmitted operation was cancelled. No DNS records were deleted.",
    },
  },
  dnsPreview: {
    refresh: "Refresh DNS preview",
    latest: "Latest DNS preview",
    title: "Preview DNS changes",
    hint: "Check access and existing records before reviewing proposed additions. DNS will not be changed.",
    hidden:
      "The new check is not confirmed. The previous preview is hidden; refresh to read the last saved result.",
    empty:
      "No preview is available. Expand the connections below and choose one that includes this hostname.",
    expired:
      "This preview expired or the configuration changed. Generate a new preview.",
    blocked: "Conflicts found",
    ready: "Proposed additions",
    checked: "Checked: {{time}}",
    add: "Add",
    auto: "automatic",
    notApplied:
      "These are previewed changes. See the operation status below for execution results.",
    addressHint:
      "Enter the server's public inbound addresses, one per line. An observed outbound address may not accept inbound connections.",
    ttl: "TTL (seconds)",
    validationHint:
      "At least one address, up to 16 per family. TTL: 1 (automatic) or 60–86400 seconds.",
    checking: "Checking…",
    conflicts: {
      unsupported_zone: "The zone is inactive or does not support this setup.",
      delegation: "An ancestor delegates or redirects this hostname.",
      external_record:
        "Existing external records require review at the provider. They will not be overwritten automatically.",
      invalid_snapshot: "The record snapshot is incomplete. Check again.",
      outside_zone: "The hostname is outside the selected zone.",
      managed_record_changed: "Managed records were changed externally.",
    },
  },
  dnsCredentials: {
    list: "Saved DNS connections",
    title: "DNS connections",
    help: "Private provider credentials can be reused by your nodes. Sharing nodes does not share these credentials.",
    hint: "Save Cloudflare access, preview records and confirm changes here.",
    add: "Add Cloudflare access",
    show: "View my connections",
    hide: "Hide connections",
    empty: "No saved DNS connections.",
    saved: "Saved · not verified",
    revoked: "Revoked",
    allowed: "Allowed domain names",
    includesHost: "This connection allows {{host}}.",
    otherHost: "This connection does not allow this node’s current address.",
    rotate: "Replace token",
    revoke: "Revoke access",
    created: "Connection saved. Provider permissions have not been checked.",
    previous: "Previous",
    next: "Next",
    createHint:
      "Store a private Cloudflare API token for one zone and explicit domain names. Saving does not verify permissions or change DNS.",
    rotateHint:
      "Replace the stored token for this connection. Its allowed zone and names stay the same.",
    namesHint:
      "One full domain name per line, within the zone above. Wildcards are not supported. This is an access allowlist, not a DNS record preview.",
    token: "Cloudflare API token",
    tokenHint:
      "Use a token limited to this zone with Zone Read and DNS Edit permissions. It is encrypted and never shown again; do not use a global API key.",
    uncertain:
      "The result is not confirmed. Keep the original fields and retry this request. If you close now, check your saved connections before creating another.",
    retry: "Check save result",
    revokeHint:
      "Revoke “{{name}}”? This removes its stored token from PalsProxy and blocks new use. Existing DNS records remain. The original Cloudflare token must be revoked at Cloudflare if needed.",
    confirmRevoke: "Revoke stored access",
    fields: {
      name: "Connection name",
      zone_id: "Cloudflare zone ID",
      zone_name: "Zone domain",
    },
  },
  assetSharing: {
    uncertain:
      "The copy result is uncertain. Check the same request, or close and inspect My plans before creating another copy. The name is locked for this retry.",
    retry: "Check copy result",
    catalog: "Shared in circle",
    catalogHint:
      "Browse explicitly shared fixed versions. Copy one to your library before testing and applying it.",
    title: "Share this asset",
    private: "Only you can access this asset",
    published: "Version {{version}} is shared with the circle",
    pinned:
      "Uploading a new version does not publish it. Active circle members can view and copy the shared version.",
    publish: "Share version {{version}}",
    withdraw: "Stop sharing",
    publishHint:
      "Share the code and parameter definitions of version {{version}} with the circle? Review the code first. New uploads remain private; copies already made cannot be recalled.",
    withdrawHint:
      "Others will no longer be able to view or copy this shared version. Independent copies already in their libraries remain available.",
    empty: "No shared assets are available to you.",
    author: "By {{name}}",
    copy: "Copy to my library",
    copyHint:
      "Copy only this fixed version’s code and parameter definitions, not the author’s subscriptions, source bindings or connection credentials. The copy is private and still needs testing and explicit application.",
    copyName: "Copy name",
  },
  recipeApplication: {
    uncertain: "The result could not be confirmed. Check the refreshed list before applying again.",
    open: "Update subscriptions using this recipe",
    description: "Check which subscriptions will change. If any subscription fails validation, all keep their current settings.",
    empty: "No subscriptions need this update.",
    apply: "Update listed subscriptions",
  },
  assetApply: {
    before: "Current binding",
    after: "Proposed binding",
    kept: "Other stage retained",
    selectAction: "Choose",
    open: "Apply to a subscription",
    hint: "Choose a subscription and preview the new plan before applying it.",
    choose: "Choose a subscription",
    empty: "No subscriptions available yet.",
    select: "Choose {{name}}",
    target: "Target subscription: {{name}}",
    preserve:
      "This replaces the current plan. Your sources, node selection, links and pause status stay the same.",
    parameters:
      "A different asset or version starts with its parameter defaults. The same asset and version keeps existing parameters. Adjust them below if needed.",
    preview: "Preview proposed configuration",
    previewHint:
      "Test with the target subscription’s current sources and selection rules. Preview does not save or reserve distribution capacity; saving checks again.",
    apply: "Confirm application",
    confirm:
      "Apply the previewed processing configuration to “{{name}}”? All its links use the new configuration on subsequent downloads. Links and pause status are preserved.",
    conflict:
      "The subscription changed. Read and reload the latest configuration, then preview and confirm again. Nothing is overwritten automatically.",
    uncertain:
      "The save result could not be confirmed. Read the latest configuration to check it before applying again.",
    refresh: "Reload and review",
    unchanged:
      "This subscription already uses this version and parameters. No update is needed.",
    success:
      "Processing configuration applied. Subscription links are unchanged.",
  },
  historyRestore: {
    title: "Restore this configuration",
    hint: "Restore creates a new configuration revision. Links, pause settings and cost records stay unchanged; downloads still check current distribution limits.",
    confirm:
      "Restore “{{name}}” using the differences shown? Current sources and processing versions will be checked again before saving. This affects all links for this subscription.",
    refreshRequired:
      "This comparison can no longer be submitted. Cancel the confirmation, refresh the comparison and review the new result.",
    uncertain:
      "The result could not be confirmed. Retry the same request to retrieve its result without restoring twice. If you close this panel, check update history before trying again.",
    retry: "Check restore result",
    success: "Restore completed · revision {{revision}}",
    successHint:
      "A new configuration revision was recorded. Links, pause settings and cost records were preserved. Close this panel to inspect the updated history.",
    expires: "Confirmation valid until {{time}}",
  },
  historyPreview: {
    dependencyKind: {
      source: "Unavailable source or node selection",
      template: "Unavailable template version",
      script: "Unavailable script version",
    },
    unavailable:
      "A selected source or node is no longer available. Check its sharing, status and node selection.",
    emptyOutput: "The current inputs do not produce usable nodes.",
    invalidProcessing:
      "The fixed template, script or its parameters cannot process these inputs.",
    dependencyUnavailable:
      "A referenced source or processing version is no longer accessible.",
    sources: "Selected sources",
    unavailableSource: "Source details unavailable",
    allRules: "No filter restrictions",
    alias: "Output alias: {{name}}",
    open: "Compare configuration",
    hint: "Compare this history entry with the saved subscription. Comparing alone does not save changes; restoring requires explicit confirmation.",
    refresh: "Refresh comparison",
    changes: "Changes from current configuration",
    changeHint:
      "These are configuration changes, not historical traffic or live node changes. Source availability may change after this preview.",
    current: "Current configuration",
    historical: "Historical configuration",
    template: "Template",
    script: "Processing script",
    none: "Not bound",
    version: "Fixed version {{version}}",
    asset: "Asset reference: {{id}}",
    true: "True",
    false: "False",
    empty: "Empty string",
    defaults: "Uses version defaults; no custom parameters.",
    revisions:
      "Current revision {{current}} → historical revision {{historical}}",
    valid: "Configuration validation passed",
    validHint:
      "Validated node count: {{count}}. Distribution limits were not checked. Nothing has been restored.",
    blocked: "Historical configuration cannot currently be applied",
    blockedHint:
      "Source and version availability checked. Fix the listed references, then refresh for full validation. Script execution and distribution limits still apply.",
  },
  subscriptionFailures: {
    title: "Unapplied changes",
    hint: "These attempts failed without creating a configuration version. They cannot be restored. Current source permissions still determine whether existing links work.",
    empty:
      "No failed save or restore attempts recorded. Earlier attempts and network failures may not be recorded.",
    update: "Configuration save failed",
    restore: "Configuration restore failed",
    reasons: {
      subscription_required_source:
        "A required source or its selected nodes is unavailable.",
      subscription_inputs_unavailable:
        "A selected source or node is unavailable.",
      subscription_empty: "The selection has no usable nodes.",
      invalid_recipe_template:
        "Check the fixed template, script and parameters.",
      dependency_unavailable: "A referenced asset or source is unavailable.",
      revision_conflict:
        "The subscription or its dependencies changed. Reload and review before trying again.",
    },
  },
  subscriptionSourceUpdates: {
    title: "Selected sources: sync history",
    hint: "Recent syncs of sources currently selected and accessible to you, including syncs before selection. Counts cover the entire source, before your filters, scripts or distribution checks. A sync is not confirmation that a client updated.",
    empty:
      "No visible sync records. Manual nodes do not have upstream sync tasks.",
    scheduled: "Scheduled sync",
    manual: "Action-triggered sync",
    succeeded: "Synced",
    failed: "Sync failed",
    cancelled: "Cancelled",
    unknown: "Node changes unavailable for this older record.",
    changes:
      "Source nodes {{before}} → {{after}} · Added {{added}} · Removed {{removed}} · Renamed {{renamed}}",
  },
  subscriptionGeneration: {
    selected: "Result opened from activity",
    unavailable: "This result is no longer available. Other records below are not the selected result.",
    compactHint:
      "Checks current sources and saved settings. Client downloads still verify access and IP limits separately.",
    previous_succeeded: "Last check passed",
    previous_failed: "Last check failed",
    request: "Check now",
    retryRequest: "Retry check request",
    accepted:
      "Check requested. Refresh to see its status; this does not mean the check passed.",
    uncertain:
      "The request outcome is unconfirmed. Retry to verify the same request without duplicating it.",
    queued: "Queued",
    viewHistory: "View check history",
    requiredSource:
      "A required source or selected node is unavailable. Check its status, sharing access and node selection.",
    title: "Configuration checks",
    hint: "Run a check to validate saved settings with the current source snapshot. Each requested check keeps a result. Client downloads separately check access and IP limits.",
    pending: "No check for this configuration yet",
    paused: "Subscription paused",
    succeeded: "Generation check passed",
    failed: "Generation check failed",
    running: "Checking",
    checked: "Last checked: {{time}}",
    empty: "No automatic checks yet. Refresh after the scheduled task runs.",
    nodes: "Output nodes: {{count}}",
    baseline: "First successful generation establishes the baseline.",
  },
  subscriptionHistory: {
    firstOutput: "First save; there is no earlier output to compare.",
    changes:
      "Output nodes: Added {{added}} · Removed {{removed}} · Renamed {{renamed}}",
    unknownChanges:
      "Previous output is unavailable; node changes cannot be compared.",
    changesHint:
      "Compared with the last successful save after selection, aliases, templates and scripts. This is not a client download record.",
    records: "Cost & traffic",
    title: "Update history",
    hint: "Saved subscription configurations. Node counts describe validation at save time, not live usage or the next download.",
    refresh: "Refresh latest",
    created: "Subscription created",
    updated: "Configuration updated",
    restored: "Configuration restored",
    baseline: "Pre-upgrade configuration",
    current: "Current configuration",
    you: "Saved by you",
    unknownActor: "Operator not recorded",
    unknownNodes: "Node count unavailable",
    nodes: "Saved node count: {{count}}",
    details: "Details",
    revision: "Configuration revision {{revision}}",
    baselineHint:
      "Captured before the first update after upgrading. This is the capture time, not the original publication time.",
    savedHint:
      "Configuration saved successfully. Source availability and distribution limits are checked again on download.",
    empty:
      "No configuration history yet. Existing subscriptions start recording on their next successful save.",
    emptyPage: "No older records on this page.",
  },
  configurationPreview: {
    routing: "{{nodes}} nodes · {{groups}} policy groups",
    specificRules: "Destination-specific rules: {{count}}",
    fallbackOnly: "Fallback only. To split traffic, add destination rules or use an upstream configuration with supported routes.",

    compatibilityCheck: "Format compatibility",
    allFormatBlocked: "None of the selected nodes supports this format. Choose another output format.",
    requiredFormatBlocked: "A required source has no nodes that support this format. Choose another output format.",
    incompatible_one: "{{count}} node skipped because the selected format does not support its protocol or settings",
    incompatible_other: "{{count}} nodes skipped because the selected format does not support their protocol or settings",
    outputFormat: "Output format",
    clashFormatHint: "Choose this for Clash Verge Rev. In other Clash apps, check the core in About. Choose this format if it says Mihomo or Clash.Meta.",
    reveal: "View full configuration",
    download: "Download full configuration",
    hide: "Hide full configuration",
    confirmFull:
      "This retrieves connection credentials and checks distribution limits using your current request IP. It may reserve a source slot and records a distribution. Do not share the resulting file publicly.",
    fullWarning:
      "Full configuration contains connection credentials. Distribution limits were checked for this request; future requests are checked again.",
    fullCode: "Full generated {{format}}",
    open: "View generated configuration",
    close: "Close",
    hint: "Generate from the currently saved subscription and sources. This is a fresh preview, not a historical artifact or your unsaved changes.",
    generate: "Generate redacted preview",
    loading: "Generating…",
    metadata: "{{target}} · {{format}} · Subscription revision {{revision}}",
    redacted:
      "Redacted: connection addresses, ports and credentials are replaced. This configuration cannot connect. Distribution limits have not been checked; use your subscription link for the actual client configuration.",
    omitted: "Skipped optional sources: {{count}}",
    code: "Redacted generated {{format}}",
  },
  assetBuiltins: {
    plannerHint: "Start with build(ctx) at the end of the code. ctx.nodes contains the selected nodes. ctx.params sets a region for each service. For example, setting netflix to JP restricts Netflix to Japanese nodes and blocks it when none are available.",
    catalog: "Built-in examples",
    hint: "Adjust smart routing regions in your subscription. To try another example, copy it to My plans, then choose sources and set parameters.",
    copyHint:
      "Copy code and parameter definitions into a private asset. This does not create subscriptions or change existing configuration.",
    author: "PalsProxy examples",
  },
  assetDeletion: {
    versionReady:
      "This version has no subscription bindings and is not shared. Confirmation checks it again.",
    versionTitle: "Delete version {{version}}",
    versionWarning:
      "Delete only this fixed version. Other versions and subscription bindings stay unchanged. History referencing this version cannot be restored; its version number will never be reused.",
    oneVersion: "Delete version {{version}} and retain other versions.",
    versionBound:
      "Subscriptions still use this version, including paused subscriptions. Replace or remove these bindings first.",
    versionShared:
      "This version is shared. Stop sharing it or explicitly share another version first.",
    lastVersion:
      "This is the last version. Close this dialog and review the impact of deleting the entire asset in Revision details.",
    title: "Delete plan and all versions",
    action: "Delete",
    named: "Delete plan “{{name}}”",
    warning:
      "Deleted code cannot be recovered. Older configuration history referencing these versions can no longer be restored. First remove all subscription bindings and stop sharing.",
    versions: "Versions to delete: {{count}}",
    bound:
      "Subscriptions still use this plan, including paused subscriptions. Replace or remove those bindings before deleting.",
    shared:
      "This plan is shared with the circle. Close this dialog and stop sharing under About & parameters first.",
    ready:
      "No subscriptions currently bind this asset and it is not shared. Confirmation checks again for concurrent changes.",
    uncertain:
      "The deletion result is unconfirmed. Confirm again to check the same request without repeating the operation.",
  },
  plans: {ai:"AI services",media:"Streaming",other:"Other services",noMatch:"No matching nodes. Saving will block this service.",draftOnly:"Preview only. Requires a separate script.","title": "Routing plan", "change": "Change plan", "hint": "Choose one plan. Saving replaces the current plan and keeps your subscription link and node selection.", "restore": "Restore smart routing", "developer": "Developer options", "versions": "Versions and source", "off": "Personal scripts are disabled on this site", "checking": "Checking script support", "empty": "No personal plans yet. Copy an official plan from the routing library."},
  recipeParameters: {
    choices: "Allowed values",
    defaultBehavior:
      "Omitting this parameter uses this version’s default; no override is required.",
    removeUnknown: "Remove obsolete parameters",
    integerRange: "Integer · {{min}} to {{max}}",
    numberRange: "Number · {{min}} to {{max}}",
    lengthRange: "Length · {{min}} to {{max}} characters",
    title: "Plan settings",
    hint: "Values apply to this fixed version. Reset uses its default; editing values does not change the asset code.",
    resetAll: "Reset all",
    reset: "Reset",
    resetField: "Reset {{label}}",
    choose: "Choose a value",
    yes: "Yes",
    no: "No",
    empty: "Empty string",
    override: "Custom value",
    default: "Version default",
    required: "Required; no default",
    optional: "Optional; not supplied",
    invalid: "Enter a value matching this version’s type and constraints.",
    unknown:
      "Some saved parameters are not defined in this version. Remove them or return to the previous version; other values will be kept.",
  },
  previewDiagnostics: {
    routeIssues: "Destination rules",
    conflicting_source_purposes: "Sources assign different purposes to this destination. Requests to it are blocked until a personal rule selects a route.",
    conflicting_purposes: "Sources suggest different purposes. Set a personal rule to choose the route.",
    no_eligible_candidate: "No eligible node is available for this destination. Requests to it are blocked.",
    incompatible_protocol: "The selected format skips these incompatible nodes.",
    title: "Processing result",
    hint: "Compares authorized, selected candidates with this processing result, not with the saved subscription. Distribution limits have not been checked.",
    candidate_count: "Candidates · {{count}}",
    output_count: "Output · {{count}}",
    removed: "Excluded · {{count}}",
    renamed: "Renamed · {{count}}",
    details: "View processing details",
    removedNode: "Excluded from output: {{name}}",
    renamedNode: "Renamed: {{before}} → {{after}}",
    omitted: "Skipped optional sources · {{count}}",
    source: "Source {{position}}",
    source_unavailable:
      "This source is unavailable or access has been removed. It was skipped; check your selection in Sources and nodes.",
    selected_node_unavailable:
      "Some explicitly selected nodes are unavailable, so this optional source was skipped. Select its nodes again.",
    selection_empty: "No nodes match the current filters. Adjust the filters.",
    unknown:
      "This source did not participate. Check its status and selection settings.",
  },
  requestReference: {
    label: "Request reference",
    hint: "Include this reference when reporting the problem.",
  },
  detail: {
    more:"More actions",rename:"Rename",manage:"Manage sources",filter:"Filter nodes",include:"Select node {{name}}",count:"{{selected}} of {{total}} nodes selected",
    exclude:"Unchecking affects only this subscription. Automatic selection still includes new matches.",sources:"{{names}} · {{count}} candidate nodes",
    routing:"Service routing",hint:"Candidates use the saved subscription format. Regions may be inferred. Check availability in your client.",
    matches:"{{count}} candidates · {{names}}",blocked:"No matches for {{services}}. Default requests will be blocked.",all:"More services",less:"Show fewer services",
    history:"History and troubleshooting",custom:"Personal settings are active. View or change them in Advanced settings.",saved:"Saved. Refresh the existing subscription in your client.",
    copy:"Copy {{format}} link",linkHint:"Copy a new link when switching formats. For node or routing changes, refresh your existing subscription.",
    next:"Copied. Add a subscription in your client, paste the link and refresh to check your nodes.",
  },
  routing: {
    openCopy: "Open your new script in a new tab",
    title: "Smart routing", official: "Official", script: "Script", default: "Default",
    source: "View source", configure: "Configure parameters", copy: "Copy and customize",
    details: "The official script routes by region. Personal copies use the Mihomo interface and require isolated execution. Copying does not change this subscription.",
    regions: "Exit regions by service",
    summary: "Routes services by region. Local and Chinese traffic goes direct. AI prefers the US.",
    hint: "Manual regions take priority over Agent connections, upstream groups and original node names. Exit location and access are not guaranteed. A selected region is strict. If no eligible node remains, the service is blocked. Automatic region-sensitive groups exclude unknown locations.",
    declared: "(declared)", agent: "(Agent connection)", upstream: "(upstream group)",
    inferred: "(from name)", rejected: "Some destinations are blocked. Review the REJECT rules, selected regions and source restrictions.",
    stable: "Auto · US first, same region", fast: "Auto · low latency",
    openai: "OpenAI", claude: "Claude", gemini: "Gemini", netflix: "Netflix", disney: "Disney+", youtube: "YouTube", sensitive: "Region sensitive (TikTok)", gaming: "Gaming",
  },
  subscriptionBindings: {
    advanced: "Advanced settings",
    openAsset: "View in library",
    previewContext: "Preview configuration",
    previewHint:
      "Test the selected versions with this subscription's sources, node filters and required/optional settings. Preview does not save changes, update subscription links or reserve distribution capacity.",
    savedContext: "Currently saved configuration",
    draftContext: "Unsaved changes",
    apply: "Save and update",
    order:
      "Authorized candidate nodes pass through the script, template rendering and output validation. Changes apply only when saved; downloads still recheck access and distribution limits.",
    script: "Processing script",
    chooseScript: "Choose script",
    noScript: "No personal script",
    scriptPickerHint: "Choose a saved script version. You can set its parameters and inspect its code. Selecting or testing a version does not apply it to a subscription.",
    hint: "When combining a script with a template, use a draft-binding template. Saving applies both pinned versions.",
    onlyScript: "Custom script",
    combined: "Template and script",
    asset: "Custom configuration",
    builtin: "Smart routing (default)",
  },
  subscriptionActions: {
    more: "Actions for {{name}}",
    clone: "Duplicate subscription",
    copyName: "{{name}} copy",
    delete: "Delete subscription",
    cloneHint:
      "Create a new private, active subscription from “{{name}}” with the same sources ({{count}} in total), node selection, client and pinned code version. Dependencies are checked again. It gets a new default link and empty cost records. Additional links are not copied.",
    deleteHint:
      "Permanently delete “{{name}}” and disable its subscription links ({{count}} in total). Saved source selections and cost records will be removed. Sources and previous IP reservations remain. Clients must stop using the old addresses.",
    pauseHint:
      "Pause “{{name}}”. Its subscription links ({{count}} in total) stop delivering configurations. Existing client configurations may remain cached. Sources are kept.",
    resumeHint:
      "Resume “{{name}}” and its enabled links. Individually disabled links stay disabled. Each download rechecks current sources, access and IP capacity.",
  },
  subscriptionList: {
    copy: "Copy link",
    details: "Details",
    firstTitle: "Create your first subscription",
    readyHint: "Choose the lines you want to use. You can choose the client format when you copy the link.",
    noSourcesHint: "Add a subscription URL or use lines a friend shares with you.",
    firstHint: "Choose available lines or add a source while creating your subscription.",

    baseNodes: "Base configuration nodes",
    baseNodesHint:
      "Count produced when this subscription configuration was last saved, after node selection and processing. Each download checks current access and IP capacity again. A dash means no saved measurement.",
    generatedAt: "Generated",
    status: "Subscription status",
    allStatuses: "All statuses",
    target: "Client",
    allTargets: "All clients",
    total: "Subscriptions · {{count}}",
    clear: "Clear filters",
  },
  sourceSelection: {
    count: "{{count}} / {{limit}} sources selected",
    full: "Selection is full. Deselect a source before adding another.",
    over: "More than {{limit}} sources are selected. Review the added sources and remove some before saving.",
  },
  subscriptionLinks: {
    limitReached:
      "Link limit reached, including the default and disabled links. Reuse an existing link by renaming or resetting it. Resetting invalidates its previous address.",
    manage: "Manage links",
    add: "Add link",
    rename: "Rename",
    label: "Link name",
    labelHint:
      "Give this link a recognizable name, such as phone or laptop. All links use this subscription’s current configuration.",
    hint: "Links share the same source IP budget. Last delivery records a successful configuration download, not online devices or proxy traffic.",
    count: "{{count}} / {{limit}} links",
    pause: "Disable link",
    resume: "Enable link",
    statusHint:
      "This changes only this link. A paused subscription keeps all its links unavailable.",
    resetHint:
      "The previous address of this link will stop working. Other links keep their addresses. Update the address in clients using this link.",
    created: "Created",
    lastDownload: "Last delivery",
    never: "No recorded delivery",
  },
  subscriptionOverview: {
    addRecord: "Add record",
    editRecord: "Edit record",
    created:
      "Subscription created. Your default link is ready to copy and import into your client.",
    defaultLink: "Default link",
    hiddenLink:
      "The link is hidden. Show, copy or open its QR code to retrieve it.",
    showLink: "Show link",
    hideLink: "Hide link",
    qr: "Subscription QR code",
    qrHint:
      "Scan with your client to import. The QR code contains the full subscription link. Use it only on trusted devices.",
    linkHint:
      "Import this link into your client. Keep using it after changing the subscription configuration.",
    linkHelp:
      "Reset immediately replaces the default link. Pausing stops all distribution for this subscription. Node credentials already downloaded to a client cannot be remotely removed.",
    candidatesHint:
      "These are candidates from the current sources. Each download rechecks access and distribution capacity.",
    processing: "Configuration",
    updatedHint:
      "This is when the subscription settings were last saved. Generation uses the sources' currently available nodes.",
  },
  listFilters: {
    search: "Search",
    records: "Activity records",
    byId: "Filter by actor ID",
    nodeOrSource: "Node or source name",
    sourceOrOwner: "Source or owner",
    title: "Filter list",
    sourceName: "Source name",
    owner: "Source owner",
    upstream: "Upstream subscription",
    manual: "Manual nodes",
    noSources: "No matching sources. Clear filters to see other sources.",
    selectionHint: "Select the sources to include. Your selection stays in place when you search or change the owner filter.",
    subscriptionHint: "Choose a format and copy the link. For Clash Verge Rev, select Mihomo.",
    circleHint: "Find sources shared by friends, browse members by group or check access to your sources in My shares.",
    nickname: "Nickname",
    group: "Group",
    result: "Result",
    taskState: "Task status",
    issue: "Source issues",
    agentPrompt: "Example instructions for your agent",
    machineHint: "Install and pair the Agent on your server, then add an endpoint for each protocol. Each endpoint provides one subscription node. Manage sharing in the source library.",
    noInvites: "No invitations yet. After an invitation is created, its expiry and usage will appear here.",
    draftHint: "Create a notice, save it as a draft and choose its audience before publishing.",
    noticeHint: "Notices for the entire circle or your groups appear here automatically.",
  },
  sourceCards: {
    guide: "A source is a set of nodes you add or a friend shares. Select one or more sources to create a subscription or add them to an existing one.",
  },
  sourceHeaders: {
    title: "Optional: upstream headers",
    action: "Header action",
    help: "Headers and upstream origins",
    hint: "Only User-Agent, Accept and Authorization are allowed. Values are encrypted and never shown again. Keep sends no change; replace overwrites all saved headers and blank fields are omitted; clear restores default fetch headers. Printable ASCII characters only.",
    configured: "Configured: {{names}}",
    none: "No custom headers",
    keep: "Keep saved headers",
    replace: "Re-enter and replace all",
    clear: "Clear all custom headers",
    originHint:
      "Cross-origin redirects drop all custom headers. Replacing the upstream with another origin requires explicitly clearing or re-entering them, so old credentials are not forwarded. Headers cannot bypass network or certificate checks; browser cookies and PalsProxy API keys are never automatically forwarded.",
  },
  sourceRefresh: {
    label: "Refresh interval",
    help: "Periodic refresh and ongoing authorization",
    hint: "Choosing an interval and saving authorizes background refresh after logout. Suspension or Key revocation requires reauthorization. Due work is checked every five minutes and may wait in the queue. Manual refresh disables the schedule; keeping settings does not reauthorize it.",
    keep: "Keep current settings",
    manual: "Manual refresh",
    manualStatus: "Currently refreshed manually.",
    intervals: {
      "3600": "Every hour",
      "21600": "Every 6 hours",
      "43200": "Every 12 hours",
      "86400": "Daily",
    },
    authorization: {
      owner: "an ongoing owner delegation",
      key: "an API Key delegation",
    },
    current:
      "Configured interval: {{interval}}, authorization through {{authorization}}.",
    blocked:
      "Periodic refresh is blocked. Check the account and source configuration, then choose an interval and save to reauthorize.",
    paused:
      "Refresh is paused or the source is archived. The interval restarts on resume.",
    next: "Expected check {{date}}",
    last: "Last attempt {{date}} · {{count}} consecutive failures",
  },
  upstreamUsage: {
    title: "Upstream account usage",
    unknown: "Upstream did not report this value",
    amount: "Used {{used}} / {{total}}",
    remaining: "Remaining: {{value}}",
    expiry: "Expires: {{value}}",
    readAt: "Last read: {{value}}",
    stale: "Usage may be out of date.",
    exhausted: "Upstream reports that the allowance is used up.",
    expired: "Upstream reports that this subscription has expired.",
  },
  sourceImport: {
    saveAndRefresh: "Save and refresh",
    title: "Import settings",
    format: "Input format",
    formatHelp: "Choosing an input format",
    formatHint:
      "Auto-detect requests Clash configuration first and imports supported nodes, groups and domain rules. If the provider returns only nodes, use its dedicated Clash/Mihomo link to include routing information. Choosing a specific format keeps the last valid nodes on a format mismatch.",
    saveHint:
      "Changing the input format or request headers schedules a refresh. Changing only the interval saves the schedule. A failed refresh keeps the last usable nodes.",
    save: "Save import settings",
    requested: "Input format: {{requested}}",
    summary: "Specified: {{requested}}; last detected: {{detected}}",
    formats: {
      auto: "Auto-detect",
      clash: "Clash YAML / JSON",
      uri: "URI node list",
      "base64-uri": "Base64 URI list",
    },
  },
  subscriptionCreate: {
    uncertain:
      "The result is unconfirmed. Your subscription may already be created. Retry the same request to open the saved result without creating another subscription. Before starting over, check My subscriptions.",
    defaultName: "My daily subscription",
    client: "Client format",
    supported: "Choose the client output format",
    adjustNodes: "Adjust node selection",
    advanced: "Advanced options",
    summary: "This subscription",
    customNodes: "Includes fixed node selections",
    customProcessing: "Uses a pinned custom recipe",
    result: "After creating",
    resultHint:
      "One default subscription link. Keep using the same link after changing sources or configuration.",
  },
  inlineSource: {
    saved: "Newly added source",
    savedHint:
      "The source is saved and will be selected when ready. Retry a failed sync here while keeping your subscription draft.",
    full: "The source is saved, but 50 sources are already selected. Remove one to add it automatically, or select it from the library later.",
    later: "Choose later; keep the saved source",
  },
  sourceCreate: {
    content: "Subscription content",
    contentPlaceholder: "Paste a Clash/Mihomo config, Base64 text or node links (one per line)",
    rejected: "Check the protocol and settings for the following nodes ({{rejected}} rejected).",
    skipInvalid: "Skip these nodes and import only valid ones ({{available}})",
    contentHint: "Parsed in your browser. Only nodes (up to 100), groups and routing hints are sent. This source won’t refresh automatically.",
    syncHint:
      "Saving starts the first fetch immediately. You can use the nodes in a subscription once it succeeds.",
    urlHint:
      "Enter a public HTTPS subscription URL. The URL is stored encrypted.",
    advanced: "Advanced sync settings",
    uncertain:
      "The result is unconfirmed and the source may already be saved. Retry the same request to confirm it. Before changing the content, return to the source library and check for the saved source to avoid duplicates.",
    retrySame: "Retry the same request",
    policy: "Optional: distribution IP policy",
    policyHint:
      "Saved with the source; disabled by default. Sources linked to the same upstream account share counts and the strictest limits. Weaker values cannot relax existing limits or clear issued IP history. Review the effective policy under Sharing and limits after saving.",
    save: "Save source",
    keepURL:
      "The saved URL is never shown. Leaving this blank does not replace it. Cancel keeps the saved URL; a new URL replaces it only after a successful sync.",
  },
  shareOverview: {
    members: "Member usage",
    last: "Last delivery",
    lastHint:
      "Latest recorded configuration delivery across all members, including self-use. This does not measure current online users or traffic.",
    never: "No delivery recorded",
    limit: "Limit status",
    window: "{{hours}}-hour window · Budget observed {{time}}",
  },
  sourceUsage: {
    emptyPageHint:
      "Records may have changed since you opened this page. Return to the first page to view the current list.",
    excluded: "Excluded",
    unknownNodes:
      "The node summary is unavailable. Candidate node count is unknown; check the source.",
    partialCount:
      "Known window IPs: {{value}} (index pending; counts may be incomplete)",
    total_members: "Members with records",
    total_membersHint:
      "Includes the owner and recipients with references or recorded distributions. This is not the current authorized or online member count.",
    bound_members: "Currently bound",
    bound_membersHint:
      "Members whose subscriptions still reference this source, including paused subscriptions. Binding does not mean nodes were downloaded.",
    distributed_members: "With distributions",
    distributed_membersHint:
      "Members with a recorded response containing this source. Receipt, import and actual connections are not confirmed.",
    bound_never_distributed_members: "Bound, no distribution",
    bound_never_distributed_membersHint:
      "Members with current references but no recorded distribution. Earlier downloads are not backfilled.",
    budget: "Account window IP budget",
    capacity: {
      index_pending: "Index pending",
      unlimited: "No IP cap enabled",
      available: "Capacity for new IPs",
      full: "New IP budget full",
      managed: "Not applicable to managed sources",
    },
    ipCount: "Window IPs: {{value}} / {{limit}}",
    ipCountOff_one: "{{value}} IP recorded in the window",
    ipCountOff_other: "{{value}} IPs recorded in the window",
    ipCountOff: "{{value}} IPs recorded in the window",
    window: "Rolling window: {{duration}} · {{from}} — {{to}}",
    budgetBoundary:
      "Deduplicated across sources associated with the same upstream account. Counts admitted subscription request IPs, not online proxy devices. Individual member IPs cannot be identified, and upstream limits may still be triggered.",
    fullHint:
      "Requests from new IPs omit this source. Existing window IPs may refresh. This does not identify whether a particular member request will be omitted.",
    managedBudget:
      "Managed sources do not use third-party IP budgets. View actual traffic and online observations on the server; subscription records do not establish either.",
    sourceState: "Current source state",
    privateHint:
      "Only the owner currently has access. Other members’ existing references and history remain visible, and future downloads recheck current permissions.",
    emptyNodes:
      "This source has no distributable nodes. Check its sync or node configuration.",
    boundNoDownloads: "Subscriptions are bound, with no distribution records",
    boundNoDownloadsHint:
      "Binding does not deliver credentials or consume IP slots. Missing records do not prove there were no earlier downloads; tracking is not backfilled.",
    historyOnly:
      "No subscriptions currently reference this source. Previous distribution records are retained below.",
    observed: "Updated {{time}}",
    refresh: "Refresh usage",
    notShared: "This source is not shared with friends",
    nobodyBound: "No member references or distribution records yet",
    emptyPage: "No records on this page",
    emptyHint:
      "Check sharing settings or create a subscription from this source. Binding, downloading a configuration and being online are different states.",
    manageSharing: "View sharing settings",
    routes: {
      owner: "Source owner",
      circle: "Entire circle",
      groups: "Shared groups",
      none: "No current sharing grant",
    },
    reasons: {
      available: "Eligible under current rules",
      member_inactive: "This member is inactive.",
      source_archived: "The source is archived and does not distribute nodes.",
      distribution_paused:
        "Source distribution is paused; sharing settings are retained.",
      excluded:
        "This member is excluded, overriding every group and circle grant.",
      private: "Only the source owner currently has access.",
      not_in_shared_group:
        "The member is outside the active groups shared by this source.",
    },
    columns: {
      member: "Member",
      authorization: "Authorization route",
      bindings: "Subscription bindings",
      distribution: "Distribution records",
      restriction: "Distribution status",
      actions: "Actions",
    },
    columnHelp: {
      bindings:
        "Counts only. Other members’ subscription names, code and other sources remain private. Paused subscriptions still count as bindings.",
      distribution:
        "Records a response containing an authorized configuration, not confirmed receipt or a real node connection.",
      restriction:
        "Combines current access, source state and the account budget. Account-wide capacity does not identify member IPs or online state.",
    },
    self: "You",
    bound: "Bound",
    notBound: "Not currently bound",
    subscriptionCounts: "Active {{active}} · Paused {{paused}}",
    downloadCount: "Recorded distributions: {{value}}",
    last: "Last: {{time}}",
    first: "First recorded distribution",
    firstAt: "First recorded: {{time}}",
    newIpRestricted:
      "The new IP budget is full. Existing IPs may refresh; the outcome for an individual request is unknown.",
    indexRestricted: "The account index is not ready for distribution.",
    managedCheck:
      "Requires applied Agent configuration and a fresh heartbeat. Actual online state is unknown.",
    downloadRecheck: "Downloads recheck access and IP capacity.",
  },
  sharingSettings: {
    advanced: "Advanced: IP and account budgets",
    stop: "Stop sharing with member",
    stopAll: "Stop sharing",
    stopAllHint:
      "Confirmation makes this source private and removes group approvals. The source and existing subscriptions remain; future downloads recheck each member’s access.",
    stopAllTitle: "Stop sharing {{name}}?",
    stopTitle: "Stop sharing with {{name}}?",
    stopHint:
      "Add this member to the source exclusions and keep other sharing settings. Review the audience changes before confirming.",
    retryPreview: "Preview current impact again",
    metadataHint: "Maintain the source name and its routing purposes. Manage access under Sharing and limits.",
    hint: "Choose who can use this source. Reviewing changes to a shared download limit is a separate step.",
    audience: "Who can use this source",
    preview: "Preview sharing changes",
    review: "Review sharing and limits",
    save: "Save sharing settings",
    counts: "Members with access: {{before}} → {{after}}",
    countHint:
      "Excludes you. Counts reflect current source access for active members, not online users or guaranteed download capacity.",
    added: "{{count}} members added",
    removed: "{{count}} members removed",
    first50:
      "Only the first 50 members are listed. Counts include all changes.",
    unavailable:
      "This source is archived or distribution is paused. Saving sharing settings does not resume distribution.",
    affected: "This IP policy also affects: {{names}}",
    revokeHint:
      "Future downloads recheck access after sharing is narrowed. Downloaded third-party credentials cannot be recalled; managed nodes require an Agent acknowledgement to revoke actual connections.",
    mergeHint:
      "Merging account budgets is a separate action and retains distribution history. Save or discard the draft above first.",
  },

  sourceLibrary: {
    managedOpenServer: "Open server",
    managedOwnerHint: "Check that the Agent is online and has applied the latest node configuration.",
    managedMemberHint: "The owner needs to bring this node online and apply its configuration.",
    managedNotReady: "Node not ready",
    addExisting: "Add to existing subscription",
    typeOwner: "Type / Owner",
    sync: "Sync status",
    syncHint:
      "This describes the source snapshot, not proxy health or client connectivity.",
    synced: "Synced",
    summaryAvailable: "Node information loaded",
    noNodes: "No nodes yet",
    all: "All owners",
    mine: "My sources",
    friends: "Friends' shares",
    search: "Search source names",
    allKinds: "All types",
    allStates: "All statuses",
    selected_one: "{{count}} source selected",
    selected_other: "{{count}} sources selected",
    clearSelection: "Clear selection",
    select: "Select sources",
    selectNamed: "Select source {{name}}",
  },
  forms: {
    invalidSelection: "Invalid source selection",
    invalidField: "Check this field's format or allowed range.",
    changedTitle: "This resource changed. Your draft is preserved.",
    changedHint:
      "Read the latest content before continuing. Loading it replaces your draft. Keeping your draft updates its editing baseline without saving.",
    loadLatest: "Load latest content",
    keepDraft: "Review and keep draft",
    keepTitle: "Continue editing the latest version?",
    keepHint:
      "Your draft will be kept. Saving again may overwrite other changes, so review it first. This confirmation does not save anything.",
  },
  join: {
    title: "Join {{name}}",
    valid:
      "This invitation is valid. Verify your identity with GitHub to join.",
    expired: "This invitation has expired.",
    consumed:
      "This invitation has already been used. Existing members can sign in directly.",
    revoked: "This invitation has been revoked.",
    unavailable:
      "This invitation is unavailable or its creator can no longer invite members.",
    recovery:
      "New members need a valid invitation. Ask the inviter for a new link if this one has expired or is unavailable. Existing members can sign in directly.",
    backLogin: "Back to sign in",
  },
  interaction: {
    unsavedTitle: "Discard unsaved changes?",
    unsavedHint:
      "Leaving discards your changes. Saved resources and subscription links stay unchanged.",
    keepEditing: "Keep editing",
    discard: "Discard and leave",
    cancel: "Cancel",
    cancelChanges: "Cancel changes",
    clearDraft: "Clear record",
    saveRecord: "Save record",
    archiveHint:
      "Archiving stops this source from distributing nodes. Subscriptions using it are affected; other sources remain available.",
    pauseHint:
      "Pausing stops distribution through every link of this subscription. Credentials already downloaded by clients cannot be recalled by pausing.",
    resumeHint:
      "Resuming lets the links request configurations again. Source access and distribution capacity are checked on each request.",
    deleteKeyHint: "Permanently remove this key from the list. Audit records will be retained.",
    revokeKeyHint:
      "Tools and scripts using this API key immediately lose access. Revocation cannot be undone.",
    revokeInviteHint:
      "This invitation can no longer be used to join the circle. Existing members are unaffected.",
  },
  legacy: {
    domainsTitle: "Manage domains and certificates within a server",
    domainsHint:
      "Choose a server, then open the node's connection and certificate settings. Domains and certificates belong to individual nodes.",
    poolsTitle: "Create subscriptions from sources",
    poolsHint:
      "Pool operations now live in Sources and My subscriptions. Select available sources, then create or update your subscription.",
  },
  shell: {
    breadcrumb: "Breadcrumb",
    subscriptionDetail: "Subscription details",
    sourceDetail: "Source details",
    recipeDetail: "Routing plan details",
    adminOverview: "Overview",
    adminPeople: "People & invitations",
    adminSite: "Site",
    adminResources: "Resources & operations",
    myShares: "My shares",
    manageMySources: "Manage my sources",
    emptySharesPage:
      "No shares remain on this page. Return to the first page to continue.",
    mySharesHint:
      "View sources you share and their usage records. Usage shows only the necessary recipient summary.",
    noSharesOnPage: "No active shares yet. Set a sharing scope in Sources.",
    viewMember: "View profile & shares",
    visibleShares: "Shares visible to you",
    noVisibleShares: "This member has no sources visible to you.",
    viewSource: "View source",
    searchSubscriptions: "Search subscription names",
    browseSources: "Browse available sources",
    boundSources: "Bound sources",
    viewSubscription: "View subscription",
    noMatches: "No matching subscriptions",
    useSource: "Use in subscription",
    useSourceHint:
      "Create a subscription or add this source to an existing one. Review and save to apply the change.",
    existingSubscription: "Choose an existing subscription",
    addExisting: "Add and review changes",
    automation: "API & automation",
    personal: "Personal space",
    backPersonal: "Back to personal space",
    mainNav: "Main navigation",
    adminNav: "Admin navigation",
    navigation: "Navigation",
    chooseTask: "Choose a task",
    openNav: "Open navigation",
    skip: "Skip to main content",
    back: "Back to list",
    notFound: "Page not found",
    overview: "Overview",
    monitoring: "Monitoring",
    connection: "Nodes & connection",
    settings: "Settings & records",
    inputs: "Sources & nodes",
  },
  resources: {
    history: "System resource history",
    historyHint:
      "Shows the selected range; up to 24 hours are retained, ordered by panel receipt time. CPU is the interval average; memory is the sampled usage percentage. Restarts, missing sequences and gaps over 90 seconds break the lines.",
    received: "Panel receipt time",
    title: "System resources",
    hint: "System resources visible to the Agent. CPU is the average busy share between samples, with the first sample unknown. Memory use is total minus available. Samples expire after 90 seconds.",
    current: "Current sample",
    stale: "Expired sample",
    unavailable: "No sample",
    cpu: "CPU usage",
    memory: "Memory usage",
    unknown: "Unknown",
    interval: "Sample interval {{seconds}} seconds",
    available: "Available {{available}} / total {{total}}",
  },
  assetVersions: {
    list: "Saved versions",
    latest: "Latest available",
    viewing: "Currently viewing",
    dependencies: "Subscriptions using this plan",
    versionDependencies:
      "Subscriptions you can read that bind version {{version}}. Paused subscriptions still hold their binding. Opening a subscription does not change it.",
    allDependencies:
      "Subscriptions you can read that bind any version of this asset. Paused subscriptions are included.",
    noDependencies: "No readable subscriptions use this selection.",
    active: "Enabled",
    paused: "Paused",
    binding: "{{kind}} · Version {{version}}",
  },
  assetLibrary: {
    bindAliases: "Under Developer options → Source aliases, enter each required name next to the source it should refer to. Required names are {{aliases}}.",
    filter: "Plan type",
    filteredEmpty: "No plans match this filter. Choose All to see every type.",
    previousVersion: "Older version",
    scriptId: "Script ID",
    templateId: "Template ID",
    copyId: "Copy ID",
    copyAgent: "Copy for agent",
    agentCopied: "ID and version copied",
    manualCopy: "Clipboard unavailable. Copy the ID and version above manually.",
    declarations: "View parameter definitions (JSON)",
    addParameters: "How do I add parameters?",
    authorHint: "Edit locally and upload a new version via the API. Explain the plan in payload.description. In payload.parameterDefinitions, give each field a label and a description with an example and the effect of leaving it blank. Shared descriptions and defaults are visible to recipients. Keep credentials out.",
    scriptHint: "For example, declare keyword and read it with ctx.params.keyword. Set a value in Plan settings for a test and check it again before applying.",
    templateHint: "Use mixed-port: port in parameter_bindings to reference a declared port parameter. Supported settings are mixed-port, allow-lan and log-level.",
    draft: "Current draft",
    currentDraft: "View current draft",
    revisionDetails: "Revision details",
    draftHint: "Uploads become drafts. Run a trial and apply the content when you are ready.",

    typeNames: { template: "Templates", script: "Scripts" },
    all: "All",
    mine: "My plans",
    usage: "Subscription usage",
    usageHint:
      "Counts your saved subscriptions using any version of this asset, including paused subscriptions.",
    usageUnknown: "Subscription usage unavailable",
    usageCount: "Subscriptions using this asset: {{count}}",
    view: "View",
    viewNamed: "View {{name}}",
    builtinHint:
      "Subscriptions use the official smart routing script by default. No upload or copy is needed.",
    tabs: {
      overview: "About & parameters",
      code: "Read-only code",
      versions: "Versions",
      test: "Test",
    },
    fixedHint:
      "Subscriptions keep their selected version. Uploading or browsing a newer version does not change existing subscriptions. Testing does not apply changes.",
    uploaded: "Uploaded {{time}}",
    parameters: "Parameters",
    noParameters: "This version has no custom parameters.",
    required: "Required",
    default: "Default",
    noDefault: "Not set",
    types: { multiselect: "Multiple choices", string: "Text", number: "Number", boolean: "Boolean" },
  },
  recipes: {
    previewTitle: "Test with your sources",
    scriptRequired: "This template uses a script's output. Choose a fixed script version and its test parameters. Testing does not apply either asset to a subscription.",
    previewHint:
      "Select up to 50 sources. This test uses all nodes from each selected source and requires every source to be available. It does not apply changes or issue a subscription.",
    noSources:
      "No sources available. Add a source or ask a friend to share one.",
    selected: "Selected sources: {{count}}",
    run: "Preview routing",
    running: "Testing recipe…",
    clear: "Clear selection",
    previewReady:
      "Preview: Nodes {{nodes}} · Groups {{groups}} · Rules {{rules}}",
    previewSnapshot:
      "Snapshot only. No connection credentials are shown and IP distribution capacity has not been checked. Changes to sources or permissions can invalidate this result.",
    rule: "Rule",
    target: "Policy",
    previewSettings: "Client settings",
    title: "Routing library",
    hint: "Manage templates and scripts you uploaded or copied. Open a plan to view its code, test it or apply it to a subscription.",
    empty:
      "No plans yet. Copy a built-in or shared plan, or upload one through the API.",
    script: "JavaScript",
    template: "Routing template",
    stored: "Stored",
    version: "Version {{version}}",
    uploadTitle: "Upload from your local tools",
    uploadHint:
      "Use your API key with createRecipe or appendRecipeVersion. Edit locally, upload a version, then test it here.",
    unavailable:
      "Templates and scripts support preview and subscription binding. Personal scripts require isolated execution.",
    readOnly:
      "Test parameters with your own sources. Edit code and parameter definitions locally, then upload a new version via the API.",
    previous: "Previous version",
    next: "Next version",
    code: "Saved source code",
    allowed: "Allowed recipes",
    allowCreate: "Allow creating personal recipes",
  },
  dnsExpectation: {
    title: "Expected DNS addresses",
    edit: "Edit expected addresses",
    hint: "Compare both A and AAAA records with the complete expected address set. Matching DNS is not proof of proxy availability.",
    editHint:
      "One address per line, up to 16 per family. An empty family expects no records of that type. Clear both fields to disable comparison. This saves expectations only; it does not change DNS records or node settings.",
    none: "None",
    missing: "Missing addresses",
    unexpected: "Unexpected addresses",
    states: {
      unconfigured: "No expected addresses configured.",
      needs_review:
        "Node configuration changed. Review and save the expected addresses again.",
      unavailable: "Run a new DNS check before comparing addresses.",
      match: "Resolved addresses match the expected set.",
      mismatch: "DNS addresses differ from the expected set.",
      not_applicable: "Direct IP connection; DNS comparison does not apply.",
    },
  },
  nodeDNS: {
    observationStates: {
      never: "No saved DNS check yet.",
      current:
        "Last DNS observation is within its observation window; it does not confirm the expected server address.",
      stale: "This DNS observation has expired. Check again before using it.",
      configuration_changed:
        "Node configuration changed. The results below belong to an earlier version; check again.",
      not_applicable: "The node uses an IP address; no DNS lookup is required.",
    },
    check: "Check DNS",
    checking: "Checking DNS…",
    hint: "Checks the saved connection address using public DNS. Results are a snapshot, not proof of port reachability, certificate validity or proxy health.",
    checked: "Checked {{time}}",
    literal: "Direct IP connection: {{ip}}. No DNS lookup needed.",
    resolver: "Resolver: Cloudflare DNS over HTTPS",
    resolved: "Resolved",
    no_records: "No records of this type",
    nxdomain: "Domain does not exist",
    error: "Lookup failed",
    resolver_failed: "Resolver unavailable. Try again later.",
    invalid_response: "The resolver returned an invalid response.",
    ttl: "Record TTL: {{seconds}} seconds",
  },
  nodeConnection: {
    refreshDNS: "Refresh DNS status",
    historyHint:
      "Archived nodes show saved DNS records only. Checks and changes are unavailable.",
    settings: "Connection settings",
    dns: "Domain resolution",
    dnsHint:
      "Manage DNS at your provider or authorize PalsProxy to manage records. Check resolution first; add or select a connection when you want managed DNS.",
  },
  certificateDeployment: {
    observed: "Loading observation",
    title: "Managed certificate deployment",
    hint: "Receipt, configuration delivery and loading are separate confirmations. Loaded means a current Agent observation, not an external connection test.",
    unavailable: "Deployment status could not be read.",
    loaded: "Currently loaded by Agent",
    loadedHint:
      "The certificate matches this deployment and the Agent observation is still fresh.",
    stale: "Awaiting a fresh report",
    staleHint:
      "The previous loading observation has expired. Refresh to confirm the current state.",
    waiting: "Awaiting Agent loading",
    waitingHint:
      "Configuration was sent; matching current loading has not yet been confirmed.",
    changed: "Configuration changed",
    changedHint:
      "This selection no longer matches the current node configuration and needs a new workflow.",
    blocked: "Task cannot continue",
    blockedHint:
      "The original task or authorization changed. This certificate cannot be deployed.",
    received: "Received and ready",
    receivedHint:
      "The Agent verified and saved the certificate. Deploying updates server configuration and waits for loading confirmation.",
    preparing: "Awaiting certificate receipt",
    preparingHint:
      "The Agent has not yet confirmed verification and storage of this certificate.",
    version: "Deployment configuration v{{version}}",
    deploy: "Deploy received certificate",
    sending: "Sending…",
  },
  certificates: {
    summary: "Certificates are reported by the Agent. Verify public TLS separately.",
    serverSummary: "This server’s certificate reports are independent of the endpoint status filter above. Verify public TLS separately.",
    retained:
      "The latest certificate reload failed validation. This report uses the previously loaded certificate, revalidated before use. Check the local certificate, key files and renewal task. The new certificate has not been deployed.",
    title: "Domain and loaded certificate",
    hint: "The Agent reports locally loaded certificates. Check report freshness and certificate dates separately, then verify public TLS in a client.",
    current: "Current report",
    stale: "Report expired",
    unavailable: "Report unavailable",
    unknown: "Certificate unknown",
    valid: "Certificate dates valid",
    expired: "Certificate expired",
    not_yet_valid: "Certificate not yet valid",
    name: "Verified name",
    from: "Valid from",
    until: "Expires at",
    trust: "Trust store",
    system: "Agent system trust store",
    local: "Local custom CA",
    fingerprint: "SHA-256 fingerprint",
    localHint:
      "Local CA trust does not imply ordinary clients trust this certificate. This does not replace client or public TLS verification.",
    missing: "No certificate report matches the current endpoint revision.",
  },
  presenceHistory: {
    title: "Presence history",
    hint: "Core-observed members within the last 24 hours, not current presence. Machine totals deduplicate members and exclude loopback. Unknowns, restarts, configuration changes and gaps over 90 seconds break the line. Times use your local timezone.",
    all: "Whole server (distinct members)",
    members: "Observed members",
    unknown: "Unknown",
  },
  machineTraffic: {
    refreshChart: "Refresh chart",
    brush: "Adjust time range using left and right arrow keys",
    upload: "Upload",
    download: "Download",
    title: "Traffic history",
    hint: "Client-direction average rates over sampled intervals, not instantaneous rates. Gaps and restarts break lines. Chart values are approximate; the table preserves exact interval bytes.",
    node: "Monitored endpoint",
    range: "Time range",
    hours: "Last {{count}} hours",
    hours_one: "Last {{count}} hour",
    hours_other: "Last {{count}} hours",
    empty: "No samples in this time range.",
    unit: "Interval average MB/s · local time",
    table: "Sample data",
    missing: "No valid interval",
  },
  machinePresence: {
    title: "Presence observations",
    hint: "Core-observed active IPs per endpoint, not device counts; loopback is excluded. Zero means no active IP was observed, not proof that a member is offline. Refreshes every 30 seconds; expired counts are hidden.",
    current: "Current observation",
    stale: "Observation expired; refresh to update",
    unavailable: "Presence data unavailable",
    empty: "No member observations on this page.",
    node: "Endpoint",
    member: "Member",
    ips: "Observed active IPs",
    sampled: "Sampled at",
  },
  machineUsage: {
    allEndpoints: "All endpoints",
    sourceNode: "Node",
    title: "Reported cumulative traffic",
    hint: "Recorded traffic by endpoint and member, including past runs and archived endpoints. These are not monthly totals or online counts; unreported traffic is excluded. The latest sample does not indicate current presence.",
    empty:
      "No reported traffic yet. Waiting for the Agent to report actual usage.",
    node: "Endpoint",
    member: "Member",
    upload: "Upload total",
    download: "Download total",
    sampled: "Latest sample",
  },
  nodeTransport: {"grpcServerHint":"Use a service name such as palsproxy, or an absolute method path such as /friends/node/Stream. An optional |MultiStream suffix names the separate multi-message method. Clients receive the single-message path. Nested paths and custom methods require Mihomo. For sing-box, use a service name or /single-service/Tun.","grpcClientHint":"Match the upstream service name or absolute single-message path, such as /friends/node/Stream. Server-only |MultiStream aliases are not accepted here. Mihomo supports nested paths and custom methods. For sing-box, use a service name or /single-service/Tun.","h2Path":"HTTP/2 path","h2Host":"HTTP/2 Hosts (optional)","h2HostsHint":"One Host per line, up to 16. Leave blank to use the defaults. This list is separate from SNI.","h2Hint":"Match the server path and Host. For Trojan or VLESS with UDP or multiplexing over HTTP/2, use sing-box with TLS. Current Mihomo cannot use these combinations; choose another transport when using Mihomo.","xhttpPath":"XHTTP path","xhttpHost":"XHTTP Host (optional)","xhttpMode":"XHTTP mode","xhttpHint":"Match the server path, Host and mode. Current Mihomo supports XHTTP with VLESS only; sing-box does not support XHTTP.","upgradePath":"HTTPUpgrade path","upgradeHost":"HTTPUpgrade Host (optional)","service":"gRPC service name","network":"Transport","path":"WebSocket path","host":"WebSocket Host (optional)","hint":"Match the server transport and path. Connection security is configured separately; Host headers are distinct from SNI.","vision":"Vision requires TCP. Select Standard flow to use WebSocket, gRPC, HTTPUpgrade or XHTTP."},
  nodes: {
    flowDefault: "Standard",
    connectionOnly: "Connection & DNS",
    protocol: "Protocol",
    cipher: "Encryption method",
    shadowsocksHint: "Shadowsocks does not require a TLS certificate. Each member receives independent credentials.",
    title: "Proxy endpoints",
    hint: "Use different protocols or ports on this server. Each endpoint is a subscription node and inherits access from the server’s source.",
    add: "Add proxy endpoint",
    edit: "Edit endpoint",
    archive: "Archive endpoint",
    archiveTitle: "Archive “{{name}}”?",
    archiveHint:
      "Remove this endpoint from desired configuration and retain usage history. The remote listener stops after Agent synchronization; restoration is not available.",
    empty: "No proxy endpoints on this server yet.",
    pairFirst: "Pair the Agent in Overview first.",
    versions: "Desired revision {{desired}} · Agent applied {{applied}}",
    membersCount: "Authorized members: {{count}}",
    inactive:
      "Disabled members will be removed according to current source sharing on the next Agent sync.",
    editorHint:
      "The Agent applies saved settings on this server. Restarting proxy services interrupts active connections.",
    name: "Endpoint name",
    listen: "Listen IP",
    port: "Listen port",
    server: "Client connection domain / IP",
    server_port: "Client connection port",
    server_name: "TLS server name",
    certificate_ref: "Local certificate alias",
    certificateHint:
      "Configure this alias and its certificate files on the Agent first. This form does not upload private keys or create DNS records.",
    members: "Authorized members",
    memberHint:
      "Select members allowed to use this endpoint. Selection persists across pages. Removed members get new passwords when re-added. No selection means no member access.",
    removeInactive: "Remove suspended members",
    invalid: "Check the name, IP, ports, domain and certificate alias.",
    sharingManaged:
      "New endpoints join this server’s source and inherit its sharing settings. New sources are private by default. Manage access in the source library.",
  },
  nodeState: {
    pause: "Pause endpoint",
    resume: "Resume endpoint",
    pauseTitle: "Pause “{{name}}”?",
    resumeTitle: "Resume “{{name}}”?",
    pauseHint:
      "Stop future subscription distribution and request removal from the Agent runtime. Configuration and the reserved port are retained. Existing connections may continue until the Agent applies the new configuration; offline servers cannot confirm a stop.",
    resumeHint:
      "Make this endpoint available for distribution again and request its current configuration on the Agent. Saving does not confirm it is running. Current sharing permissions still apply.",
    pausedIntent: "Paused in panel",
    waitingStop: "Pause requested; Agent stop unconfirmed",
    stopped: "Pause acknowledged by Agent",
  },
  nodeDetail: {
    actions: { view: "View", edit: "Edit", archive: "Archive" },
    statusTitle: "Endpoint status",
    back: "Back to endpoints",
    parent: "Server · {{name}}",
    ownerAction: "The server owner handles this.",
    archivedEmpty: "No archived endpoints.",
    archivedHint:
      "Archived endpoints retain settings and usage history. The remote listener stops after the Agent syncs.",
    list: { active: "Current endpoints", archived: "Archived endpoints" },

    open: "View endpoint",
    title: "Proxy endpoint details",
    missing:
      "This endpoint is unavailable or archived. Return to the server to view its current endpoints.",
    tabs: {
      overview: "Overview",
      usage: "Usage",
      connection: "Connection & certificate",
      events: "Events",
    },
    appliedHint:
      "Revisions track server-wide sync. Check the listener, TLS handshake and outbound connectivity separately.",
    eventsHint:
      "Panel actions for this endpoint. Agent runtime logs are not collected here yet.",
  },
  adminSourceAttention: {"title":"Sources needing attention","viewAll":"View all {{count}} sources","hint":"Current resource state, ordered by issue priority. Up to five sources are shown.","inspect":"View resource","empty":"No sources need attention.","filter":"Issue filter","allStates":"All resource states","anyIssue":"Needs attention","showAllResources":"Show all resources","reasons":{"quarantined":"Quarantined","review":"Awaiting owner review","refresh_blocked":"Periodic refresh blocked","sync_failed":"Latest sync failed","awaiting_first_sync":"Awaiting first sync"}},
  adminMachineAttention: {"title":"Servers needing attention","hint":"Current control and runtime reports, showing up to five servers with failures first. Server owners manage repairs. Independently verified connectivity and certificate issues are available on each owned server.","inspect":"View server","owner":"View owner","empty":"No server setup or runtime issues recorded."},
  adminOperationAttention: {"title":"Tasks needing attention","window":"Sync failures from 24 hours, latest generation results, and script failures or unconfirmed runs from 7 days. Showing up to five tasks.","empty":"No tasks need attention.","stateFilter":"Task state","allStates":"All task states"},
  machineAttention: {
    refreshItems: "Refresh issues",
    summary: {"unknown_settings":"TLS settings awaiting verification · {{count}}","unknown":"Certificate observations unavailable · {{count}}","expired":"Expired certificates · {{count}}","expiring":"Certificates expiring within 7 days · {{count}}","retained":"Previous certificates retained after reload failure · {{count}}","not_yet_valid":"Certificates not yet valid · {{count}}"},
    checks: "Endpoint & certificate checks",
    inspect: "Inspect issues for {{name}}",
    clearControl: "No control or configuration issue observed",
    onDemand: "Endpoint and certificate details load when opened. Open a listed issue to handle it.",
    title: "Needs attention",
    hint: "Based on configuration, control reports and loaded certificates. This does not verify DNS, protocol handshakes or outbound connectivity.",
    empty:
      "No issues found in the available reports. This does not confirm end-to-end availability.",
    reasons: {
      pending: "Pairing is incomplete. Open server settings.",
      revoked: "Server access has been revoked. Review server settings.",
      stale:
        "No fresh report. Check the Agent and its connection to the panel.",
      waiting:
        "No current running acknowledgment. Check Agent startup and configuration.",
      diagnostic:
        "Only diagnostic heartbeats are reported. Start managed mode.",
      failed: "The Agent reported a core failure. Inspect the server runtime.",
      applying: "The latest configuration is not acknowledged yet.",
      pausePending: "Pause requested; remote stop is not confirmed.",
      certificateUnknown:
        "No current certificate observation. Open connection details.",
      certificateFuture: "The loaded certificate is not valid yet.",
      certificateRetained:
        "Certificate reload failed; previous certificate retained. Review connection details.",
      certificateExpired: "The loaded certificate has expired.",
      certificateExpiring: "The loaded certificate expires within 7 days.",
    },
  },
  usageSummary: {
    title: "Received usage",
    hint: "Deduplicated upload + download, grouped by when the panel received it (UTC). Includes delayed reports and archived endpoints; not exact traffic time, billing or your recorded allowance.",
    day: "Received today · UTC",
    month: "Received this month · UTC",
    empty: "No usage reports received in this period.",
    directions: "Upload {{upload}} · Download {{download}}",
    asOf: "Updated {{date}} UTC",
  },
  machineInventory: {
    countHint:
      "Current includes paused endpoints and excludes archived endpoints. These counts do not indicate connectivity or healthy endpoints.",
    idle: "No active endpoints. Stop acknowledged",
    nodes: "Endpoints",
    runtime: "Configuration report",
    counts: "{{current}} current · {{paused}} paused · {{archived}} archived",
    unknown: "Count unavailable",
  },
  machineFilters: {
    refreshList: "Refresh list",
    search: "Search server names",
    all: "All connection states",
    apply: "Search",
    clear: "Clear filters",
    empty: "No matching servers",
    emptyHint:
      "Change the name or connection filter. Other servers may be outside this view.",
  },
  fleet: {
    refreshSummary: "Refresh overview",
    title: "Server overview",
    hint: "All servers you can manage, independent of list filters. Control connection is not proxy health. Known online members are deduplicated across fresh observations and exclude loopback traffic; missing observations are unknown.",
    servers: "Servers",
    connected: "Control connected: {{count}}",
    nodes: "Configured endpoints",
    paused: "Paused: {{count}}",
    online: "Known online members",
    coverage: "Fresh observations: {{current}} / {{total}} servers",
    month: "Received this month",
    received: "UTC · deduplicated reported increments",
    expired: "Observation expired; refresh to update",
    asOf: "Snapshot: {{date}} UTC · includes all authorized servers",
  },
  nodeHealth: {
    title: "Health evidence",
    hint: "Separate control and local reports from independent network verification. Refresh reads stored evidence; it does not run an external probe.",
    setup: "Review server setup",
    connection: "DNS and certificates",
    overall: {
      partial:
        "Local operation reported; public proxy availability remains unverified.",
      attention: "Reported issues need attention. Review the layers below.",
      unknown: "Not enough current evidence to confirm operation.",
      maintenance:
        "Pause requested. Check configuration acknowledgement before assuming the listener has stopped.",
      archived: "Archived endpoint; no current health claim.",
      expired: "Evidence expired. Refresh before using these observations.",
    },
    layers: {
      control: "Control connection",
      configuration: "Configuration version",
      core: "Proxy process",
      certificate: "Reported certificate",
      listener: "Public listener",
      handshake: "Protocol authentication",
      egress: "Proxy egress",
      dns: "DNS resolution",
    },
    states: {
      warning: "Needs attention",
      reported: "Reported",
      pending: "Awaiting confirmation",
      failed: "Failed",
      stale: "Expired",
      unknown: "Unknown",
      unverified: "Not verified",
      not_applicable: "Not applicable",
    },
    descriptions: {
      control: "A received Agent heartbeat proves control communication only.",
      configuration:
        "Compares the applied server configuration version with the desired version.",
      core: "Agent-reported process state for the server. This is not an independent test of this endpoint listener.",
      certificate:
        "Agent-reported leaf certificate for this endpoint version. It does not prove that the public endpoint serves the same certificate.",
      listener:
        "No independent public TCP/UDP listener observation is available.",
      handshake:
        "No independent authenticated protocol handshake observation is available.",
      egress:
        "No restricted probe through this proxy to a fixed test target is available.",
      dns: "Stored DNS resolution for this endpoint version. Resolved addresses do not prove they match the intended server or that it is reachable.",
    },
  },
  machineListMonitor: {
    title: "Monitor a server",
    choose: "Choose server",
    pickerHint:
      "Search and page through all servers you can access, independently of the list filters.",
    hint: "Inspect one server at a time. The selection is saved in the address; these charts are not totals across servers.",
    empty: "Choose a server to view its observations.",
    details: "Server details",
    open: "Monitor {{name}}",
  },
  machineDetail: {
    scope: {
      nodes: "Configure protocols and listening ports on this server and inspect certificates loaded by the Agent.",
      usage: "Member traffic and presence across this server’s endpoints.",
      events: "Server activity. Open an endpoint for its individual history.",
      settings: "Manage the server name, cost records and Agent connection.",
    },
    monitoring: "Monitoring",
    metrics: {
      traffic: "Traffic",
      presence: "Online members",
      resources: "System resources",
    },
    nodeSummary: "Endpoint overview",
    manageNodes: "Manage endpoints",
    configured: "Endpoints on this page · {{count}}",

    tabs: {
      overview: "Overview",
      nodes: "Proxy endpoints",
      usage: "Usage",
      events: "Activity",
      settings: "Server settings",
    },
    eventsHint:
      "Control-panel actions for this server. Agent runtime logs and endpoint activity are not included yet.",
  },
  machineSetup: {
    pendingHint: "Prepare the Agent on a server you manage, then generate a pairing token.",
    uncertain:
      "Creation is unconfirmed and the name is preserved. Retry verifies the same request without creating a duplicate server.",
    title: "Connect and run the server",
    hint: "The Agent syncs settings and reports heartbeats. Test the proxy in your client to confirm connectivity.",
    guide: "View setup steps",
    install: "Prepare the Agent",
    installHint:
      "Use an Agent built from this project's source. On the target server, install the Go version required by go.mod and run these commands in apps/agent using Bash.",
    pair: "Prepare private directories and pair",
    pairHint:
      "Use the account that owns these directories and replace the panel address with this instance. Obtain a short-lived pairing token above and paste it at the prompt, not into commands or configuration. Keep the original identity directory after pairing; do not pair again.",
    configure: "Save managed configuration and prepare certificates",
    configHint:
      "Save this content as /var/lib/palsproxy/managed.json. The machine ID is filled in; directories must match enrollment.",
    certHint:
      "Endpoints using local TLS certificates need a certificate mapping. For certificate_ref main, place a valid fullchain.pem and privkey.pem in the certificates directory with private key permissions 0600. Other aliases need matching local mappings. Check the endpoint form and compatibility matrix for supported protocols and transports. An empty endpoint configuration can start; add endpoints and then verify actual connections.",
    nodes: "Configure endpoints and connections",
    start: "Start and wait for actual reports",
    startHint:
      "Keep the same panel environment variable and first check startup in the foreground. The control command only sends diagnostic heartbeats; managed runs the core. Refresh to verify a fresh heartbeat and applied revision. Process supervision and public proxy connectivity require separate verification.",
    localHint:
      "Add --allow-local-http to enroll and managed only for literal loopback HTTP testing. Remote servers should use HTTPS.",
    states: {
      pending: "Awaiting pairing",
      revoked: "Identity revoked",
      waiting: "Awaiting managed runtime report",
      stale: "Report expired",
      diagnostic: "Diagnostic heartbeat only",
      applying: "Awaiting current configuration",
      reported: "Current core runtime reported",
      failed: "Core runtime failed",
    },
  },
  machines: {
    pairComplete:
      "Agent paired. Close this window and refresh the details to check heartbeats.",
    pairRevoked: "Connection credentials were revoked. Pairing is unavailable.",
    pairExpired:
      "This token has expired. Close the window, refresh the server, then generate a new token.",
    allowed: "Allowed servers",
    allowCreate: "Allow server creation",
    keyHint:
      "Only explicitly selected owned servers are accessible, up to 100. Pairing permission allows both issuing pairing tokens and revoking machine credentials; renaming does not require it.",
    pair: "Pair Agent",
    pairTitle: "Connect “{{name}}”",
    pairHint:
      "Generate a pairing token valid for 10 minutes. A new token revokes previous unused tokens. The secret is no longer shown after closing this dialog.",
    issue: "Generate pairing token",
    expires: "Expires {{time}}",
    token: "Pairing token",
    installCommand: "Install command",
    quickRun: "Connect over SSH to your Linux server (x86_64 or ARM64 with systemd). Paste the command as root or a sudo user and press Enter.",
    quickVerify: "After installation, return here and select Refresh. A recent heartbeat confirms connection. The service starts immediately and at boot.",
    copyInstall: "Copy install command",
    installWarning: "Only run this command if you trust the panel. It contains a one-time token that may appear in process lists, your clipboard and shell history. Do not share it.",
    quickHint: "Select Pair Agent to generate and copy an install command with a pairing token.",
    quickRestart: "For a one-click installation, restart the service and check its status without pairing again.",
    quickGuide: "Select Pair Agent, generate a pairing token, then copy the full install command.",
    copyToken: "Copy token",
    copied: "Copied",
    copyFailed: "Copy failed. Select and copy the text above manually.",
    pairSteps:
      "In the target server’s private environment, set PALSPROXY_PANEL_ORIGIN to this panel’s address and PALSPROXY_ENROLLMENT_TOKEN to the copied token. Replace the directory below with a private identity directory whose parent exists. Remove the token environment variable after pairing, then return to the overview to configure and start managed mode. Keep tokens out of arguments and logs.",
    localPair:
      "For literal loopback HTTP testing only, add --allow-local-http to enroll. Remote panels require HTTPS. Pairing does not mean the managed core has started.",
    revoke: "Revoke connection credentials",
    revokeTitle: "Revoke credentials for “{{name}}”?",
    revokeHint:
      "The Agent will no longer be able to report, and existing pairing tokens will become invalid. This does not confirm the remote proxy has stopped.",
    revokeRecovery: "You can pair again in Server settings. Endpoints and usage history are kept.",
    reset: "Pair again",
    resetTitle: "Pair “{{name}}” again?",
    resetHint: "Old credentials and pairing tokens expire immediately. Server ID, endpoints and usage are kept. Uninstall the old Agent before reinstalling on the same host.",
    resetConfirm: "Confirm pairing reset",
    deleteServer: "Delete server",
    deleteTitle: "Delete “{{name}}”?",
    deleteHint: "The server and its managed source will be removed. Credentials expire immediately. Usage and audit history are kept. The panel will leave the Agent and external DNS records in place.",
    deleteImpact: "Endpoints to archive: {{nodes}}. Potentially affected subscriptions: {{subs}}. Endpoints with DNS records: {{dns}}.",
    deleteAck: "I understand this is permanent and subscriptions will lose access to this source.",
    previewChanged: "Server details have changed. Refresh the page and review the impact again.",
    dnsPending: "Resolve pending DNS operations, then reopen this dialog.",
    deleteConfirm: "Confirm deletion",
    uninstallHint: "To uninstall, run this on the original host. It disables the service and backs up data. Restore local certificates as needed after reinstallation.",
    copyUninstall: "Copy uninstall command",
    revokeConfirm: "Confirm revocation",
    cancel: "Cancel",
    detail: "Server details",
    save: "Save name",
    title: "My servers",
    hint: "Pair the Agent to run multiple proxy endpoints on one server. Manage node sharing in the source library.",
    refresh: "Refresh",
    create: "Add server",
    name: "Server name",
    connection: "Control connection",
    last: "Last heartbeat",
    agent: "Agent version",
    never: "No report",
    pending: "Awaiting pairing",
    revoked: "Credentials revoked",
    unknown: "Unknown",
    connected: "Connected",
    stale: "Heartbeat overdue",
    empty: "No servers yet",
    emptyHint: "Add a server and pair its Agent when you want to contribute your own lines. You can already use imported or shared lines.",
    createHint:
      "Name your existing server, then install and pair the Agent to add proxy endpoints.",
  },
  usage: {
    actions: "Actions",
    access: "Current access",
    available: "Authorized",
    unavailable: "Unauthorized or source unavailable",
    title: "Usage",
    hint: "Records belong to subscription owners and include personal use. Selecting a source does not mean it was downloaded. Download counts do not measure online users or traffic; forwarded links remain attributed to their owners.",
    member: "Member",
    active: "Active subscriptions",
    paused: "Paused subscriptions",
    downloads: "Distributions",
    last: "Last download",
    never: "No download record",
    empty: "No references or distribution records yet.",
    history:
      "Distribution tracking starts when this feature is enabled. Earlier downloads are not backfilled; no record does not mean never used.",
  },
  subscriptionAliases: {
    summary:
      "Only affects this subscription. Leave blank to use the source name.",
    title: "Output aliases",
    label: "Alias for {{name}}",
    hint: "Names apply only to this subscription. Leave blank to use the source name. Aliases follow stable node IDs and do not select nodes. Scripts and templates may rename them later. Client output retains a unique prefix and up to 15 characters of the name.",
    missing:
      "Aliases for unavailable nodes ({{count}}) are retained and have no effect until those IDs return.",
    clearMissing: "Remove unavailable node aliases",
  },
  subscriptionNodeChanges: {
    title: "Candidate node changes",
    hint: "Compare saved selection and draft against the same current sources, before scripts, templates and download limits.",
    refreshing: "Refreshing source metadata; counts may change.",
    partial:
      "Incomplete sources · {{count}}. Counts cover only comparable candidates; final save revalidates all dependencies.",
    added: "Added",
    removed: "Removed",
    renamed: "Renamed",
    unchanged:
      "No candidate additions, removals or renames in this comparison.",
    details: "View node changes",
    before: "Previous name · {{name}}",
  },
  subscriptionChanges: {
    parameters: "Change processing parameters",
    title: "Review changes",
    added: "Add sources ({{count}})",
    removed: "Remove sources ({{count}})",
    changed:
      "Update selection, aliases or availability requirements for sources ({{count}})",
    order: "Change source order",
    name: "Rename to “{{name}}”",
    target: "Change client format",
    template: "Change the pinned processing version",
    unchanged: "No configuration changes.",
    hint: "Changes apply after a successful save. The subscription link stays the same; current permissions and dependencies are checked again.",
    discard: "Discard changes",
  },
  nodeMetadata: {
    blockedHostnames: "Blocked destinations",
    blockedHostnamesHint: "Exclude this node for up to 16 destinations, one per line. Use ai.example for one host, .corp.example for a domain and its subdomains, or a network such as 192.0.2.0/24 or 2001:db8::/32.",
    blockedCount: "{{count}} blocked destinations",
    allRegions: "All region labels",
    edit: "Edit labels",
    editNamed: "Edit labels for {{name}}",
    hint: "Manual regions override automatic detection for selection and routing. Neither verifies the exit location.",
    region: "Region code",
    regionHint:
      "Two-letter region code, for example JP. Leave blank for automatic detection.",
    tags: "Tags",
    tagsHint: "One tag per line, up to 10 unique tags of 32 characters each. Templates and scripts can use these tags to choose lines for a purpose.",
    impact:
      "Saving affects subscriptions that follow these labels. Connection credentials stay associated with the same node identity.",
    unknown: "Region unknown",
    regions: "Region labels",
    tagRules: "Node tags",
    ruleHint:
      "Within each list, any selected value matches. All condition groups must match. Manual regions override automatic detection. Tags only match labels added by the source owner.",
    noLabels:
      "No options available. The source owner can add labels in the node list.",
  },
  subscriptionRules: {
    title: "Follow selection rules",
    name: "Original name contains",
    protocols: "Protocols",
    hint: "New matching nodes are included automatically. Empty conditions include all nodes.",
    details:
      "New matching nodes are included automatically. The name and protocol conditions both apply. Names ignore case and use literal text. Empty conditions include all nodes; output aliases do not affect matching.",
  },
  subscriptionNodes: {
    ruleExcluded: "Excluded by selection rules",
    incompleteEmpty:
      "Source data is incomplete. Retry the failed sources to check for matching nodes.",
    title: "Subscription nodes",
    saved: "Saved selection",
    draft: "Unsaved selection",
    hint: "Preview using current source metadata, before scripts, templates or download limits. Source changes may affect this list. Final client output is checked again when downloaded.",
    search: "Search node or source names",
    source: "Source",
    allSources: "All sources",
    inclusion: "Selection result",
    allNodes: "All candidate nodes",
    included: "Selected candidate",
    excluded: "Not included",
    notSelected: "Not in fixed selection",
    sourceUnavailable: "Source distribution unavailable",
    selectionUnavailable: "Fixed selection contains missing nodes",
    missing: "Selected node no longer available",
    original: "Original name · {{name}}",
    node: "Node",
    unavailableSource: "Unable to load selected source {{index}}.",
    partial: "Partial results · {{count}} matching nodes",
    count: "Matching nodes · {{count}}",
    empty: "No matching nodes. Adjust the filters or selected sources.",
    clear: "Clear filters",
    previous: "Previous",
    next: "Next",
  },
  subscriptions: {
    historicalRecord: "Historical cost and traffic record",
    recordHint:
      "Private monthly cost and traffic notes. These records do not limit traffic or change your subscription link or node configuration.",
    saveRecord: "Save record",
    clearRecord: "Clear record",
    templateTitle: "Configuration template",
    chooseTemplate: "Choose template",
    defaultTemplate: "No personal template",
    pinnedTemplate: "Selected recipe {{id}} · version {{version}}",
    templateHint:
      "Smart routing runs when no personal script or template is selected. Select an API-uploaded YAML or JSON template or JavaScript and save to pin its version. Select a newer version here to upgrade. Personal scripts require isolated execution.",
    noTemplates:
      "No recipes on this page. Browse other pages or upload one through the API.",
    title: "My subscriptions",
    hint: "Choose your own or shared sources, save, then copy one subscription link to your client. Each download rechecks access and source IP budgets.",
    name: "Subscription name",
    status: "Status",
    updated: "Last updated",
    create: "Create subscription",
    save: "Save changes",
    target: "Mihomo uses YAML, sing-box uses JSON, and Surge uses .conf. Existing template and script nodes, groups and rules are converted to the selected format. Unsupported protocols or transports must be adjusted before saving.",
    chooseSources: "Choose sources",
    usagePrivacySummary: "Source owners can see your display name and download records. Your subscription details stay private.",
    usagePrivacyDetails: "Usage records and privacy",
    usagePrivacy:
      "Using a friend's source records the associated member and download times and counts. Source owners will be able to see your display name, reference counts and download records, but not private subscription names, other sources or browsing history. Records are attributed to the subscription owner, even if a link is forwarded; they do not identify who is actually online.",
    sourcesHint:
      "Only accessible sources can be selected. Follow all nodes by default; fix individual nodes or require a source when needed.",
    nodeCount: "{{count}} nodes",
    nodeCount_one: "{{count}} node",
    nodeCount_other: "{{count}} nodes",
    noSources:
      "No sources yet. Add nodes to the source library or ask a friend to share.",
    selectedSource: "Selected source",
    remove: "Remove",
    required: "Required source",
    optional: "Optional source",
    requiredHint:
      "If a required source is unavailable or full, the download fails. Optional sources are omitted. At least one usable node is needed to return a configuration.",
    selection: "Node selection",
    fixedHint: "Select at least one node. Newly added nodes stay unselected.",
    followAll: "Follow all nodes",
    fixed: "Use selected nodes",
    missingNodes:
      "Some selected nodes were removed. Choose again or follow all nodes.",
    active: "Active",
    paused: "Paused",
    empty: "No subscriptions yet. Choose sources and save once to create one.",
    createHint:
      "Name it, choose sources and save. A default link is created automatically; no separate build or publish step.",
    detailHint:
      "These are candidate nodes. Downloads use current access and source budgets. Anyone with the link can use its nodes, so keep it private.",
    edit: "Edit subscription",
    cancelEdit: "Close editor",
    pausedHint:
      "Paused subscriptions cannot be downloaded. Nodes already saved on a client cannot be remotely removed.",
    copyLink: "Copy subscription link",
    copied: "Copied",
    pause: "Pause subscription",
    resume: "Resume subscription",
    reset: "Reset link",
    confirmReset: "Confirm reset",
    resetHint:
      "The old link stops working immediately. Update your clients with the new link. This does not clear source IP history or revoke nodes already downloaded.",
    copyFallback: "Clipboard access was denied. Copy the link below manually.",
    link: "Private subscription link",
  },
  distribution: {
    indexPending:
      "Source indexing is incomplete; delivery is paused. Existing source owners need to sign in and save a source to complete the upgrade.",
    effective:
      "Effective shared limit: {{max}} network IPs per {{hours}} hours.",
    effectiveOff: "No shared IP limit is currently enabled.",
    accountHint:
      "Copies of the same account share usage across members and apply the stricter settings. Only sources you manage are listed below; friends’ private sources remain hidden.",
    title: "Subscription download IP budget",
    hint: "Limit distinct network IPs receiving these nodes within a time window. All subscription addresses and formats using a source share its budget.",
    count: "{{value}} network IPs recorded in the current window",
    boundary:
      "These records count network IPs admitted to receive nodes, not online devices. They cannot guarantee compliance with upstream limits.",
    enabled: "Limit subscription download IPs",
    behavior:
      "When full, new IPs omit this source from their configuration. IPs already in the window may refresh. All sources in the budget group use this policy.",
    max: "Maximum distinct download IPs",
    window: "Rolling window",
    hours: "{{value}} h",
    days: "{{value}} d",
    minutes: "{{value}} minutes",
    lowerHint:
      "Lowering the limit keeps existing records. Existing IPs may refresh; new IPs wait for capacity.",
    shared: "Sources sharing this budget",
    sharedHint:
      "Your repeated imports of the same URL or node credentials automatically share a budget and retain history. Link other sources for the same account manually. Changes affect every listed source.",
    merge: "Share budget with another source",
    target: "Source from the same upstream account",
    choose: "Choose a source",
    mergeWith: "Also merging: {{names}}",
    mergeHint:
      "Merging preserves issued IP records, takes the smallest enabled limit and the longest window. Groups cannot be split to reset usage; the shared policy remains editable.",
    confirm:
      "I confirm these sources belong to the same account and should share their budget",
    confirmMerge: "Merge budgets",
  },
  sourceDetail: {
    statusPaused: "Providing nodes is paused. You and your friends can no longer use this source in newly downloaded configurations.",
    statusRefreshPaused: "Refreshing is paused. Existing nodes remain available under the current sharing settings.",
    statusArchived: "Archived. Refreshing and distribution have stopped. Restoring keeps the previous pause settings.",
    purposes: "Source purposes",
    purposesHint: "Enter a hostname, a suffix such as .corp.example (includes the domain and its subdomains), or a network such as 10.8.0.0/16. Leave the tag empty to include all its nodes. People with access to this source can see these rules.",
    destinationKind: { hostname: "Hostname", suffix: "Domain and subdomains", cidr: "IP network" },
    purposeFields: { name: "Purpose name", target: "Destination", tag: "Candidate node tag (optional)" },
    addPurpose: "Add purpose rule", removePurpose: "Remove rule", allPurposeNodes: "All nodes in this source", purposeTag: "Tag · {{tag}}",
    purposeInvalid: "Check the purpose name and destination. Use the network address for a CIDR and enter each destination only once.",
    backToSource: "Back to source",
    overview: "Overview",
    nodes: "Nodes",
    sharing: "Sharing and limits",
    usage: "Usage",
    history: "Update history",
    count: "Node count",
    owner: "Owner",
    you: "Me",
    allowanceUnknown:
      "Source account allowance: unknown. No verified upstream allowance is available; this is not personal measured traffic.",
    manualSnapshot:
      "Manually maintained snapshot. Saved node changes apply without an upstream sync.",
    unavailableTab:
      "This section is unavailable or you do not have access. Choose a visible section.",
    sharingHint:
      "Sharing and distribution IP budgets are checked separately. Sharing changes cannot recall third-party credentials already downloaded.",
    refreshHistory: "Refresh history",
    historyHint:
      "Configuration actions and sync outcomes, with safe summaries only. No subscription URLs, passwords or raw configuration.",
    saved: "Saved",
    noHistory: "No updates yet.",
    member: "Circle member",
    hint: "Manage this source and its nodes. Recipients see authorized summaries; only the owner can edit connection settings.",
  },
  sourceNodes: {
    saveNode: "Save node",
    upstream: "Upstream details",
    upstreamFor: "Upstream details for {{name}}",
    upstreamDescription: "From the last successful import. Your subscription template can change the final routes.",
    domainHints: "Suggested domains",
    importedGroups: "Recorded upstream groups",
    purposes: { ai: "AI", gaming: "Gaming", streaming: "Streaming" },
    keepPassword:
      "Leave blank to keep the saved credential. The website never reads or displays the previous password or UUID.",
    manualHint:
      "Owners maintain nodes; subscription delivery still rechecks sharing and distribution limits.",
    managedHint:
      "These nodes belong to your server. Manage their configuration on the server page.",
    upstreamHint:
      "Upstream nodes are read-only. Refresh the upstream subscription to update this list.",
    identityChanged:
      "Connection settings changed, creating a new node ID. Subscriptions fixed to the old node must select it again.",
    search: "Search node names",
    allProtocols: "All protocols",
    editNamed: "Edit node {{name}}",
    deleteNamed: "Delete node {{name}}",
    edit: "Edit node",
    delete: "Delete node",
    manageServer: "Manage on server",
    noMatches: "No matching nodes.",
    empty:
      "This source has no nodes. Add a manual node or sync the upstream source.",
    editHint:
      "Renaming keeps the node ID. Connection changes create a new ID. Leave the credential blank to keep it. Review subscription references before saving.",
    review: "Review node changes",
    deleteHint:
      "This node will stop being distributed; other nodes remain. Deleting the last node keeps an empty source that you can add nodes to again.",
    impact:
      "Subscriptions referencing this node: {{all}} use all nodes and {{fixed}} select this node explicitly.",
    referenceHint:
      "Connection changes or deletion invalidate fixed selections of the old node. Subscriptions using all nodes follow source updates. Other members’ private subscription names stay hidden.",
    stale:
      "The editing baseline differs from the current source. Return to the editor and review the latest settings.",
    add: "Add node",
    addHint:
      "Saved nodes automatically join subscriptions that use all nodes from this source. Fixed selections remain unchanged.",
  },
  sourceLifecycle: {
    moreActions: "More actions",
    affectedMembers_one: "{{count}} member has a subscription that uses this source.",
    affectedMembers_other: "{{count}} members have subscriptions that use this source.",
    moreAffected_one: "{{count}} more member",
    moreAffected_other: "{{count}} more members",
    title: "Source state and maintenance",
    hint: "Refresh controls upstream fetching; distribution controls delivering nodes to subscriptions. They are independent. Resuming or restoring preserves the other settings.",
    pause_refresh: "Pause refresh",
    resume_refresh: "Resume refresh",
    pause_distribution: "Pause distribution",
    resume_distribution: "Resume distribution",
    archive: "Archive source",
    restore: "Restore source",
    delete: "Delete source",
    pause_refreshHint:
      "Stop further fetches and cancel queued or running sync results. Saved nodes remain distributable. An upstream request already sent may finish, but its result will not be applied.",
    resume_refreshHint:
      "Allow refreshing again. This does not start a sync or resume paused distribution.",
    pause_distributionHint:
      "Immediately stop delivering this source to every subscription, including your own. Third-party credentials already downloaded by clients cannot be recalled.",
    resume_distributionHint:
      "Allow delivery again, subject to sharing authorization and IP budgets. This does not undo archiving.",
    archiveHint:
      "Keep this source and its history while stopping refresh and delivery. Referencing subscriptions are affected but are not deleted.",
    restoreHint:
      "Undo archiving while preserving refresh and distribution pauses. Revoked identities stay revoked.",
    deleteHint:
      "Remove the source from the library and stop future fetching and delivery. This cannot be undone. History and account budget records are retained; other members’ subscriptions are not deleted.",
    impact:
      "Affects {{active}} active and {{paused}} paused subscriptions across {{members}} members.",
    jobs: "Active sync tasks: {{count}}. Confirming cancels these tasks so outdated results cannot be applied.",
    privateDependencies:
      "Only the count of {{count}} other members’ subscriptions is shown; their private names stay hidden.",
    moreDependencies:
      "Only the first 50 personal subscriptions you can read are listed; other references are included in the totals.",
    managedHint:
      "The Agent revokes self-hosted connection identities on its next pull and acknowledgment. Saved panel changes do not mean applied configuration.",
    reviewAgain: "Review current impact",
    distributionPaused: "Distribution paused",
    refreshPaused: "Refresh paused",
  },
  sourceSync: {
    httpStatus: "HTTP {{status}} · {{reason}}",
    authenticationRequired: "The provider requires authentication. Check the subscription URL and the credentials supplied by your provider.",
    downloadForbidden: "The provider declined the download from PalsProxy. If the link works in your client, ask your provider whether it offers a subscription URL for server-side sync.",
    urlUnavailable: "Check that the subscription URL is current and complete.",
    upstreamServerError: "The upstream returned a server error. Try again later.",
    waiting: "Waiting for automatic refresh",
    waitUntil: "The next automatic refresh can start at {{date}}.",
    help: "About refreshes",
    hint: "Saving a subscription URL starts the first fetch immediately. A manual refresh starts a new attempt and shows the result here.",
    queued: "Waiting to start",
    running: "Syncing",
    failed: "Sync failed",
    never: "Not synced yet",
    succeeded: "Sync succeeded",
    noSnapshot: "No valid node snapshot yet.",
    lastAttempt: "Last refresh failed. {{reason}}",
    stale: "The last valid nodes are retained and may be outdated.",
    retry: "Retry sync",
    cancelled: "Sync cancelled",
    cancelledHint:
      "The source or its authorization changed. Review the latest source, then retry.",
  },
  sources: {
    managedRecordHint:
      "This record comes from the server. Maintain it in server settings.",
    manageServerRecord: "Manage server record",
    managed: "Self-hosted nodes",
    managedHint:
      "Nodes are managed on the server. Sharing updates connection identities on the next Agent sync. Downloads require applied configuration and a current heartbeat.",
    kind: "Source type",
    fromURL: "Import subscription URL",
    fromText: "Paste subscription content",
    manual: "Enter nodes manually",
    url: "Upstream subscription URL",
    urlHint:
      "Paste the full HTTPS subscription URL from your provider, including any query parameters.",
    refresh: "Refresh upstream",
    changeURL: "Replace upstream URL",
    changeURLHint:
      "The new URL replaces the old one only after a successful import. Failures preserve the previous URL and nodes.",
    refreshedAt: "Last successful refresh: {{date}}",
    refreshFailed:
      "The latest refresh failed. The previous valid nodes are retained.",
    removeGroup: "Remove group approval",
    savedApprovalCount: "Saved approval list: {{count}} members",
    currentApprovalCount: "Current members confirmed: {{count}}",
    pendingApprovalCount: "New members awaiting confirmation: {{count}}",
    approvedCount: "{{count}} approved members",
    approvedCount_one: "{{count}} approved member",
    sharedBy: "Shared by {{name}}",
    title: "Source library",
    name: "Source name",
    add: "Add source",
    hint: "Sources are inputs: your nodes or nodes shared by friends. Add them to a subscription before using them in a client.",
    boundary:
      "Import a subscription URL, paste its content or enter nodes manually. Select sources in My subscriptions to generate a client configuration. Source lists hide credentials.",
    visibility: "Sharing",
    private: "Only me",
    circle: "Entire circle",
    groups: "Selected groups",
    record: "Monthly cost and traffic record",
    recordHint:
      "For reference only. These values do not bill, limit use or measure actual traffic.",
    cost: "Monthly cost",
    currency: "Currency",
    trafficSummary: "Monthly traffic",
    traffic: "Monthly allowance (GB)",
    notes: "Notes",
    exclusions: "Excluded members ({{count}})",
    exclusions_one: "Excluded member ({{count}})",
    exclusionHint:
      "Selected members cannot use this source through the circle or any group. The owner always retains their own access.",
    protocolHint:
      "Select a protocol and enter its connection settings. Your subscription client must support the selected protocol and transport. Settings are validated on save. TLS connections require valid certificates or explicitly configured trust.",
    nodeIndex: "Node {{number}}",
    nodeName: "Node name",
    protocol: "Protocol",
    server: "Server address",
    port: "Port",
    password: "Node password",
    cipher: "Cipher",
    sni: "TLS domain (SNI)",
    udp: "Enable UDP",
    removeNode: "Remove node",
    addNode: "Add another node",
    nodes: "Nodes",
    mine: "Mine",
    active: "Active",
    archived: "Archived",
    empty: "No visible sources yet. Start by adding your own nodes.",
    safeNodes:
      "Only names and protocols are shown. Addresses and passwords are not disclosed.",
    edit: "Edit name and purposes",
    replace: "Replace node list",
    archive: "Archive source",
    restore: "Restore source",
    createHint:
      "New sources are private by default. You can change who can use this source below.",
    replaceHint:
      "This replaces the entire list: enter all nodes. Renaming keeps node identity; changing a connection or password creates a new identity.",
  },
  circle: {
    moreGroupMembers: "And {{count}} other members",
    moreGroupMembers_one: "And {{count}} other member",
    moreGroupMembers_other: "And {{count}} other members",
    groupPreview: "Member preview",
    emptyGroupMembers: "No active members in this group.",
    viewGroupMembers: "View members",
    chooseAvatar: "Choose photo",
    avatar: "Profile photo",
    removeAvatar: "Remove photo",
    avatarHint:
      "PNG, JPEG or WebP, up to 5 MB and 16 megapixels. Resized to 256 px locally. Save to apply; visible to circle members.",
    visibleShareCount: "{{count}} shares visible to you",
    visibleShareCount_one: "{{count}} share visible to you",
    visibleShareCount_other: "{{count}} shares visible to you",
    shareCountUnknown: "Visible share count unavailable",
    bio: "Bio",
    bioHint: "Up to 280 characters, visible to circle members.",
    groupsLoadFailed:
      "The group list could not load. Check again to retry. Your selected filters are kept.",
    searchMembers: "Search nicknames",
    filterGroup: "Filter members by group",
    allGroups: "All groups",
    selectedGroup: "Selected group",
    clearFilters: "Clear filters",
    moreGroups: "Load more groups",
    noMatchingMembers:
      "No members match these filters. Adjust or clear the filters.",
    activity: "My activity",
    activityHint:
      "Only your own actions are shown. Passwords, key secrets and invitation links are excluded.",
    time: "Time",
    action: "Action",
    resource: "Resource ID",
    invitations: "Invitations",
    invitationListHint:
      "Owners can revoke any invitation; other members manage only their own. Only the creator can recover an active link. Revoked or used links cannot be recovered.",
    anyEmail: "Any email",
    consumed: "Used",
    expired: "Expired",
    profile: "Public profile",
    events: {operation_cancel:"Cancelled sync task",operation_retry:"Queued generation again",notice_created:"Announcement drafted",notice_updated:"Announcement draft updated",notice_published:"Announcement published",notice_withdrawn:"Announcement withdrawn",
      machine_created: "Server added",
      machine_enrollment_issued: "Server pairing credential issued",
      machine_record_updated: "Server cost and traffic record updated",
      machine_revoked: "Server access revoked",
      machine_updated: "Server settings updated",
      recipe_version_deleted: "Template or script version deleted",
      recipe_deleted: "Template or script deleted",
      recipe_created: "Template or script created",
      recipe_version_uploaded: "Template or script version uploaded",
      subscription_generation_requested: "Subscription check requested",
      subscription_generation_succeeded: "Requested check succeeded",
      subscription_generation_failed: "Requested check failed",
      subscription_automatic_generation_succeeded: "Automatic check succeeded",
      subscription_automatic_generation_failed: "Automatic check failed",
      subscription_created: "Subscription created",
      subscription_deleted: "Subscription deleted",
      subscription_link_created: "Subscription link created",
      subscription_link_renamed: "Subscription link renamed",
      subscription_link_rotated: "Subscription link reset",
      subscription_link_status_changed: "Subscription link status changed",
      subscription_record_updated:
        "Subscription cost and traffic record updated",
      subscription_status_changed: "Subscription status changed",
      subscription_update_failed: "Configuration save failed",
      subscription_restore_failed: "Configuration restore failed",
      subscription_updated: "Subscription updated",
      instance_initialize: "Site initialized",
      sessions_revoke_others: "Signed out other sessions",
      node_configuration_published: "Published node configuration",
      dns_connection_created: "DNS connection saved",
      dns_connection_rotated: "DNS credential rotated",
      dns_connection_revoked: "DNS connection revoked",
      node_dns_binding_detached: "DNS binding detached",
      node_dns_operation_prepared: "DNS operation prepared",
      node_dns_operation_submitting: "DNS submission claimed",
      node_dns_operation_cancelled: "DNS operation cancelled",
      node_dns_operation_observed: "DNS recovery state recorded",
      node_dns_operation_confirmed: "DNS record ownership confirmed",
      node_dns_preview_created: "DNS change preview generated",
      node_dns_expectation_updated: "Expected DNS addresses updated",
      node_paused: "Node pause requested",
      node_resumed: "Node resume requested",
      node_archived: "Archived server node",
      node_probe_requested:"Requested a node probe",
      node_probe_completed:"Recorded a node probe result",
      node_probe_cancel_requested:"Requested probe cancellation",
      node_probe_install_reported:"Reported probe identity installation",
      node_probe_revoked:"Revoked probe identity",
      node_probe_invalidated:"Probe authorization expired or changed",
      agent_node_members_reconciled: "Updated managed node identities",
      source_record_updated: "Updated source record",
      source_node_metadata_updated: "Updated node labels",
      source_node_added: "Added source node",
      source_node_updated: "Updated source node",
      source_node_deleted: "Deleted source node",
      source_sync_queued: "Queued source sync",
      source_sync_succeeded: "Source sync succeeded",
      source_sync_failed: "Source sync failed",
      source_sync_cancelled: "Source sync cancelled",
      source_pause_refresh: "Paused source refresh",
      source_resume_refresh: "Resumed source refresh",
      source_pause_distribution: "Paused source distribution",
      source_resume_distribution: "Resumed source distribution",
      source_quarantined: "Quarantined source",
      source_quarantine_released: "Released source quarantine",
      source_archive: "Archived source",
      source_restore: "Restored source",
      source_delete: "Deleted source",
      source_distribution_updated: "Distribution policy updated",
      source_distribution_indexed: "Source distribution index updated",
      source_distribution_merged: "Distribution budgets merged",
      source_refresh_failed: "Source refresh failed",
      source_import_settings_updated: "Updated source import settings",
      source_created: "Created source",
      source_updated: "Updated source",
      source_sharing_updated: "Updated source sharing and limits",
      source_nodes_replaced: "Replaced node list",
      group_created: "Created group",
      group_deleted: "Deleted group",
      group_updated: "Updated group",
      group_members_updated: "Updated group members",
      member_profile_updated: "Updated public profile",
      member_access_updated: "Managed member access",
      site_usage_updated: "Updated usage limits",
      site_updated: "Updated site",
      api_key_created: "Created API key",
      api_key_deleted: "Deleted API key",
      api_key_revoked: "Revoked API key",
      invitation_created: "Created invitation",
      invitation_revoked: "Revoked invitation",
      auth_owner_bound: "Bound owner",
      auth_password_changed: "Changed password",
      auth_github_bound: "Bound GitHub",
      instance_initialized: "Initialized site",
      local_test_member_seeded: "Created local test member",
    },
    title: "Circle",
    members: "Members",
    memberAdmin: "Member administration",
    admin: "Administration",
    account: "My account",
    keys: "API keys",
    groups: "Member groups",
    site: "Site settings",
    name: "Display name",
    status: "Status",
    actions: "Actions",
    edit: "Edit",
    active: "Active",
    suspended: "Suspended",
    pending_verification: "Pending binding",
    archived: "Archived",
    directoryHint:
      "View public names and roles. Email addresses, private settings and credentials are not shown here.",
    adminHint:
      "Manage member access and roles. Only owners can grant administrative roles.",
    editMember: "Manage {{name}}",
    memberChangeHint:
      "Suspension immediately revokes all sessions and API keys. Restored members must sign in and create new keys. The last active owner cannot be removed.",
    groupHint:
      "Groups organize recipients. Adding members will not grant existing sources automatically; contributors must approve them.",
    deleteGroup: "Delete group",
    deleteGroupHint:
      "This group cannot be restored after deletion. Members and sources are kept. Approvals for this group are removed; approvals through other groups remain valid. Downloaded configurations cannot be recalled.",
    groupWillDelete: "Deleted after confirmation",
    groupActions: "More actions for {{name}}",
    emptyGroupPage:
      "No groups remain on this page. Return to the first page to continue.",
    createGroup: "Create group",
    createGroupHint:
      "For example, family, colleagues or travel friends. Add members after creating the group.",
    groupName: "Group name",
    groupSize_one: "{{count}} active member",
    groupSize_other: "{{count}} active members",
    groupSize: "{{count}} active members",
    create: "Create",
    archive: "Archive",
    restore: "Restore",
    rename: "Save name",
    groupImpactCounts: "How members are counted",
    groupImpactCountsHint:
      "Counts cover active members in the group before or after this change, excluding the source owner. Retained access includes access through other shared groups. Explicit exclusions take priority.",
    groupTargetStatus: "After saving · {{status}}",
    groupImpactSources: "Related source effects",
    groupMoreImpact: "Load more sources",
    groupImpactTitle: "Confirm group change",
    groupImpactHint:
      "Preview current access changes. Downloaded configurations cannot be recalled; distribution also checks source state and capacity.",
    groupMemberChange: "Joining {{added}} · Leaving {{removed}}",
    groupAdded: "Joining",
    groupRemoved: "Leaving",
    groupVisibleImpact:
      "{{count}} related shares visible to you. Other sources you cannot see may also be affected.",
    groupVisibleImpact_one:
      "{{count}} related share visible to you. Other sources you cannot see may also be affected.",
    groupVisibleImpact_other:
      "{{count}} related shares visible to you. Other sources you cannot see may also be affected.",
    groupImpactUnavailable:
      "This key cannot read sources, so sharing effects are unavailable.",
    groupImpact_gained: "Access gained",
    groupImpact_lost: "Access lost",
    groupImpact_retained: "Access retained",
    groupImpactLoaded: "Showing {{count}} of {{total}} visible sources.",
    groupImpactLoaded_one: "Showing {{count}} of {{total}} visible source.",
    groupImpactLoaded_other: "Showing {{count}} of {{total}} visible sources.",
    groupRefreshImpact: "Refresh preview",
    groupConfirmChange: "Confirm save",
    saveGroup: "Save group",
    groupSelection: "Members · {{count}} selected",
    saveMembers: "Save members",
    saved: "Saved",
    empty: "No records yet",
    emptyGroups: "No groups yet.",
    emptyKeys: "No API keys yet.",
    firstPage: "First page",
    nextPage: "Next page",
    createKey: "Create key",
    keyHint:
      "Your key has your current account permissions. Give it to a trusted tool and choose an expiration.",
    keyVerify: "Verify with GitHub",
    keyVerifyHint: "Creating a key requires a sign-in within the last 10 minutes. Verify with GitHub, then review your saved name and expiry and confirm creation.",
    keyMismatch: "Use the GitHub account linked to this member.",
    keyVerifyFailed: "Verification was canceled or failed. Try again.",
    keyStorageFailed: "Enable tab storage to retain your form during verification.",
    keyCreateHint: "The key has your current account permissions, including modifying or deleting your resources.",
    keyNameExample: "e.g. My assistant",
    keyPermissionsChanged: "Configured",
    keyRetryHint: "Retry this form with the same details. If you closed it, check your key list before creating another.",
    keyCopyFailed: "Could not copy the key. Select the key above and copy it manually.",
    keyOnce:
      "Save the key now; the list never displays its secret. The same request can be retried for 24 hours while authorized, until expiry or revocation.",
    keyValue: "Key secret",
    copyKey: "Copy key",
    done: "Done",
    keyName: "Key name",
    permissions: "Extra permissions",
    allowCreate: "Allow new groups and add them to this key’s resource scope",
    emptySelection:
      "Personal scripts and basic subscription management are included. To edit your source settings or manage a server, select the relevant permissions and resources.",
    allowedGroups: "Allowed groups",
    allowedMembers: "Members this key may manage",
    validity: "Validity",
    days: "{{count}} days",
    days_one: "{{count}} day",
    keyStatus: "Status",
    keyLastCheck: "Last authenticated",
    keyExpiry: "Expires",
    keyAction: "Action",
    keyExpired: "Expired",
    keyActive: "Active",
    deleteKey: "Delete",
    keyConfirm: "{{action}} key “{{name}}”?",
    keyExpires: "Expires {{date}}",
    revoke: "Revoke",
    revoked: "Revoked",
    allowedSubscriptions: "Subscriptions for the advanced actions above",
    allowSubscriptionCreate: "Allow cloning selected subscriptions",
    subscriptionKeyHint:
      "To clone a subscription, also select its input sources and grant read access to them.",
    scope: {
      "recipes:read": "Read selected recipe code and versions",
      "recipes:write": "Upload recipe versions (does not execute)",
      "dns:read": "Read selected DNS connections",
      "dns:write": "Manage selected DNS connections",
      "machines:read": "Read selected servers",
      "machines:write": "Create servers and rename",
      "machines:enroll": "Manage pairing and credentials",
      "sources:read": "Read selected source history and node details, or use those sources for advanced processing",
      "sources:write": "Edit own selected sources",
      "sources:policy": "Manage own source IP budgets",
      "sharing:usage:read":
        "View recipients and distribution records for own sources",
      "subscriptions:read": "View history, generation records and extra links for selected subscriptions",
      "subscriptions:write": "Restore a version, regenerate output or apply custom processing",
      "subscriptions:links":
        "Manage extra links and preview full configurations",
      "sources:share": "Change own source sharing",
      "notices:read": "Read visible notices",
      "invitations:manage": "Manage invitations",
 "invitations:read": "Read own invitations",
 "invitations:write": "Create and revoke own invitations",
      "activity:read": "Read your activity",
      "profile:write": "Update your public profile",
      "members:read": "Read member information for group management",
      "groups:read": "Read selected groups",
      "groups:manage": "Manage selected groups",
      "members:manage": "Manage selected members",
      "site:manage": "Manage site name",
    },
  },
  common: {
    close: "Close",
    help: "Help for {{label}}",
    tagline: "A shared space for friends",
    language: "Language",
    loading: "Loading…",
    retry: "Check again",
    reload: "Reload",
    pageFailed: "Unable to load this page",
    pageFailedHint: "Check your connection and reload.",
    submit: "Save",
    working: "Working…",
    email: "Email",
    password: "Password",
    setupSecret: "Deployment setup secret",
    logout: "Sign out",
    copy: "Copy link",
    copied: "Copied",
    copyFailed: "Unable to copy. Select and copy the link manually.",
  },
  setup: {
    title: "Create your circle",
    intro:
      "Initialize each deployment once. Enter your site name and first owner’s details.",
    siteName: "Site name",
    ownerName: "Your display name",
    ownerEmail: "Owner email",
    ownerEmailHint: "For GitHub sign-in, use the account’s verified primary email. It is checked during initial owner binding.",
    secretHint:
      "The deployer provides this secret for setup and initial owner binding. It is not a login password.",
    submit: "Initialize site",
    busy: "Initializing…",
    waiting: "Waiting for the deployer",
    waitingHint: "Configure the setup secret before creating this circle.",
    unavailable: "Unable to connect to this instance",
  },
  activityView: {
    taskReference: "Event ID",
    targetHint:
      "Object names reflect resources you can currently read. Open a name to inspect its current details. Names and links are hidden after removal or access changes; the historical event remains.",
    unavailable: "Object removed or currently unavailable",
    targetKinds: {
      subscription_generation: "Subscription check",
      source: "Source",
      subscription: "Subscription",
      subscription_link: "Subscription link",
      machine: "Server",
      node: "Node",
      recipe: "Template or script",
      group: "Group",
      member: "Member",
      account: "Account settings",
      api_key: "API key",
      invitation: "Invitation",
      site: "Site settings",
    },
    destinations: {
      node: "View server nodes",
      group: "View group members",
      api_key: "View key list",
      invitation: "View invitation list",
    },
    description: "Review recorded actions and find changes by object and time.",
    object: "Object type",
    allObjects: "All objects",
    period: "Time range",
    allTime: "All time",
    days_one: "Last {{count}} day",
    days_other: "Last {{count}} days",
    custom: "Custom time range",
    clear: "Clear filters",
    result: "About recorded results",
    resultHint:
      "Recorded means an operation event was saved. Queued, succeeded, failed and cancelled describe the event itself. A saved record does not establish that a background task or node has applied the change.",
    range: "{{from}} to {{to}} (end excluded)",
    resource: "Object ID",
    removeObject: "Remove object filter",
    onlyObject: "Only this object",
    noMatches:
      "No matching records. Adjust the time range or clear the filters.",
    empty: "No activity yet. Recorded actions will appear here.",
    objects: {operation:"Operations",notice:"Announcement",
      source: "Sources",
      subscription: "Subscriptions",
      machine: "Servers",
      node: "Nodes",
      recipe: "Routing library",
      group: "Groups",
      member: "Member profiles",
      api_key: "API keys",
      invitation: "Invitations",
      auth: "Authentication",
      sessions: "Sign-in sessions",
      site: "Site",
      instance: "Instance",
      agent: "Agent",
    },
    results: {
      recorded: "Recorded",
      failed: "Failed",
      queued: "Queued",
      cancelled: "Cancelled",
      succeeded: "Succeeded",
    },
  },
  sessions: {
    signInAgain:
      "Sign in again to continue. Cancel this dialog, use Sign out on your account card, then sign in and return here to try again.",
    accountTitle: "Account settings",
    accountHint:
      "Manage your public profile, sign-in sessions and account security.",
    revoke: "Sign out other sessions",
    revokeTitle: "Sign out other sessions?",
    revokeHint:
      "Keep this session and sign out your other sessions. Other browsers will need to sign in again. API keys and subscription links remain valid. Sign in within the last 10 minutes to perform this action.",
    revoked: "Other sessions signed out: {{value}}.",
    title: "Sign-in sessions",
    hint: "These are valid sign-in sessions, not online devices or proxy connections. Only your own sessions are shown. Device names and IP locations are not collected.",
    refresh: "Refresh sessions",
    count: "{{total}} · {{others}}",
    current: "Current session",
    created: "Signed in",
    expires: "Expires",
    emptyPage:
      "No sessions on this page. Return to the first page to refresh the list.",
    total_one: "{{value}} valid session",
    total_other: "{{value}} valid sessions",
    others_one: "{{value}} other session",
    others_other: "{{value}} other sessions",
  },
  auth: {
    headline: "Share nodes with friends.",
    intro: "Bring your circle’s resources together and build a subscription that fits you.",
    or: "or use email", show: "Show password", hide: "Hide password",
    returnTitle: "Open your destination",
    returnHint: "You are signed in. We are checking access to your destination before continuing.",
    title: "Sign in to your circle",
    github: "Continue with GitHub",
    githubUnavailable: "GitHub login is not configured.",
    passwordLogin: "Sign in with email and password",
    noMethods: "No login method is available. Contact the deployer.",
    ownerTitle: "Bind the first owner",
    ownerHint:
      "Use the setup secret to bind the first owner. Your verified primary GitHub email must match the setup email. Password binding requires password login to be enabled.",
    ownerPassword: "Set owner password and sign in",
    ownerSecret: "Initial owner binding secret",
    loginHint:
      "New here? Open the invitation link from a friend to join.",
    invitationUnavailable:
      "GitHub sign-in is not available on this site, so new member invitations cannot be accepted yet. Contact the site administrator.",
    invitationPresent: "Invitation received. Continue with GitHub to join.",
    signedIn: "Hello, {{name}}",
    signedInHint:
      "Sources, circle access and personal subscriptions use real data. Template scripts and self-hosted node management are still in development.",
    role: "Role",
    owner: "Site owner",
    admin: "Administrator",
    member: "Member",
    method: "Login method",
    passwordMethod: "Email and password",
    githubMethod: "GitHub",
reauthenticateGithub: "Verify again with GitHub",
reauthenticateGithubHint: "Sensitive operations require a recent sign-in. Verify again to continue creating keys without signing out or revoking existing sessions.",
    expires: "Session expires {{date}}",
    emailUnverified:
      "This email is unverified. Password login does not verify email ownership.",
    passwordTitle: "Set or change password",
    newPassword: "New password",
    currentPassword: "Current password",
    passwordHint:
      "Use 12–128 characters. Password sessions require your current password. Changing it invalidates existing password sessions.",
    passwordSaved: "Password saved.",
    inviteTitle: "Invite a friend",
    inviteHint:
      "The site policy sets the lifetime; the exact expiry is shown after creation. Each link can be used once. Leave email blank to let the holder join.",
    inviteEmail: "Restrict to email (optional)",
    createInvite: "Create invitation",
    inviteExpires: "Invitation expires {{date}}",
  },
  errors: {
    subscription_link_reset_required: "This subscription link was revoked. Reset the link to get a new address.",
 agent_capacity_exceeded:"Agent pairing capacity is full. Check the deployment budget.",
    probe_not_configured: "The operator has not configured connection checks.",
    probe_protocol_unsupported: "This protocol does not yet support a temporary probe identity.",
    operation_cancelled:"This sync was cancelled by an administrator.",
    script_execution_failed:"The script failed. Ask its owner to review and test it again.",
    node_dns_pending:
      "This node has an unfinished DNS operation. Cancel an unsubmitted operation or reconcile a submitted result before archiving.",
    dns_retention_confirmation_required:
      "I understand that archiving does not delete DNS records",
    invalid_avatar:
      "Choose a valid PNG, JPEG or WebP under 5 MB and 16 megapixels. Try a smaller image if processing fails.",
    source_sharing_changed:
      "Source, audience or IP policy changed. Review the latest settings and preview again.",
    invalid_recipe_parameters:
      "Parameters do not match the selected version. Check required fields, types and allowed values.",
    invalid_recipe_template:
      "Template rules or node references are invalid. Check the supported template format.",
    recipe_script_failed:
      "The script could not produce a valid result. Check its code, node references and execution budget.",
    usage_content_limit: "The site content storage budget is exhausted. Ask an administrator to adjust it or remove unused historical content.",
    usage_resource_limit: "Your resource limit has been reached. Delete unused resources or ask an administrator to adjust it. Archiving or pausing does not release capacity.",
    database_write_budget_exceeded: "The panel’s write budget protection blocked this request. Check the budget pools in administration and actual usage in Cloudflare.",
    database_budget_unavailable: "Database write protection is temporarily unavailable. Try again later.",
    database_configuration_invalid: "Database deployment settings are invalid or the selected backend is not implemented. Contact the deployer.",
    usage_budget_exceeded: "The site’s daily usage budget is exhausted. Ask an administrator to adjust it, or wait until the next UTC day.",
    script_busy: "The script runner is busy. Please retry shortly.",
    recipe_execution_unavailable: "Script execution is not available yet.",
    traffic_range_too_large:
      "Too many samples in this range. Choose a shorter time range.",
    subscription_required_source:
      "A required source is unavailable or its IP budget is full. Check the source or wait for capacity.",
    subscription_inputs_unavailable:
      "A selected source or node is unavailable. Choose again.",
    subscription_empty:
      "There are no usable nodes to generate a configuration.",
    mihomo_h2_vless_unavailable: "Mihomo cannot use VLESS over HTTP/2 with UDP or multiplexing. Use sing-box with TLS, or select another transport. No nodes were silently removed.",
    surge_unsupported_settings: "Surge requires two consecutive listener ports and cannot use the silent or error log levels. Check your template settings.",
    surge_unsupported_transport: "One or more nodes use transport options that Surge cannot express.",
    surge_unsupported_cipher: "One or more nodes use a cipher that Surge does not support.",
    sing_box_unsupported_geoip: "sing-box cannot use GEOIP rules. Use default routing or replace GEOIP with domains or CIDR ranges in the template.",
    sing_box_unsupported_transport: "One or more nodes use transport options that sing-box cannot express.",
    sing_box_unsupported_encryption: "One or more nodes use VLESS encryption that sing-box does not support.",
    owner_route_constraints_too_large: "Routing restrictions exceed the configuration limit. Reduce the selected lines and try again.",
    subscription_render_failed:
      "The selected nodes cannot produce a valid configuration. Check the sources.",
    source_url_blocked:
      "Use public HTTPS subscription URLs. Private targets are blocked.",
    source_fetch_failed: "Unable to fetch the subscription. Try again later.",
    source_fetch_timeout: "The subscription request timed out.",
    source_http_error: "The upstream rejected the request or is unavailable.",
    source_upstream_auth_error: "The upstream denied access. Check the subscription URL, credentials and request headers.",
    source_upstream_rate_limited: "The upstream is rate-limiting requests. Try again later.",
    source_redirect_limit: "Invalid or excessive upstream redirects.",
    source_response_too_large: "The subscription exceeds the size limit.",
    source_invalid_content:
      "Could not recognize the subscription. Check the format and make sure the content is complete.",
    source_unsupported_node:
      "Unsupported protocol, cipher or transport parameters. Nothing was imported.",
    source_quarantined: "This source is quarantined by an administrator. Refresh and distribution cannot be resumed yet.",
    source_governance_review_required: "Resume refreshing and complete a new sync before confirming distribution.",
    source_fetch_busy: "The fetcher is busy. Try again later.",
    source_sync_failed: "The sync did not finish. Retry from the saved source.",
    source_sync_interrupted:
      "The sync was interrupted repeatedly. Please retry.",
    source_managed_lifecycle:
      "Manage this generated source through its server nodes.",
    source_impact_changed:
      "Source references changed. Review the impact again before confirming.",
    source_state_changed:
      "The source state changed. Read it again before continuing.",
    source_format_mismatch:
      "The upstream content does not match the specified input format. Check import settings.",
    source_import_settings_changed:
      "Import settings changed and the old sync was cancelled. Review the new settings before refreshing.",
    source_headers_invalid:
      "Headers are not allowed or invalid. Check names, lengths and characters.",
    source_headers_origin_changed:
      "The new URL uses another upstream origin. Explicitly clear or re-enter headers before retrying. The saved URL and nodes are retained.",
    source_refresh_paused: "Resume refresh before requesting upstream nodes.",
    source_paste_too_large: "The config exceeds 4 MiB or has too many entries. Shorten the rules list and try again.",
    source_import_too_large: "Parsed nodes and source details exceed 128 KiB. Split the nodes across multiple sources.",
    source_parser_unavailable: "Could not load the local parser. Check your connection and try again.",
    source_node_limit: "Import up to 100 nodes per source. Split larger lists across multiple sources.",
    source_kind_mismatch: "This operation does not apply to this source type.",
    duplicate_node: "A source cannot contain duplicate connections.",
    encryption_not_configured:
      "Ask the deployer to configure the data encryption key.",
    encrypted_data_unavailable:
      "The encrypted result is unavailable. Check deployment keys.",
    idempotency_conflict:
      "The same request key cannot be used with different content.",
    idempotency_expired:
      "The retry receipt expired. Check the resource list first.",
    idempotency_unavailable:
      "The original result was revoked, used or expired.",
    revision_conflict:
      "Unable to save this version. Check the latest data and permissions before retrying.",
    revision_required: "The current revision is required. Refresh and retry.",
    not_found: "The record is missing or unavailable.",
    invitation_creation_failed:
      "The invitation was not created. Sign in again and retry.",
    generic: "The action could not be completed. Please try again.",
    network_error: "Unable to connect. Check your network and try again.",
    invalid_response:
      "The instance returned incomplete data. Check the service version.",
    invalid_input: "Please check the fields you entered.",
    upstream_unavailable:
      "The upstream service is unavailable. Please try again later.",
    database_feature_unavailable: "This operation is not implemented for the selected database backend. Contact the deployer.",
    database_operation_failed: "The database operation did not complete. Keep the original request identifier when retrying.",
    database_connection_failed: "The database is temporarily unavailable. Try again later.",
    database_transaction_retry: "The transaction encountered a concurrency conflict. Retry with the original request identifier.",
    database_transition_conflict: "The resource state changed. Read it again.",
    storage_unavailable:
      "Storage is not ready. Ask the deployer to check bindings and migrations.",
    setup_disabled: "The setup secret is not configured.",
    authentication_required: "Sign in, or check the setup credential.",
    idempotency_key_required:
      "The request is missing a valid idempotency key. Reopen the page.",
    instance_already_initialized:
      "This instance is already initialized. Refresh the page.",
    request_too_large: "The request is too large.",
    origin_not_allowed: "Send this request from the current instance.",
    auth_config_invalid:
      "The login configuration is invalid. Contact the deployer.",
    auth_config_stale:
      "The login configuration version is out of date. Contact the deployer.",
    rate_limited: "Too many attempts. Please try again later.",
    login_method_disabled: "This login method is disabled.",
    github_not_configured: "GitHub login is not configured.",
    invalid_credentials: "The email or password is incorrect.",
    owner_already_bound:
      "Check the setup email, or sign in to the existing account.",
    reauthentication_required:
      "Sign in again before this credential operation.",
    forbidden: "You do not have permission for this action.",
    invalid_invitation_link:
      "This invitation link is malformed. Ask the inviter for the complete link.",
    invitation_required: "You need an invitation to join for the first time.",
    identity_binding_failed:
      "Unable to bind this identity. Check the invitation or existing account.",
    verified_email_required: "Verify your primary email on GitHub first.",
    github_login_failed: "GitHub login was not completed. Please try again.",
    oauth_invalid: "Login expired or did not match this browser. Try again.",
  },
};
