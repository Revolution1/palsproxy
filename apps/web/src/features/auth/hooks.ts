import { useCircleCommand } from "../circle/hooks";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  authMethodsSchema,
  sessionResponseSchema,
  okSchema,
  authorizationSchema,
  invitationResponseSchema,
  passwordLoginSchema,
  bootstrapPasswordSchema,
  passwordSetSchema,
  githubStartSchema,
  invitationCreateSchema,
  type ResponseSchema,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
export function useAuthState(enabled: boolean) {
  const methods = useQuery({
    enabled,
    queryKey: ["auth", "methods"],
    refetchOnMount: false,
    queryFn: ({ signal }) =>
      api("/api/v1/auth/methods", authMethodsSchema, { signal }),
  });
  const session = useQuery({
    enabled,
    queryKey: ["auth", "session"],
    refetchOnMount: false,
    queryFn: ({ signal }) =>
      api("/api/v1/auth/session", sessionResponseSchema, { signal }),
    refetchInterval: 60000,
  });
  return { methods, session };
}
async function command<T>(
  path: string,
  schema: ResponseSchema<T>,
  input: unknown,
) {
  return api(path, schema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
function parse<T>(schema: ResponseSchema<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError("invalid_input", "Invalid input");
  return parsed.data;
}
export function usePasswordLogin(bootstrap: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) =>
      command(
        bootstrap
          ? "/api/v1/auth/password/bootstrap"
          : "/api/v1/auth/password/login",
        okSchema,
        parse(bootstrap ? bootstrapPasswordSchema : passwordLoginSchema, input),
      ),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["circle"] });
      return client.invalidateQueries({ queryKey: ["auth"] });
    },
  });
}
export function useGithubLogin() {
  return useMutation({
    mutationFn: async (input: unknown) => {
      const result = await command(
        "/api/v1/auth/github/start",
        authorizationSchema,
        parse(githubStartSchema, input),
      );
      const url = new URL(result.authorization_url);
      if (
        url.origin !== "https://github.com" ||
        url.pathname !== "/login/oauth/authorize"
      )
        throw new ApiError("invalid_response", "Unexpected provider");
      window.location.assign(url.href);
    },
  });
}
export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => command("/api/v1/auth/logout", okSchema, {}),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["circle"] });
      return client.invalidateQueries({ queryKey: ["auth"] });
    },
  });
}
export function usePasswordChange() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) =>
      command(
        "/api/v1/auth/password",
        okSchema,
        parse(passwordSetSchema, input),
      ),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["circle"] });
      return client.invalidateQueries({ queryKey: ["auth"] });
    },
  });
}
export function useCreateInvitation() {
  const command = useCircleCommand(invitationResponseSchema);
  return {
    ...command,
    mutate: (input: unknown, options?: Parameters<typeof command.mutate>[1]) =>
      command.mutate({ path: "/invitations", input }, options),
  };
}
