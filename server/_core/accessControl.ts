import * as db from "../db";
import { captureSystemError } from "./monitoring";

// Admin-editable view/add/edit/delete switches per role and area of the app.
// These sit ON TOP of the built-in role rules: they can only take access away
// from a role, never grant something the built-in rules already refuse. With
// nothing saved, every role keeps exactly the access it always had.

export const ACCESS_ACTIONS = ["view", "add", "edit", "delete"] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

// Customers are deliberately not configurable: their access is governed by the
// built-in ownership checks on the customer portal, and these staff-area
// switches could only break the portal.
export const CONFIGURABLE_ROLES = ["management", "office_staff", "technician"] as const;

export const ACCESS_MODULES: Array<{ key: string; label: string; routers: string[] }> = [
  { key: "customers", label: "Customers", routers: ["customers", "customerMessages"] },
  { key: "vessels", label: "Vessels", routers: ["vessels"] },
  { key: "quotes", label: "Quotes", routers: ["quotes"] },
  { key: "jobs", label: "Jobs", routers: ["jobs", "jobPlan", "jobMap", "jobSignatures", "antifouling"] },
  { key: "tasks", label: "Job tasks & Task Centre", routers: ["tasks", "staffTasks"] },
  { key: "invoices", label: "Invoices", routers: ["invoices"] },
  { key: "costs", label: "Job costs, expenses & suppliers", routers: ["jobCosts", "businessExpenses", "suppliers"] },
  { key: "time", label: "Time tracking", routers: ["timeEntries"] },
  { key: "calendar", label: "Calendar", routers: ["schedules", "calendarNotes"] },
  { key: "documents", label: "Photos & documents", routers: ["documents"] },
  { key: "inventory", label: "Inventory & materials", routers: ["inventory", "materialRequests"] },
  { key: "employees", label: "Employees", routers: ["employees"] },
  { key: "reports", label: "Reports & analytics", routers: ["reports", "analytics", "timeline"] },
];

export type AccessRules = Record<string, Record<string, AccessAction[]>>;

// Extra access an admin GRANTS to technicians (Administration → Access →
// Technicians). Unlike the restriction rules above, a ticked box here gives a
// technician office-level access to that area for that kind of action, on top
// of the technician app they always have. Nothing ticked = unchanged.
// Stored separately (setting `technician_grants`) so it can't be confused with
// the take-away rules.
export type TechnicianGrants = Record<string, AccessAction[]>;

const routerToModule = new Map<string, string>();
for (const m of ACCESS_MODULES) for (const r of m.routers) routerToModule.set(r, m.key);

// `unreadable` means the saved rules exist but could not be read or parsed
// and no earlier good copy is in memory. Restrictions an admin set must never
// silently disappear, so configurable roles are then refused the configurable
// areas until an admin re-saves Administration → Access (admins are exempt).
let cache: { rules: AccessRules; grants: TechnicianGrants; loadedAt: number; unreadable: boolean } | null = null;
let lastGoodRules: AccessRules | null = null;
let lastGoodGrants: TechnicianGrants | null = null;

export function clearAccessRulesCache() {
  cache = null;
}

async function readAccessRules(): Promise<{ rules: AccessRules; grants: TechnicianGrants; unreadable: boolean }> {
  try {
    const settings = await db.getSettings();
    const row = settings.find((s) => s.key === "access_rules");
    const rules = row?.value ? sanitizeAccessRules(JSON.parse(row.value)) : {};
    lastGoodRules = rules;
    // Grants fail closed: if they can't be read, nobody gets extra access.
    let grants: TechnicianGrants = lastGoodGrants ?? {};
    try {
      const grantRow = settings.find((s) => s.key === "technician_grants");
      grants = grantRow?.value ? sanitizeTechnicianGrants(JSON.parse(grantRow.value)) : {};
      lastGoodGrants = grants;
    } catch (error) {
      console.error("Failed to read technician grants:", error);
    }
    return { rules, grants, unreadable: false };
  } catch (error) {
    console.error("Failed to read access rules:", error);
    captureSystemError(error, { source: "server", severity: "error", route: "accessControl.loadAccessRules" });
    if (lastGoodRules) return { rules: lastGoodRules, grants: lastGoodGrants ?? {}, unreadable: false };
    return { rules: {}, grants: {}, unreadable: true };
  }
}

async function loadAccessState() {
  if (cache && Date.now() - cache.loadedAt < 5000) return cache;
  cache = { ...(await readAccessRules()), loadedAt: Date.now() };
  return cache;
}

export async function loadAccessRules(): Promise<AccessRules> {
  return (await loadAccessState()).rules;
}

export async function loadTechnicianGrants(): Promise<TechnicianGrants> {
  return (await loadAccessState()).grants;
}

/** True when an admin has granted technicians this kind of access to the area
 * the procedure belongs to. Only ever true for technicians. */
export async function isGrantedToTechnician(role: string, path: string, type: "query" | "mutation" | "subscription"): Promise<boolean> {
  if (role !== "technician") return false;
  const [routerKey, ...rest] = path.split(".");
  const moduleKey = routerToModule.get(routerKey);
  if (!moduleKey) return false;
  const { grants } = await loadAccessState();
  return !!grants[moduleKey]?.includes(classifyAction(type, rest.join(".")));
}

export function classifyAction(type: "query" | "mutation" | "subscription", procedure: string): AccessAction {
  if (type === "query") return "view";
  if (/^(delete|remove|void|unassign|cancel)/i.test(procedure)) return "delete";
  if (/^(create|add|import|upload|submit|request|log|clockIn|switchJob|new|assign)/i.test(procedure)) return "add";
  return "edit";
}

export async function isAccessAllowed(role: string, path: string, type: "query" | "mutation" | "subscription"): Promise<boolean> {
  if (role === "admin" || role === "customer") return true;
  const [routerKey, ...rest] = path.split(".");
  const moduleKey = routerToModule.get(routerKey);
  if (!moduleKey) return true;
  const { rules, unreadable } = await loadAccessState();
  if (unreadable) return false;
  const allowedActions = rules[role]?.[moduleKey];
  if (!allowedActions) return true;
  return allowedActions.includes(classifyAction(type, rest.join(".")));
}

export function sanitizeAccessRules(input: unknown): AccessRules {
  const out: AccessRules = {};
  if (!input || typeof input !== "object") return out;
  const moduleKeys = new Set(ACCESS_MODULES.map((m) => m.key));
  for (const role of CONFIGURABLE_ROLES) {
    const perRole = (input as any)[role];
    if (!perRole || typeof perRole !== "object") continue;
    for (const moduleKey of Object.keys(perRole)) {
      if (!moduleKeys.has(moduleKey)) continue;
      const actions = Array.isArray(perRole[moduleKey]) ? perRole[moduleKey] : [];
      const clean = ACCESS_ACTIONS.filter((a) => actions.includes(a));
      // Only store rows that actually restrict something.
      if (clean.length < ACCESS_ACTIONS.length) {
        out[role] = out[role] || {};
        out[role][moduleKey] = clean;
      }
    }
  }
  return out;
}

export function sanitizeTechnicianGrants(input: unknown): TechnicianGrants {
  const out: TechnicianGrants = {};
  if (!input || typeof input !== "object") return out;
  const moduleKeys = new Set(ACCESS_MODULES.map((m) => m.key));
  for (const moduleKey of Object.keys(input as object)) {
    if (!moduleKeys.has(moduleKey)) continue;
    const actions = Array.isArray((input as any)[moduleKey]) ? (input as any)[moduleKey] : [];
    const clean = ACCESS_ACTIONS.filter((a) => actions.includes(a));
    if (clean.length > 0) out[moduleKey] = clean;
  }
  return out;
}
