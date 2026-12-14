import {
  LayoutDashboard, Users, Anchor, FileText, Receipt, Package, Wrench, Calendar, UserCog, BarChart3,
  FolderOpen, ShieldCheck, Clock, ListOrdered, CheckSquare, MapPin, DollarSign, Database,
} from "lucide-react";
import type { Role } from "@shared/const";

/** Every page in the office sidebar. `module` ties a page to an area in
 * Administration → Access, so a technician an admin has granted that area to
 * also gets the page. */
export const NAV_ITEMS: { href: string; label: string; icon: any; roles: Role[]; group: string; hidden?: boolean; module?: string }[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, roles: ["admin", "management", "office_staff"], group: "Overview" },

  { href: "/contacts", label: "Contacts", icon: Users, roles: ["admin", "management", "office_staff"], module: "customers", group: "Sales" },
  // Not shown in the sidebar (folded into Contacts above), but customer
  // detail pages (/customers/:id) still need a permission rule to match
  // against, or they'd fall through to "unrestricted" for every role.
  { href: "/customers", label: "Customers", icon: Users, roles: ["admin", "management", "office_staff"], module: "customers", group: "Sales", hidden: true },
  { href: "/vessels", label: "Vessels", icon: Anchor, roles: ["admin", "management", "office_staff"], module: "vessels", group: "Sales" },
  { href: "/quotes", label: "Quotes", icon: FileText, roles: ["admin", "management", "office_staff"], module: "quotes", group: "Sales" },
  { href: "/invoices", label: "Invoices", icon: Receipt, roles: ["admin", "management", "office_staff"], module: "invoices", group: "Sales" },

  { href: "/jobs", label: "Jobs", icon: Wrench, roles: ["admin", "management", "office_staff"], module: "jobs", group: "Operations" },
  { href: "/calendar", label: "Calendar", icon: Calendar, roles: ["admin", "management", "office_staff", "technician"], group: "Operations" },
  { href: "/timeline", label: "Timeline", icon: ListOrdered, roles: ["admin", "management", "office_staff"], module: "reports", group: "Operations" },
  { href: "/task-centre", label: "Task Centre", icon: CheckSquare, roles: ["admin", "management", "office_staff"], module: "tasks", group: "Operations" },
  { href: "/job-map", label: "Job Map", icon: MapPin, roles: ["admin", "management", "office_staff"], module: "jobs", group: "Operations" },

  { href: "/inventory", label: "Inventory", icon: Package, roles: ["admin", "management", "office_staff"], module: "inventory", group: "Resources" },
  { href: "/materials", label: "Materials", icon: Package, roles: ["technician"], group: "Resources" },
  { href: "/time-tracking", label: "Time Tracking", icon: Clock, roles: ["admin", "management", "office_staff", "technician"], group: "Resources" },
  { href: "/costs", label: "Costs", icon: DollarSign, roles: ["admin", "management", "office_staff"], module: "costs", group: "Resources" },

  { href: "/analytics", label: "Analytics", icon: BarChart3, roles: ["admin", "management"], module: "reports", group: "Insights" },
  { href: "/reports", label: "Reports", icon: FileText, roles: ["admin", "management", "office_staff"], module: "reports", group: "Insights" },

  { href: "/employees", label: "Employees", icon: UserCog, roles: ["admin", "management"], module: "employees", group: "Admin" },
  { href: "/documents", label: "Documents", icon: FolderOpen, roles: ["admin", "management", "office_staff"], module: "documents", group: "Admin" },
  { href: "/data-import", label: "Data Import", icon: Database, roles: ["admin", "management", "office_staff"], group: "Admin" },
  { href: "/administration", label: "Administration", icon: ShieldCheck, roles: ["admin"], group: "Admin" },
];

