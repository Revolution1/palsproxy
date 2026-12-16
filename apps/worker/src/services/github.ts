import { GithubAdapter } from "../adapters/github.ts";
import { AuthService, nowSeconds } from "./auth.ts";
import { authorizeSetup, digest } from "./setup.ts";
import { AppError } from "./errors.ts";
export class GithubService {
  auth: AuthService;
  adapter: GithubAdapter;
  constructor(auth: AuthService, adapter: GithubAdapter) {
    this.auth = auth;
    this.adapter = adapter;
  }
  async start(
    input: {
      invitation?: string;
      setup_secret?: string;
      reauthenticate?: "api_key" | "account";
    },
    session?: string,
  ) {
    if (input.reauthenticate) {
      if (input.invitation || input.setup_secret)
        throw new AppError("invalid_input", 400, "重新验证时不能绑定账号。");
      await this.auth.requireSession(session);
    }
    this.auth.requireGithub();
    let ownerId: string | null = null;
    if (input.setup_secret) {
      await authorizeSetup(
        this.auth.env.SETUP_SECRET,
        "Bearer " + input.setup_secret,
      );
      const owner = await this.auth.repo.owner();
      if (!owner)
        throw new AppError(
          "owner_already_bound",
          409,
          "所有者已绑定，请登录。",
        );
      ownerId = owner.id;
    }
    const flow = await this.adapter.start();
    await this.auth.repo.putOAuth({
      state_hash: await digest(flow.state),
      // Bind the one-time transaction to its intent and original session.
      verifier_hash: await digest(
        input.reauthenticate
          ? flow.verifier + ":" + input.reauthenticate + ":" + session
          : flow.verifier,
      ),
      invitation_hash: input.invitation ? await digest(input.invitation) : null,
      bootstrap_member_id: ownerId,
      policy_epoch: this.auth.policy.github_epoch,
      expires_at: nowSeconds() + 600,
    });
    return flow;
  }
  async finish(
    url: URL,
    cookie: string | undefined,
    reauth?: { session?: string; intent: "account" | "api_key" },
    device?: string | null,
  ) {
    let stage = "flow_validation";
    try {
      this.auth.requireGithub();
      if (!cookie || cookie.length > 256)
        throw new AppError("oauth_invalid", 401, "登录已过期，请重试。");
      const [state, verifier, ...extra] = cookie.split(".");
      if (
        extra.length ||
        !state ||
        !verifier ||
        url.searchParams.get("state") !== state ||
        url.search.length > 2048
      )
        throw new AppError("oauth_invalid", 401, "登录已过期，请重试。");
      const transaction = await this.auth.repo.consumeOAuth(
        await digest(state),
        await digest(
          reauth
            ? verifier + ":" + reauth.intent + ":" + reauth.session
            : verifier,
        ),
        nowSeconds(),
      );
      if (
        !transaction ||
        transaction.policy_epoch !== this.auth.policy.github_epoch
      )
        throw new AppError("oauth_invalid", 401, "登录已过期，请重试。");
      stage = "provider_identity";
      const identity = await this.adapter.identity(url, state, verifier);
      if (reauth) {
        const current = await this.auth.requireSession(reauth.session);
        const linked = await this.auth.repo.githubMember(identity.id);
        if (linked?.id !== current.id)
          throw new AppError(
            "identity_binding_failed",
            403,
            "请使用当前账号绑定的 GitHub 身份。",
          );
        const replacement = await this.auth.issue(
          current.id,
          "github",
          0,
          device,
        );
        await this.auth.repo.revoke(
          await digest(reauth.session!),
          nowSeconds(),
        );
        return replacement;
      }
      stage = "member_binding";
      const id = await this.auth.repo.bindGithub(
        transaction,
        identity.id,
        identity.email,
        identity.name,
        nowSeconds(),
      );
      stage = "session_issue";
      return await this.auth.issue(id, "github", 0, device);
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: "github_flow_failed",
          stage,
          code: error instanceof AppError ? error.code : "internal_error",
          request_id: this.auth.repo.requestId,
        }),
      );
      throw error;
    }
  }
}
