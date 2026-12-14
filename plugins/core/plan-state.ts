/**
 * The update_plan state shape, shared by the plan plugin and the phone relay (brook 11-10: "todo we also use
 * update_plan, that's simpler way to understand"). Old `todo` results migrate on read.
 */
type Status = "pending" | "in_progress" | "completed";
/** One step. `after` holds 1-based step numbers that must finish first. */
export interface Step { step: string; status: Status; after?: number[]; job?: string }
export interface PlanDetails { plan: Step[]; explanation?: string }

const MARK: Record<Status, string> = { completed: "[✓]", in_progress: "[→]", pending: "[ ]" };
const unmet = (s: Step, plan: Step[]) => s.status === "completed" ? [] : (s.after ?? []).filter(n => plan[n - 1]?.status !== "completed");

/** "[✓] step", "[→] step", "[ ] step (after 2)": unfinished prerequisites inline; none means it can start now. */
export const formatPlan = (plan: Step[]): string => plan.map(s => {
  const u = unmet(s, plan);
  return `${MARK[s.status]} ${s.step}${s.job ? ` (waits on job ${s.job})` : ""}${u.length ? ` (after ${u.join(", ")})` : ""}`;
}).join("\n");

/** The same plan in the screen-part shape the Mac widget and phone bar read. */
export const planItems = (plan: Step[]) => plan.map((s, i) => ({
  id: String(i + 1), text: s.step,
  status: s.status === "completed" ? "done" as const : s.status === "in_progress" ? "active" as const : "pending" as const,
  ...(s.after?.length ? { dependsOn: s.after.map(String) } : {}),
}));

/** Old `todo` items ({ id, text, status: pending|active|done, dependsOn: ids, parentId, agent }) as plan steps. */
const migrateTodoItems = (items: any[]): Step[] => {
  const index = new Map(items.map((item, i) => [String(item?.id), i + 1]));
  return items.map(item => {
    const after = (Array.isArray(item?.dependsOn) ? item.dependsOn : []).map((id: unknown) => index.get(String(id))).filter((n: unknown): n is number => typeof n === "number");
    return {
      step: String(item?.text ?? ""),
      status: item?.status === "done" ? "completed" : item?.status === "active" ? "in_progress" : "pending",
      ...(after.length ? { after } : {}),
      ...(item?.job ? { job: String(item.job) } : {}),
    };
  });
};

/** The plan stored in a tool result: update_plan details, or an old todo snapshot migrated on read. */
export const planFromResult = (toolName: string, details: any): Step[] | undefined => {
  if (toolName === "update_plan" && Array.isArray(details?.plan)) return details.plan;
  if (toolName === "todo" && Array.isArray(details?.plan)) return details.plan;
  if (toolName === "todo" && Array.isArray(details?.items)) return migrateTodoItems(details.items);
  return undefined;
};

