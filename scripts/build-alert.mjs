// The existing health tick owns scheduling and delivery. Never block the Pi event loop on gh.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { kvGet, kvSet } from '../plugins/core/phidb.ts';
const exec = promisify(execFile), grace = 15 * 60_000;
const key = (repo, n) => `pr-owner:${repo.toLowerCase()}#${n}`;
export function recordOwner(url, session = process.env.PI_SESSION_ID) {
 const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(url);
 if (!match || !session) return;
 const id = key(match[1], match[2]);
 if (!kvGet(id)) kvSet(id,session);
}
async function github(args) {
 const {stdout} = await exec('gh',args,{timeout:30_000,maxBuffer:8<<20});
 return args[0] === 'run' ? stdout : JSON.parse(stdout);
}
export const failedChecks = pr => (pr.statusCheckRollup ?? []).filter(c => ['FAILURE','TIMED_OUT','CANCELLED','ERROR'].includes(c.conclusion ?? c.state));
function problem(pr) {
 if (pr.isDraft) return;
 if (pr.headRefName?.startsWith('nightly/base-') && (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY')) return {kind:'DIRTY'};
 const failed = failedChecks(pr);
 if (failed.length) return {kind:'red',check:failed.find(c=>c.detailsUrl && !/locked/.test(c.name)) ?? failed[0]};
 if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return {kind:'DIRTY'};
 if (pr.mergeStateStatus === 'BLOCKED') return {kind:'BLOCKED'};
}
async function detail(repo, check, gh) {
 const job = /\/job\/(\d+)/.exec(check.detailsUrl ?? '')?.[1];
 if (!job) return check.description || 'check failed';
 try {
  const log = await gh(['run','view','-R',repo,'--job',job,'--log-failed']);
  const line = log.split('\n').find(l=>/##\[error\]|\b(?:Error|FAIL|fatal):? |✖/.test(l));
  if (line) return line.replace(/^.*?\t.*?\t\S+\s+/, '').replace(/\x1b\[[0-9;]*m/g,'').slice(0,240);
 } catch (e) { console.warn(`build log ${job}: ${e.message.split('\n')[0]}`); }
 return `log unavailable: ${check.detailsUrl}`;
}
function conflict(pr, age) {
 if (!pr.headRefName?.startsWith('nightly/base-')) return 'merge conflict; rebase required';
 return `${pr.url} (${pr.headRefName}): merge conflict observed for ${Math.floor(age / 60_000)} min; later pins are waiting. Resolve against main, test and push without force.`;
}
async function scanPr(ctx,repo,pr) {
 const id = `${repo}#${pr.number}`, p = problem(pr);
 if (!p) return;
 const label = p.check?.name ?? p.check?.context ?? p.kind;
 const state = `${pr.headRefOid}:${p.kind}:${label}`, last = ctx.previous[id];
 const row = ctx.next[id] = last?.state === state ? {...last} : {state,since:ctx.now};
 if (row.sent || ctx.now-row.since < grace) return;
 const why = p.check ? await detail(repo,p.check,ctx.gh) : p.kind === 'DIRTY' ? conflict(pr, ctx.now - row.since) : 'merge blocked by branch rules';
 await ctx.notify({repo,number:pr.number,owner:ctx.owner(repo,pr.number),kind:p.kind,text:`${id} ${label}: ${why}`,run:`${state}:${row.since}`});
 row.sent = true;
}
async function scanRepo(ctx, repo) {
 const fields = 'number,url,headRefName,headRefOid,isDraft,mergeable,mergeStateStatus,statusCheckRollup';
 let prs;
 try { prs = await ctx.gh(['pr','list','-R',repo,'--state','open','--limit','100','--json',fields]); }
 catch (e) {
  console.warn(`build scan ${repo}: ${e.message.split('\n')[0]}`);
  for (const [id,row] of Object.entries(ctx.previous)) if (id.startsWith(`${repo}#`)) ctx.next[id]=row;
  return;
 }
 for (const pr of prs) await scanPr(ctx,repo,pr);
}
async function refused(ctx,refusal) {
 const {sha,why,at} = refusal;
 ctx.next.refused = sha;
 if (ctx.previous.refused === sha) return;
 const parts = sha.split('+');
 for (const repo of ctx.repos) {
  const part = repo.endsWith('-personal') ? parts.find(p=>p.startsWith('personal-'))?.slice(9) : parts[0];
  if (!part || !/^[a-f0-9]+$/.test(part)) continue;
  const [pr] = await ctx.gh(['api',`repos/${repo}/commits/${part}/pulls`]);
  const owner = pr && ctx.owner(repo,pr.number);
  if (owner) await ctx.notify({repo,owner,number:pr.number,kind:'refused',text:`${repo}#${pr.number} release ${sha} refused: ${why}`,run:String(at)});
  if (owner) ctx.next.reported = true;
 }
 if (!ctx.next.reported) await ctx.notify({repo:ctx.repos[0],kind:'refused',text:`release ${sha} refused: ${why}`,run:String(at)});
}
export async function scanBuilds({repos,previous,notify,now=Date.now(),refusal,gh=github,owner=(repo,n)=>kvGet(key(repo,n))}) {
 const ctx = {repos,previous:previous ?? {},next:{},notify,now,gh,owner};
 if (refusal && repos.length) await refused(ctx,refusal);
 for (const repo of repos) await scanRepo(ctx,repo);
 return ctx.next;
}
