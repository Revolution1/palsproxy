declare global {
  interface Window {
    workspaceStart?: {
      bootstrap?: Promise<Response | null>;
      detail?: { path: string; response: Promise<Response | null> };
    };
  }
}

export function initialBootstrap() {
  const pending = window.workspaceStart?.bootstrap;
  if (window.workspaceStart) delete window.workspaceStart.bootstrap;
  return pending;
}

export function initialDetail(actor: string, path: string) {
  const pending = window.workspaceStart?.detail;
  if (!pending || pending.path !== path) return;
  if (location.hash.slice(1).split("?")[0] !== path) {
    delete window.workspaceStart;
    return;
  }
  delete window.workspaceStart?.detail;
  return pending.response.then((response) =>
    response?.headers.get("X-Workspace-Actor") === actor ? response : null,
  );
}
