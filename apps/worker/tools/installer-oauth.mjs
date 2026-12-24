import * as oauth from "oauth4webapi";

const cloudflare = {
  issuer: "https://dash.cloudflare.com",
  authorization_endpoint: "https://dash.cloudflare.com/oauth2/auth",
  token_endpoint: "https://dash.cloudflare.com/oauth2/token",
  revocation_endpoint: "https://dash.cloudflare.com/oauth2/revoke",
};
const supabase = {
  issuer: "https://api.supabase.com",
  authorization_endpoint: "https://api.supabase.com/v1/oauth/authorize",
  token_endpoint: "https://api.supabase.com/v1/oauth/token",
};

export function providers(env, install) {
  // Supabase permissions belong to the registered application. Separate clients
  // keep an adoption read-only even when the same operator also sets up sites.
  const prefix = install ? "PP_SUPABASE_INSTALL_" : "PP_SUPABASE_ADOPT_";
  const id = env[prefix + "ID"],
    secret = env[prefix + "SECRET"];
  const scope = install ? env.PP_CF_WRITE_SCOPE : env.PP_CF_READ_SCOPE;
  if (
    !id ||
    !secret ||
    !env.PP_CF_CLIENT_ID ||
    !/^workers[\w-]*[.:](read|write)$/.test(scope ?? "") ||
    !scope.endsWith(install ? "write" : "read") ||
    env.PP_CF_WRITE_SCOPE === env.PP_CF_READ_SCOPE ||
    env.PP_SUPABASE_INSTALL_ID === env.PP_SUPABASE_ADOPT_ID
  )
    return;
  return {
    cloudflare: {
      server: cloudflare,
      client: { client_id: env.PP_CF_CLIENT_ID },
      scope,
    },
    supabase: {
      server: supabase,
      client: { client_id: id },
      secret,
      scope: install ? "projects:read database:write" : "projects:read",
    },
  };
}

export function createGrants(config, origin, request, now = Date.now) {
  const grants = new Map();
  let pending;
  const options = () => ({
    [oauth.customFetch]: request,
    signal: AbortSignal.timeout(15000),
  });
  const callback = (name) => origin + "/oauth/" + name;
  function get(name) {
    const data = grants.get(name);
    if (!data || data.expires <= now()) throw Error("Expired grant");
    return data.token;
  }
  async function revoke(name) {
    const { token } = grants.get(name);
    grants.delete(name);
    const { server, client, secret } = config[name];
    try {
      if (secret) {
        if (!token.refresh_token) return false;
        const response = await request(
          "https://api.supabase.com/v1/oauth/revoke",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...client,
              client_secret: secret,
              refresh_token: token.refresh_token,
            }),
          },
        );
        return response.ok;
      }
      const results = await Promise.allSettled(
        [token.refresh_token, token.access_token]
          .filter(Boolean)
          .map(async (value) => {
            const response = await oauth.revocationRequest(
              server,
              client,
              oauth.None(),
              value,
              options(),
            );
            await oauth.processRevocationResponse(response);
          }),
      );
      return results.every((result) => result.status === "fulfilled");
    } catch {
      return false;
    }
  }
  const matches = (url) =>
    !!pending &&
    url.origin + url.pathname === callback(pending.name) &&
    url.searchParams.get("state") === pending.state;
  return {
    matches,
    get,
    connected: () => [...grants.keys()],
    async start(name) {
      if (
        typeof name !== "string" ||
        !Object.hasOwn(config, name) ||
        grants.has(name)
      )
        throw Error();
      const { server, client, scope } = config[name];
      const verifier = oauth.generateRandomCodeVerifier(),
        state = oauth.generateRandomState();
      pending = { name, verifier, state, until: now() + 300000 };
      const url = new URL(server.authorization_endpoint);
      url.search = new URLSearchParams({
        ...client,
        response_type: "code",
        redirect_uri: callback(name),
        ...(name === "cloudflare" ? { scope } : {}),
        state,
        code_challenge_method: "S256",
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
      }).toString();
      return url.href;
    },
    async accept(url) {
      if (!matches(url) || pending.until <= now()) throw Error();
      const { name, state, verifier } = pending;
      pending = undefined;
      const { server, client, scope, secret } = config[name];
      const params = oauth.validateAuthResponse(server, client, url, state);
      const response = await oauth.authorizationCodeGrantRequest(
        server,
        client,
        secret ? oauth.ClientSecretBasic(secret) : oauth.None(),
        params,
        callback(name),
        verifier,
        options(),
      );
      const token = await oauth.processAuthorizationCodeResponse(
        server,
        client,
        response,
      );
      grants.set(name, { token, expires: 0 });
      if (
        !Number.isSafeInteger(token.expires_in) ||
        token.expires_in <= 0 ||
        token.scope?.split(" ").sort().join(" ") !==
          scope.split(" ").sort().join(" ") ||
        (secret &&
          (!token.refresh_token ||
            !Array.isArray(token.project_refs) ||
            token.project_refs.length !== 1 ||
            !/^[a-z0-9]{20}$/.test(token.project_refs[0])))
      )
        throw Error("Unexpected grant");
      grants.get(name).expires = now() + token.expires_in * 1000;
    },
    async clear() {
      pending = undefined;
      return (await Promise.all([...grants.keys()].map(revoke))).every(Boolean);
    },
  };
}
