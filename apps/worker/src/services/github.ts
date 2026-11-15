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
  async start(input: { invitation?: string; setup_secret?: string }) {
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
      verifier_hash: await digest(flow.verifier),
      invitation_hash: input.invitation ? await digest(input.invitation) : null,
      bootstrap_member_id: ownerId,
      policy_epoch: this.auth.policy.github_epoch,
      expires_at: nowSeconds() + 600,
    });
    return flow;
  }
  async finish(url: URL, cookie: string | undefined) {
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
        await digest(verifier),
        nowSeconds(),
      );
      if (
        !transaction ||
        transaction.policy_epoch !== this.auth.policy.github_epoch
      )
        throw new AppError("oauth_invalid", 401, "登录已过期，请重试。");
      stage = "provider_identity";
      const identity = await this.adapter.identity(url, state, verifier);
      stage = "member_binding";
      const id = await this.auth.repo.bindGithub(
        transaction,
        identity.id,
        identity.email,
        identity.name,
        nowSeconds(),
      );
      stage = "session_issue";
      return await this.auth.issue(id, "github", 0);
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
