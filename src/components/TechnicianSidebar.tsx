import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { NAV_ITEMS } from "@/lib/navItems";
import { Calendar as CalendarIcon, Clock, Package, Wrench } from "lucide-react";

/**
 * The technician's simplified desktop sidebar (Today / Calendar /
 * Timesheet / Materials) — shared between the Today dashboard and the Calendar page
 * so a technician never loses their nav just because a link took them to
 * a different route. Hidden on mobile; those pages keep their own bottom
 * nav.
 *
 * No Task Centre entry here on purpose — that's the office to-do pool.
 * Technicians only see tasks assigned to their own jobs, on the Today
 * page, not the shared office board.
 */
export function TechnicianSidebar({
  active,
  onMaterialsClick,
}: {
  active: "today" | "calendar" | "timesheet";
  onMaterialsClick?: () => void;
}) {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const grants = (user as any)?.grants as Record<string, string[]> | undefined;
  // Areas an admin has opened up to technicians (Administration → Access).
  const extraItems = NAV_ITEMS.filter((item) => !item.hidden && item.module && grants?.[item.module]?.includes("view"));

  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-56 flex-col bg-navy text-white md:flex">
      <div className="flex h-16 items-center gap-2 px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
          <Wrench className="h-4 w-4" />
        </div>
        <span className="text-sm font-semibold tracking-wide">Boatology</span>
      </div>

      <nav className="space-y-0.5 px-3 py-2">
        <button
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
            active === "today" ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
          }`}
          onClick={() => navigate("/technician-home")}
        >
          <Wrench className="h-4 w-4 shrink-0" />
          Today
        </button>
        <button
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
            active === "calendar" ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
          }`}
          onClick={() => navigate("/calendar")}
        >
          <CalendarIcon className="h-4 w-4 shrink-0" />
          Calendar
        </button>
        <button
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
            active === "timesheet" ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
          }`}
          onClick={() => navigate("/time-tracking")}
        >
          <Clock className="h-4 w-4 shrink-0" />
          Timesheet
        </button>
        <button
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/5 hover:text-white"
          onClick={() => (onMaterialsClick ? onMaterialsClick() : navigate("/materials"))}
        >
          <Package className="h-4 w-4 shrink-0" />
          Materials
        </button>
        {extraItems.length > 0 && <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-white/40">More access</p>}
        {extraItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.href}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/5 hover:text-white"
              onClick={() => navigate(item.href)}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
