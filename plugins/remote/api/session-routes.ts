// Shared by hub dispatch and the emitted browser scripts. Query strings stay with callers.
const base = "/api/sessions";
export const sessionRoutes = {
  list: ["GET", ""], read: ["GET", "/:id"], media: ["GET", "/:id/media/:hash"],
  files: ["GET", "/:id/files"], thumb: ["GET", "/:id/file/thumb"], preview: ["GET", "/:id/preview"],
  source: ["GET", "/:id/file/source"], helper: ["GET", "/:id/helper/:item"], job: ["GET", "/:id/job/:item"],
  create: ["POST", "/:id/file/create"], image: ["POST", "/:id/file/image"], upload: ["POST", "/:id/file/upload"],
  chunk: ["POST", "/:id/file/chunk"], save: ["POST", "/:id/file/save"],
  prompt: ["POST", "/:id/prompt"], abort: ["POST", "/:id/abort"], action: ["POST", "/:id/action"], command: ["POST", "/:id/command"],
} as const satisfies Record<string, readonly ["GET" | "POST", string]>;
export type SessionRoute = keyof typeof sessionRoutes;

const matchers = Object.fromEntries(Object.entries(sessionRoutes).map(([key, [method, path]]) => [key, {
  method, pattern: new RegExp(`^${base}${path.replace(/:hash/g, "([a-f0-9]{64})").replace(/:(?:id|item)/g, "([^/]+)")}$`),
}])) as Record<SessionRoute, { method: string; pattern: RegExp }>;

export function matchSessionRoute(key: SessionRoute, method: string | undefined, path: string) {
  const spec = matchers[key];
  return method === spec.method ? spec.pattern.exec(path) : null;
}

export const sessionRouteScript = `const sessionRoutes=${JSON.stringify(sessionRoutes)};
function sessionPath(key,...parts){let i=0;return ${JSON.stringify(base)}+sessionRoutes[key][1].replace(/:[a-z]+/g,()=>encodeURIComponent(parts[i++]));}
function sessionApi(key,parts=[],query='',options={}){return api(sessionPath(key,...parts)+query,{...options,method:sessionRoutes[key][0]});}`;
