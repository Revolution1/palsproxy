/** Read incoming links, then remove authentication fragments from browser history. */
export function readAuthFragment(hash: string) {
  const value = hash.replace(/^#/, "");
  const join = /^\/join(?:\?|$)/.test(value);
  const params = new URLSearchParams(
    join ? value.slice(value.indexOf("?") + 1) : value,
  );
  const invitations = params.getAll("invite");
  const invalid =
    (params.has("invite") || join) &&
    (invitations.length !== 1 || !/^[a-f0-9]{64}$/.test(invitations[0]));
  return {
    invitation:
      !invalid && invitations.length === 1 ? invitations[0] : undefined,
    error: invalid
      ? "invalid_invitation_link"
      : (params.get("login_error") ?? undefined),
    hasAuthFragment: join || params.has("invite") || params.has("login_error"),
  };
}
