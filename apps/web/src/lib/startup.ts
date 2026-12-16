declare global {
  interface Window {
    workspaceStart?: {
      bootstrap?: Promise<Response | null>;
      detail?: {
        path: string;
        response?: Promise<Response | null>;
        related: Map<string, Promise<Response | null>>;
      };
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
  if (!pending) return;
  if (location.hash.slice(1).split("?")[0] !== pending.path) {
    delete window.workspaceStart;
    return;
  }
  const root = pending.path === path;
  const request = root ? pending.response : pending.related.get(path);
  if (!request) return;
  if (root) delete pending.response;
  else pending.related.delete(path);
  return request.then((response) => {
    if (response?.headers.get("X-Workspace-Actor") === actor) return response;
    if (root) pending.related.clear();
    return null;
  });
}
