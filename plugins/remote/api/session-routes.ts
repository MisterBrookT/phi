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

type RouteSpec = readonly ["GET" | "POST" | "OPTIONS", string];
function routeMatcher<K extends string>(routes: Record<K, RouteSpec>, prefix: string) {
  const matchers = Object.fromEntries(Object.entries<RouteSpec>(routes).map(([key, [method, path]]) => [key, {
    method, pattern: new RegExp(`^${prefix}${path.replace(/:hash/g, "([a-f0-9]{64})").replace(/:(?:id|item)/g, "([^/]+)")}$`),
  }])) as Record<K, { method: string; pattern: RegExp }>;
  return (key: K, method: string | undefined, path: string) => {
    const spec = matchers[key];
    return method === spec.method ? spec.pattern.exec(path) : null;
  };
}
export const matchSessionRoute = routeMatcher(sessionRoutes, base);

export const sessionRouteScript = `const sessionRoutes=${JSON.stringify(sessionRoutes)};
function routePath(routes,key,parts){let i=0;return routes[key][1].replace(/:[a-z]+/g,()=>encodeURIComponent(parts[i++]));}
function sessionPath(key,...parts){return ${JSON.stringify(base)}+routePath(sessionRoutes,key,parts);}
function callRoute(spec,path,query,options){return api(path+query,{...options,method:spec[0]});}
function sessionApi(key,parts=[],query='',options={}){return callRoute(sessionRoutes[key],sessionPath(key,...parts),query,options);}`;

export const pageRoutes = {
  getEvents: ["GET", "/api/events"],
  getExtras: ["GET", "/api/extras"],
  getTheme: ["GET", "/api/theme"],
  getPush: ["GET", "/api/push"],
  getPing: ["GET", "/api/ping"],
  getFolders: ["GET", "/api/folders"],
  getPast: ["GET", "/api/past"],
  getClipboard: ["GET", "/api/clipboard"],
  getLinks: ["GET", "/api/links"],
  getMemory: ["GET", "/api/memory"],
  getMemoryFile: ["GET", "/api/memory/file"],
  getWebMap: ["GET", "/api/web-map"],
  getTransports: ["GET", "/api/transports"],
  getPingConfig: ["GET", "/api/ping/config"],
  getFrameCheck: ["GET", "/api/frame-check"],
  getWebOpen: ["GET", "/api/web-open"],
  getPreview: ["GET", "/api/preview"],
  getGroups: ["GET", "/api/groups"],
  getInspector: ["GET", "/api/inspector"],
  getModelRoles: ["GET", "/api/model-roles"],
  getModelRolesRun: ["GET", "/api/model-roles/run/:item"],
  getModelRolesId: ["GET", "/api/model-roles/:id"],
  getAccounts: ["GET", "/api/accounts"],
  getAccountsRun: ["GET", "/api/accounts/run/:item"],
  getHealthTab: ["GET", "/api/health-tab"],
  getHealth: ["GET", "/api/health"],
  getHealthRun: ["GET", "/api/health/run/:item"],
  getHealthView: ["GET", "/api/health/:id"],
  getHealthArg: ["GET", "/api/health/:id/:item"],
  getMac: ["GET", "/api/mac"],
  getOpenFilesId: ["GET", "/api/open/files/:id"],
  getOpenFolderItem: ["GET", "/api/open/folder/:item"],
  postPush: ["POST", "/api/push"],
  postTermUpload: ["POST", "/api/term/upload"],
  postLaunch: ["POST", "/api/launch"],
  postLearn: ["POST", "/api/learn"],
  postResume: ["POST", "/api/resume"],
  postTmux: ["POST", "/api/tmux"],
  postUsage: ["POST", "/api/usage"],
  postPingLog: ["POST", "/api/ping/log"],
  postPinProxy: ["POST", "/api/pin-proxy"],
  postGroupsParent: ["POST", "/api/groups/parent"],
  postGroupsSpace: ["POST", "/api/groups/space"],
  postInspector: ["POST", "/api/inspector"],
  postModelRolesId: ["POST", "/api/model-roles/:id"],
  postAccountsRemove: ["POST", "/api/accounts/remove"],
  postReveal: ["POST", "/api/reveal"],
  postMac: ["POST", "/api/mac"],
  postCode: ["POST", "/api/code"],
  postOpenText: ["POST", "/api/open/text"],
  optionsPing: ["OPTIONS", "/api/ping"],
} as const satisfies Record<string, RouteSpec>;
export const matchPageRoute = routeMatcher(pageRoutes, "");

export const pageRouteScript = `const pageRoutes=${JSON.stringify(pageRoutes)};
function pagePath(key,...parts){return routePath(pageRoutes,key,parts);}
function pageApi(key,parts=[],query='',options={}){return callRoute(pageRoutes[key],pagePath(key,...parts),query,options);}`;
