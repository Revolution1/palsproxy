import * as oauth from "oauth4webapi";
import { z } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
const server = {
  issuer: "https://github.com/login/oauth",
  authorization_endpoint: "https://github.com/login/oauth/authorize",
  token_endpoint: "https://github.com/login/oauth/access_token",
};
export class GithubAdapter {
  id: string;
  secret: string;
  origin: string;
  fetcher: typeof fetch;
  constructor(
    id: string,
    secret: string,
    origin: string,
    fetcher: typeof fetch = fetch,
  ) {
    this.id = id;
    this.secret = secret;
    this.origin = origin;
    this.fetcher = (...args) => fetcher(...args);
  }
  callback() {
    return this.origin + "/api/v1/auth/github/callback";
  }
  async start() {
    const state = oauth.generateRandomState(),
      verifier = oauth.generateRandomCodeVerifier();
    const url = new URL(server.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: this.id,
      redirect_uri: this.callback(),
      response_type: "code",
      scope: "user:email",
      state,
      code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      allow_signup: "false",
    }).toString();
    return { state, verifier, url: url.href };
  }
  async identity(url: URL, state: string, verifier: string) {
    let stage = "authorization_response";
    let responseStatus: number | undefined;
    try {
      const client = { client_id: this.id };
      const params = oauth.validateAuthResponse(server, client, url, state);
      stage = "token_request";
      const response = await oauth.authorizationCodeGrantRequest(
        server,
        client,
        oauth.ClientSecretPost(this.secret),
        params,
        this.callback(),
        verifier,
        {
          [oauth.customFetch]: this.fetcher,
          signal: AbortSignal.timeout(10000),
        },
      );
      stage = "token_response";
      responseStatus = response.status;
      const result = await oauth.processAuthorizationCodeResponse(
        server,
        client,
        response,
      );
      stage = "identity_request";
      const request = async (path: string) => {
        const r = await this.fetcher("https://api.github.com" + path, {
          headers: {
            Authorization: "Bearer " + result.access_token,
            Accept: "application/vnd.github+json",
            "User-Agent": "PalsProxy",
          },
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) {
          responseStatus = r.status;
          throw new Error("provider response");
        }
        return r.json();
      };
      const [rawUser, rawEmails] = await Promise.all([
        request("/user"),
        request("/user/emails"),
      ]);
      stage = "identity_validation";
      const user = z
        .object({
          id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
          login: z.string().min(1).max(80),
        })
        .parse(rawUser);
      const emails = z
        .array(
          z.object({
            email: z.email().max(254),
            verified: z.boolean(),
            primary: z.boolean(),
          }),
        )
        .max(100)
        .parse(rawEmails);
      const email = emails
        .find((e) => e.primary && e.verified)
        ?.email.toLowerCase();
      if (!email)
        throw new AppError(
          "verified_email_required",
          403,
          "GitHub 需要已验证的主邮箱。",
        );
      // Access/refresh tokens are used for identity only and never persisted or returned.
      return { id: String(user.id), email, name: user.login };
    } catch (e) {
      if (e instanceof AppError) throw e;
      // Never log provider bodies, error messages/causes, URLs, codes or tokens.
      // oauth4webapi error constants and this fixed stage/status are sufficient
      // to diagnose runtime/provider failures without exposing credentials.
      const libraryCode =
        e instanceof oauth.OperationProcessingError &&
        typeof e.code === "string" &&
        [
          oauth.INVALID_RESPONSE,
          oauth.RESPONSE_IS_NOT_JSON,
          oauth.RESPONSE_IS_NOT_CONFORM,
          oauth.INVALID_REQUEST,
          oauth.UNSUPPORTED_OPERATION,
          oauth.AUTHORIZATION_RESPONSE_ERROR,
        ].includes(e.code)
          ? e.code
          : undefined;
      const providerErrors = [
        "incorrect_client_credentials",
        "redirect_uri_mismatch",
        "bad_verification_code",
        "unverified_user_email",
      ];
      // GitHub can return an OAuth error with HTTP 200. The standards parser
      // then reports a missing token and retains that JSON as its cause body.
      const providerError =
        e instanceof oauth.ResponseBodyError
          ? e.error
          : e instanceof oauth.OperationProcessingError
            ? (e.cause as { body?: { error?: unknown } } | undefined)?.body
                ?.error
            : undefined;
      console.warn(
        JSON.stringify({
          event: "github_identity_failed",
          stage,
          status: responseStatus,
          code: libraryCode,
          provider_error:
            typeof providerError === "string" &&
            providerErrors.includes(providerError)
              ? providerError
              : undefined,
        }),
      );
      throw new AppError(
        "github_login_failed",
        401,
        "GitHub 登录未完成，请重试。",
      );
    }
  }
}
