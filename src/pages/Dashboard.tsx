import { useState, useMemo, useRef } from "react";
import { WorkingNowCard } from "@/components/WorkingNowCard";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { useJobDisplayName } from "@/lib/jobNaming";
import { CreateQuoteDialog } from "@/components/CreateQuoteDialog";
import { CreateCustomerDialog } from "@/components/CreateCustomerDialog";
import { toast } from "sonner";
import { showErrorToast } from "@/lib/errors";
import {
  Calendar,
  FileText,
  Users,
  Wrench,
  Receipt,
  DollarSign,
  CloudRain,
  Cloud,
  Sun,
  ArrowRight,
} from "lucide-react";

const PRIORITY_COLORS: Record<string, string> = {
  low: "bg-slate-100 text-slate-700",
  medium: "bg-blue-100 text-blue-700",
  high: "bg-orange-100 text-orange-700",
  urgent: "bg-red-100 text-red-700",
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export default function Dashboard() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const [customerDialogOpen, setCustomerDialogOpen] = useState(false);
  const todaySectionRef = useRef<HTMLDivElement>(null);

  const quoteStatsQuery = trpc.analytics.quoteStats.useQuery();
  const jobStatsQuery = trpc.analytics.jobStats.useQuery();
  const jobsQuery = trpc.jobs.list.useQuery();
  const invoicesQuery = trpc.invoices.listAll.useQuery();
  const customersQuery = trpc.customers.list.useQuery();
  const weatherQuery = trpc.analytics.weatherForecast.useQuery();
  const techJobCountsQuery = trpc.employees.listWithJobCounts.useQuery({ role: "technician" });
  const techPerformanceQuery = trpc.reports.technicianPerformance.useQuery();
  const staffTasksQuery = trpc.staffTasks.list.useQuery();
  const { getDisplayName } = useJobDisplayName();

  const stats = useMemo(() => {
    return {
      quotes: quoteStatsQuery.data || { total: 0, accepted: 0, acceptanceRate: 0 },
      jobs: jobStatsQuery.data || { total: 0, inProgress: 0, completed: 0 },
    };
  }, [quoteStatsQuery.data, jobStatsQuery.data]);

  const customersById = useMemo(
    () => new Map((customersQuery.data || []).map((c: any) => [c.id, c])),
    [customersQuery.data]
  );

  const jobWindow = useMemo(() => {
    const jobs = jobsQuery.data || [];
    const todayStr = todayISO();
    const weekEndStr = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);

    const upcoming = jobs
      .filter((j: any) => j.dueDate && j.dueDate >= todayStr && j.dueDate <= weekEndStr && j.status !== "cancelled")
      .sort((a: any, b: any) => (a.dueDate || "").localeCompare(b.dueDate || ""));

    const completedInWindow = upcoming.filter((j: any) => j.status === "closed").length;
    const inProgressInWindow = upcoming.filter((j: any) => j.status === "in_progress").length;
    const ringPercent = upcoming.length ? Math.round((completedInWindow / upcoming.length) * 100) : 0;

    const nextJob = jobs
      .filter((j: any) => j.dueDate && j.dueDate >= todayStr && j.status !== "closed" && j.status !== "cancelled")
      .sort((a: any, b: any) => (a.dueDate || "").localeCompare(b.dueDate || ""))[0];

    return {
      upcoming,
      ringPercent,
      completedInWindow,
      inProgressInWindow,
      scheduledInWindow: upcoming.length - completedInWindow - inProgressInWindow,
      nextJob,
      scheduledNow: jobs.filter((j: any) => j.status === "scheduled" || j.status === "created").length,
      inProgressNow: jobs.filter((j: any) => j.status === "in_progress").length,
      closedThisMonth: jobs.filter((j: any) => j.status === "closed" && j.updatedAt?.slice(0, 7) === monthPrefix).length,
    };
  }, [jobsQuery.data]);

  const invoiceStats = useMemo(() => {
    const invoices = invoicesQuery.data || [];
    const monthPrefix = todayISO().slice(0, 7);

    const open = invoices
      .filter((i: any) => i.status === "sent")
      .sort((a: any, b: any) => (a.sentAt || "").localeCompare(b.sentAt || ""));
    const openTotal = open.reduce((sum: number, i: any) => sum + (i.totalDue || 0), 0);

    const paidThisMonth = invoices.filter((i: any) => i.status === "paid" && i.paidAt?.slice(0, 7) === monthPrefix);
    const paidTotal = paidThisMonth.reduce((sum: number, i: any) => sum + (i.totalDue || 0), 0);

    return { open, openTotal, paidThisMonthCount: paidThisMonth.length, paidTotal };
  }, [invoicesQuery.data]);

  const todaysJobs = useMemo(() => {
    const today = todayISO();
    return (jobsQuery.data || []).filter((job: any) => job.dueDate === today);
  }, [jobsQuery.data]);

  const technicianProgress = useMemo(() => {
    const perfByName = new Map((techPerformanceQuery.data?.technicians || []).map((t: any) => [t.name, t]));
    return (techJobCountsQuery.data || []).map((emp: any) => {
      const perf = perfByName.get(emp.name);
      const completed = perf?.jobsCompleted || 0;
      const active = emp.activeJobCount || 0;
      return { id: emp.id, name: emp.name, active, completed, total: active + completed };
    });
  }, [techJobCountsQuery.data, techPerformanceQuery.data]);

  const taskCentreStats = useMemo(() => {
    const all = staffTasksQuery.data || [];
    const open = all.filter((t: any) => t.status !== "completed" && t.status !== "cancelled");
    const assigned = open.filter((t: any) => t.ownerId != null).length;
    const unassigned = open.filter((t: any) => t.ownerId == null).length;
    return { assigned, unassigned, total: open.length };
  }, [staffTasksQuery.data]);

  const boardQuery = trpc.analytics.dashboardBoard.useQuery();
  const summaryQuery = trpc.analytics.weeklyOperationsSummary.useQuery();
  const activeNowQuery = trpc.timeEntries.activeNow.useQuery(undefined, { refetchInterval: 30_000 });
  const auditQuery = trpc.administration.auditLog.useQuery(undefined, { enabled: user?.role === "admin" });

  const board = boardQuery.data;
  const summary = summaryQuery.data;
  const clockedIn = activeNowQuery.data || [];
  const clockedInIds = new Set(clockedIn.map((r: any) => r.employeeId));
  const today = todayISO();

  const jobCounts = useMemo(() => {
    const jobs = (jobsQuery.data || []) as any[];
    return {
      scheduled: jobs.filter((j) => j.status === "created" || j.status === "scheduled").length,
      inProgress: jobs.filter((j) => j.status === "in_progress").length,
      waiting: jobs.filter((j) => j.status === "waiting_customer" || j.status === "waiting_parts").length,
      completed: jobs.filter((j) => j.status === "completed").length,
    };
  }, [jobsQuery.data]);

  const overdueInvoices = useMemo(() => {
    const cutoff = Date.now() - 14 * 86400000;
    const list = (invoicesQuery.data || []).filter((i: any) => i.status === "sent" && i.sentAt && Date.parse(i.sentAt) < cutoff);
    return { count: list.length, total: list.reduce((sum: number, i: any) => sum + (i.totalDue || 0), 0) };
  }, [invoicesQuery.data]);

  const draftTotal = summary?.draftInvoicesAmount ?? 0;
  const owedTotal = (summary?.invoicesOutstandingAmount ?? 0) + (summary?.depositsOutstandingAmount ?? 0);
  const moneyTotal = draftTotal + owedTotal + invoiceStats.paidTotal;

  const scrollToToday = () => {
    todaySectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const forecast = weatherQuery.data;
  const weatherText = forecast && forecast[0]
    ? `${Math.round(forecast[0].tempMaxC)}°/${Math.round(forecast[0].tempMinC)}° today, ${forecast[0].rainChancePercent}% rain${forecast[1] ? ` · tomorrow ${Math.round(forecast[1].tempMaxC)}°/${Math.round(forecast[1].tempMinC)}°, ${forecast[1].rainChancePercent}%` : ""}`
    : "";

  const goJobsFiltered = () => navigate("/jobs");
  const stockAttention =
    (summary?.stockShortages ?? 0) + (board?.stockRequestCount ?? 0) + (board?.counts.unreadMessages ?? 0) + (board?.counts.extraWorkPending ?? 0);

  return (
    <div ref={todaySectionRef} className="min-h-[calc(100vh-4rem)] lg:flex lg:h-[calc(100vh-4rem)] lg:flex-col lg:overflow-hidden">
      <div className="border-b border-border bg-white lg:shrink-0">
        <div className="w-full px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-x-4">
              <h1 className="text-xl font-semibold tracking-tight text-navy">Dashboard</h1>
              {weatherText && (
                <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => navigate("/calendar")}>
                  {weatherText}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setQuoteDialogOpen(true)}>
                <FileText className="mr-1.5 h-4 w-4" />
                New Quote
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCustomerDialogOpen(true)}>
                <Users className="mr-1.5 h-4 w-4" />
                Add Customer
              </Button>
              <Button variant="outline" size="sm" onClick={scrollToToday}>
                <Calendar className="mr-1.5 h-4 w-4" />
                Today
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex w-full flex-col px-4 py-3 sm:px-6 lg:min-h-0 lg:flex-1">
        {/* Headline numbers */}
        <div className="grid grid-cols-2 gap-3 lg:shrink-0 lg:grid-cols-4">
          <KpiTile label="Working now" value={activeNowQuery.isLoading ? "—" : clockedIn.length} onClick={() => navigate("/time-tracking")} />
          <KpiTile label="Jobs this week" value={board ? board.counts.jobsThisWeek : "—"} onClick={() => navigate("/jobs")} />
          <KpiTile
            label="Paid this month"
            value={invoicesQuery.isLoading ? "—" : `$${invoiceStats.paidTotal.toFixed(0)}`}
            onClick={() => navigate("/invoices")}
            extra={board ? <PaidBars months={board.paidByMonth} /> : null}
          />
          <KpiTile
            label="Unassigned tasks"
            value={staffTasksQuery.isLoading ? "—" : taskCentreStats.unassigned}
            tone={taskCentreStats.unassigned > 0 ? "warn" : undefined}
            onClick={() => navigate("/task-centre")}
          />
        </div>

        <div className="mt-3 grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-4 lg:grid-rows-[minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1.1fr)]">
          {/* Today's agenda: biggest panel, two columns by two rows */}
          <div className="lg:col-span-2 lg:row-span-2 lg:min-h-0 [&>div]:h-full">
            <DailyAgendaPanel />
          </div>

          <Panel title="Job progress" badge={`${jobCounts.inProgress} active`} tone="info" onClick={() => navigate("/jobs")}>
            <CountRow dot="muted" label="Scheduled" value={jobCounts.scheduled} onClick={goJobsFiltered} />
            <CountRow dot="info" label="In progress" value={jobCounts.inProgress} onClick={goJobsFiltered} />
            <CountRow dot="warn" label="Waiting" value={jobCounts.waiting} onClick={goJobsFiltered} />
            <CountRow dot="bad" label="Confirm finished" value={board?.counts.awaitingConfirmation ?? "—"} tone={board && board.counts.awaitingConfirmation > 0 ? "warn" : undefined} onClick={goJobsFiltered} />
            <CountRow dot="good" label="Completed" value={jobCounts.completed} onClick={goJobsFiltered} />
          </Panel>

          <Panel title="Money" badge={`$${moneyTotal.toFixed(0)}`} tone="info" onClick={() => navigate("/invoices")}>
            <div className="mb-1.5 mt-0.5 flex h-1.5 overflow-hidden rounded-full bg-slate-100">
              {moneyTotal > 0 && (
                <>
                  <div style={{ width: `${(draftTotal / moneyTotal) * 100}%` }} className="bg-amber-400" />
                  <div style={{ width: `${(owedTotal / moneyTotal) * 100}%` }} className="bg-blue-400" />
                  <div style={{ width: `${(invoiceStats.paidTotal / moneyTotal) * 100}%` }} className="bg-emerald-500" />
                </>
              )}
            </div>
            <CountRow dot="warn" label="Draft, not sent" value={`$${draftTotal.toFixed(0)}`} onClick={() => navigate("/invoices")} />
            <CountRow dot="info" label="Owed to us" value={`$${owedTotal.toFixed(0)}`} onClick={() => navigate("/invoices")} />
            <CountRow dot="good" label="Paid this month" value={`$${invoiceStats.paidTotal.toFixed(0)}`} onClick={() => navigate("/invoices")} />
            <CountRow dot="bad" label="Overdue" value={`$${overdueInvoices.total.toFixed(0)}`} tone={overdueInvoices.count > 0 ? "bad" : undefined} onClick={() => navigate("/invoices")} />
          </Panel>

          <Panel title="Task centre" badge={`${taskCentreStats.total} open`} tone={taskCentreStats.unassigned > 0 ? "warn" : "good"} onClick={() => navigate("/task-centre")}>
            <CountRow dot="warn" label="Unassigned" value={staffTasksQuery.isLoading ? "—" : taskCentreStats.unassigned} tone={taskCentreStats.unassigned > 0 ? "warn" : undefined} onClick={() => navigate("/task-centre")} />
            <CountRow dot="good" label="Assigned" value={staffTasksQuery.isLoading ? "—" : taskCentreStats.assigned} onClick={() => navigate("/task-centre")} />
          </Panel>

          <Panel title="Team" badge={`${summary?.techniciansAvailable ?? "—"} free`} tone="good" onClick={() => navigate("/employees")}>
            {(techJobCountsQuery.data || []).length === 0 ? (
              <p className="text-xs text-slate-500">No technicians yet.</p>
            ) : (
              (techJobCountsQuery.data || []).slice(0, 5).map((emp: any) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); navigate("/employees"); }}
                  className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left text-xs hover:bg-slate-50 xl:py-1 xl:text-sm"
                >
                  <span className="truncate text-slate-600">{emp.name}</span>
                  <TeamStatus state={clockedInIds.has(emp.id) ? "working" : emp.activeJobCount > 0 ? "jobs" : "free"} />
                </button>
              ))
            )}
          </Panel>

          {/* Milestones: every open job, who, due date, status, progress */}
          <Panel className="lg:col-span-2" title="Milestones" badge="all jobs" tone="info" onClick={() => navigate("/jobs")}>
            {!board ? (
              <p className="text-xs text-slate-500">Loading…</p>
            ) : board.milestones.length === 0 ? (
              <p className="text-xs text-slate-500">No open jobs.</p>
            ) : (
              <div className="space-y-0.5">
                <div className="grid grid-cols-[1.4fr_1.5fr_0.9fr_1fr_28px] gap-2 border-b border-slate-100 px-1 pb-0.5 text-[10px] uppercase tracking-wide text-slate-400 xl:text-xs">
                  <span>Job</span>
                  <span>Technician</span>
                  <span>Due</span>
                  <span>Status</span>
                  <span className="text-right">Done</span>
                </div>
                {board.milestones.slice(0, 5).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); navigate(`/jobs/${m.id}`); }}
                    className="grid w-full grid-cols-[1.4fr_1.5fr_0.9fr_1fr_28px] items-center gap-2 rounded px-1 py-1 text-left text-xs hover:bg-slate-50 xl:text-sm"
                  >
                    <span className="truncate font-medium text-slate-900">{m.jobNumber}{m.boat ? ` · ${m.boat}` : ""}</span>
                    <span className={`truncate ${m.who.length ? "text-slate-700" : "text-amber-600"}`} title={m.who.join(", ")}>{m.who.length ? m.who.join(", ") : "Unassigned"}</span>
                    <span className={m.dueDate && m.dueDate < today ? "font-medium text-red-600" : m.dueDate === today ? "font-medium text-amber-600" : "text-slate-500"}>
                      {m.dueDate ? new Date(m.dueDate + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) : "No date"}
                    </span>
                    <span><StatusPill status={m.workFinished ? "confirm" : m.status} /></span>
                    <ProgressPie percent={m.progress} status={m.status} />
                  </button>
                ))}
                {board.milestones.length > 5 && (
                  <p className="px-1 pt-1 text-[11px] text-slate-400">+{board.milestones.length - 5} more on the Jobs page</p>
                )}
              </div>
            )}
          </Panel>

          {/* Timeline: next 7 days per technician */}
          <Panel className="lg:col-span-2" title="Timeline, next 7 days" badge={board ? `${board.timeline.entries.length} booked` : ""} tone="info" onClick={() => navigate("/calendar")}>
            {!board ? (
              <p className="text-xs text-slate-500">Loading…</p>
            ) : board.timeline.technicians.length === 0 ? (
              <p className="text-xs text-slate-500">No technicians yet.</p>
            ) : (
              <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] gap-0.5 text-[10px] xl:text-xs">
                <div />
                {board.timeline.days.map((d) => (
                  <div key={d} className={`text-center ${d === today ? "font-semibold text-blue-700" : "text-slate-500"}`}>
                    {new Date(d + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short" })}
                  </div>
                ))}
                {board.timeline.technicians.slice(0, 6).map((tech) => (
                  <TimelineRow key={tech.id} tech={tech} days={board.timeline.days} entries={board.timeline.entries.filter((e) => e.employeeId === tech.id)} navigate={navigate} />
                ))}
              </div>
            )}
          </Panel>

          {/* Technician job completion */}
          <Panel className="lg:col-span-2" title="Technician job completion" badge="last 30 days" tone="good" onClick={() => navigate("/employees")}>
            {techJobCountsQuery.isLoading ? (
              <p className="text-xs text-slate-500">Loading…</p>
            ) : technicianProgress.length === 0 ? (
              <p className="text-xs text-slate-500">No technicians yet.</p>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {technicianProgress.map((t) => (
                  <div key={t.id} className="flex items-center gap-2" title={`${t.completed} completed (30d) / ${t.active} active`}>
                    <TechPie active={t.active} completed={t.completed} />
                    <div>
                      <p className="max-w-[110px] truncate text-xs font-medium text-slate-900">{t.name}</p>
                      <p className="text-[11px] text-slate-500">{t.completed}/{t.total || 0} done</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Stock and customers"
            badge={stockAttention === 0 ? "ok" : `${stockAttention} to check`}
            tone={summary && summary.stockShortages > 0 ? "bad" : stockAttention > 0 ? "warn" : "good"}
            onClick={() => navigate("/materials")}
          >
            <CountRow dot="bad" label="Stock shortages" value={summary?.stockShortages ?? "—"} tone={summary && summary.stockShortages > 0 ? "bad" : undefined} onClick={() => navigate("/materials")} />
            <CountRow dot="warn" label="Stock requests" value={board?.stockRequestCount ?? "—"} tone={board && board.stockRequestCount > 0 ? "warn" : undefined} onClick={() => navigate("/materials")} />
            {(board?.stockRequests || []).slice(0, 3).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={(e) => { e.stopPropagation(); navigate(r.jobId ? `/jobs/${r.jobId}` : "/materials"); }}
                className="flex w-full items-center justify-between rounded py-0.5 pl-5 pr-1 text-left text-[11px] text-slate-500 hover:bg-slate-50 xl:text-xs"
              >
                <span className="truncate">{r.name} × {r.quantity}</span>
                <span className={`ml-2 shrink-0 ${r.urgency === "urgent" || r.urgency === "high" ? "text-red-600" : ""}`}>{r.jobNumber || ""}</span>
              </button>
            ))}
            <CountRow dot="info" label="Unread messages" value={board?.counts.unreadMessages ?? "—"} tone={board && board.counts.unreadMessages > 0 ? "warn" : undefined} onClick={() => navigate("/customers")} />
            <CountRow dot="warn" label="Extra work waiting" value={board?.counts.extraWorkPending ?? "—"} tone={board && board.counts.extraWorkPending > 0 ? "warn" : undefined} onClick={() => navigate("/jobs")} />
          </Panel>

          <Panel title="Recent activity" onClick={() => navigate("/administration")}>
            {user?.role !== "admin" ? (
              <p className="text-xs text-slate-500">Visible to administrators.</p>
            ) : auditQuery.isLoading ? (
              <p className="text-xs text-slate-500">Loading…</p>
            ) : (auditQuery.data || []).length === 0 ? (
              <p className="text-xs text-slate-500">Nothing yet.</p>
            ) : (
              (auditQuery.data as any[]).slice(0, 4).map((row) => (
                <CountRow
                  key={row.id}
                  label={`${String(row.action).replace(/_/g, " ")} ${row.entityType}`}
                  value={timeAgo(row.createdAt)}
                  onClick={() => navigate("/administration")}
                />
              ))
            )}
          </Panel>
        </div>
      </div>

      <CreateQuoteDialog open={quoteDialogOpen} onOpenChange={setQuoteDialogOpen} />
      <CreateCustomerDialog open={customerDialogOpen} onOpenChange={setCustomerDialogOpen} />
    </div>
  );
}

function TeamStatus({ state }: { state: "free" | "jobs" | "working" }) {
  const map = {
    free: { label: "Free", tone: "good" as Tone },
    jobs: { label: "Has jobs", tone: "warn" as Tone },
    working: { label: "Working", tone: "info" as Tone },
  }[state];
  return (
    <span className={`ml-2 inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium xl:text-xs ${TONE_BADGE[map.tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[map.tone]}`} />
      {map.label}
    </span>
  );
}

function timeAgo(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

type Tone = "good" | "warn" | "bad" | "info" | "muted";
const TONE_BADGE: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-700",
  warn: "bg-amber-100 text-amber-700",
  bad: "bg-red-100 text-red-700",
  info: "bg-blue-100 text-blue-700",
  muted: "bg-slate-100 text-slate-600",
};
const TONE_DOT: Record<Tone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  info: "bg-blue-500",
  muted: "bg-slate-400",
};

function Panel({ title, badge, tone = "muted", onClick, className = "", children }: { title: string; badge?: string; tone?: Tone; onClick?: () => void; className?: string; children: React.ReactNode }) {
  return (
    <Card className={`${onClick ? "cursor-pointer transition-shadow hover:shadow-cardHover" : ""} lg:flex lg:h-full lg:min-h-0 lg:flex-col ${className}`} onClick={onClick}>
      <div className="flex shrink-0 items-center justify-between px-3 pb-1 pt-2">
        <h2 className="text-xs font-semibold text-slate-700 xl:text-sm">{title}</h2>
        {badge ? (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 text-[11px] xl:text-xs ${TONE_BADGE[tone]}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />
            {badge}
          </span>
        ) : null}
      </div>
      <div className="px-3 pb-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{children}</div>
    </Card>
  );
}

function CountRow({ label, value, tone, dot, onClick }: { label: string; value: number | string; tone?: "warn" | "bad"; dot?: Tone; onClick?: () => void }) {
  const color = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "text-slate-900";
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left text-xs hover:bg-slate-50 xl:py-1 xl:text-sm"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
        {dot ? <span className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[dot]}`} /> : null}
        <span className="truncate">{label}</span>
      </span>
      <span className={`ml-2 shrink-0 font-semibold ${color}`}>{value}</span>
    </button>
  );
}

function KpiTile({ label, value, extra, tone, onClick }: { label: string; value: number | string; extra?: React.ReactNode; tone?: "warn"; onClick: () => void }) {
  return (
    <Card className="cursor-pointer transition-shadow hover:shadow-cardHover" onClick={onClick}>
      <div className="relative px-3 py-2">
        <p className="text-xs text-slate-500 xl:text-sm">{label}</p>
        <p className={`text-xl font-semibold xl:text-2xl ${tone === "warn" ? "text-amber-600" : "text-slate-900"}`}>{value}</p>
        {extra ? <div className="absolute bottom-2 right-3">{extra}</div> : null}
      </div>
    </Card>
  );
}

function PaidBars({ months }: { months: { month: string; total: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.total));
  return (
    <div className="flex h-5 items-end gap-0.5" aria-label="Paid per month, last 6 months">
      {months.map((m, i) => (
        <div
          key={m.month}
          title={`${m.month}: $${m.total.toFixed(0)}`}
          style={{ height: `${Math.max(12, (m.total / max) * 100)}%` }}
          className={`w-1.5 rounded-sm ${i === months.length - 1 ? "bg-emerald-500" : "bg-slate-300"}`}
        />
      ))}
    </div>
  );
}

const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  created: { label: "Created", cls: "bg-slate-100 text-slate-700" },
  scheduled: { label: "Scheduled", cls: "bg-slate-100 text-slate-700" },
  in_progress: { label: "In progress", cls: "bg-blue-100 text-blue-700" },
  waiting_customer: { label: "Waiting", cls: "bg-amber-100 text-amber-700" },
  waiting_parts: { label: "Parts", cls: "bg-amber-100 text-amber-700" },
  completed: { label: "Completed", cls: "bg-emerald-100 text-emerald-700" },
  confirm: { label: "Confirm", cls: "bg-red-100 text-red-700" },
};

function StatusPill({ status }: { status: string }) {
  const s = STATUS_PILL[status] || { label: status.replace(/_/g, " "), cls: "bg-slate-100 text-slate-700" };
  return <span className={`inline-block rounded px-1.5 text-[10px] ${s.cls}`}>{s.label}</span>;
}

function ProgressPie({ percent, status }: { percent: number; status: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  const stroke = status === "completed" ? "#10b981" : status === "in_progress" ? "#3b82f6" : status.startsWith("waiting") ? "#f59e0b" : "#94a3b8";
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" role="img" aria-label={`${percent}% done`}>
      <circle cx="14" cy="14" r={r} fill="none" stroke="#e2e8f0" strokeWidth="4" />
      <circle cx="14" cy="14" r={r} fill="none" stroke={stroke} strokeWidth="4" strokeDasharray={`${(percent / 100) * c} ${c}`} transform="rotate(-90 14 14)" />
      <text x="14" y="16.5" textAnchor="middle" fontSize="7" fill="#0f172a">{percent}%</text>
    </svg>
  );
}

function TimelineRow({ tech, days, entries, navigate }: { tech: { id: number; name: string }; days: string[]; entries: { date: string; jobId: number; jobNumber: string }[]; navigate: (to: string) => void }) {
  return (
    <>
      <div className="truncate pr-1 text-slate-600">{tech.name.split(" ")[0]}</div>
      {days.map((d) => {
        const hits = entries.filter((e) => e.date === d);
        return (
          <div key={d} className="min-h-[18px]">
            {hits.length > 0 && (
              <button
                type="button"
                title={hits.map((h) => h.jobNumber).join(", ")}
                onClick={(e) => { e.stopPropagation(); navigate(`/jobs/${hits[0].jobId}`); }}
                className="w-full truncate rounded bg-blue-100 px-1 text-blue-700 hover:bg-blue-200"
              >
                {hits.length > 1 ? `${hits.length} jobs` : hits[0].jobNumber}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

function StatTile({ label, value, sub, color }: { label: string; value: number | string; sub?: string; color: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-center">
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{label}</p>
      {sub && <p className="text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

/** A small ring showing what fraction of jobs due in the next 7 days are
 * already closed out — a quick visual read on how the week's workload is
 * tracking, built from data already fetched for the jobs list. */
function JobsRing({ percent, total }: { percent: number; total: number }) {
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="6" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="#10b981"
          strokeWidth="6"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute text-lg font-bold text-slate-900">{total}</span>
    </div>
  );
}

/** Small two-segment donut for one technician: completed jobs (last 30
 * days) vs currently active jobs. Not a single "true" total since jobs
 * don't carry a lifetime tally, but it's the honest split of what's
 * already tracked — recent throughput vs current workload. */
function TechPie({ active, completed }: { active: number; completed: number }) {
  const total = active + completed;
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const completedPercent = total ? completed / total : 0;
  const offset = circumference - completedPercent * circumference;

  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
      <svg className="h-9 w-9 -rotate-90" viewBox="0 0 40 40">
        <circle cx="20" cy="20" r={radius} fill="none" stroke="#fed7aa" strokeWidth="6" />
        {total > 0 && (
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke="#10b981"
            strokeWidth="6"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}

function WeatherIcon({ rainChancePercent }: { rainChancePercent: number }) {
  if (rainChancePercent > 50) return <CloudRain className="h-6 w-6 text-blue-500" />;
  if (rainChancePercent > 20) return <Cloud className="h-6 w-6 text-slate-400" />;
  return <Sun className="h-6 w-6 text-amber-500" />;
}

function WeatherCard({ days, isLoading }: { days: { date: string; condition: string; rainChancePercent: number; tempMaxC: number; tempMinC: number }[] | undefined; isLoading: boolean }) {
  const today = days?.[0];
  const tomorrow = days?.[1];

  return (
    <Card>
      <div className="p-4">
        <p className="text-sm font-medium text-slate-600">Weather</p>
        {isLoading ? (
          <p className="mt-2 text-sm text-slate-500">Loading...</p>
        ) : !today ? (
          <p className="mt-2 text-sm text-slate-500">Unavailable right now.</p>
        ) : (
          <div className="mt-2 flex items-center justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <WeatherIcon rainChancePercent={today.rainChancePercent} />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {Math.round(today.tempMaxC)}° / {Math.round(today.tempMinC)}°
                </p>
                <p className="text-xs text-slate-500">Today · {today.rainChancePercent}% rain</p>
              </div>
            </div>
            {tomorrow && (
              <div className="flex items-center gap-2 border-l border-slate-100 pl-3">
                <WeatherIcon rainChancePercent={tomorrow.rainChancePercent} />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {Math.round(tomorrow.tempMaxC)}° / {Math.round(tomorrow.tempMinC)}°
                  </p>
                  <p className="text-xs text-slate-500">Tomorrow · {tomorrow.rainChancePercent}%</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

const agendaUrgencyColors: Record<string, { bg: string; text: string; dot: string }> = {
  urgent: { bg: "bg-red-50", text: "text-red-700", dot: "bg-red-500" },
  high: { bg: "bg-orange-50", text: "text-orange-700", dot: "bg-orange-500" },
  normal: { bg: "bg-blue-50", text: "text-blue-700", dot: "bg-blue-500" },
  info: { bg: "bg-slate-50", text: "text-slate-600", dot: "bg-slate-400" },
};

function DailyAgendaPanel() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [viewAllOpen, setViewAllOpen] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const agendaQuery = trpc.agenda.today.useQuery();
  const items = agendaQuery.data || [];
  const utils = trpc.useUtils();
  const mutedCategoriesQuery = trpc.agenda.mutedCategories.useQuery();

  const notifyDelayMutation = trpc.jobs.notifyDelay.useMutation({
    onSuccess: () => toast.success("Customer notified of the delay"),
    onError: (err) => showErrorToast(err),
  });

  const muteMutation = trpc.agenda.muteCategory.useMutation({
    onSuccess: (_, variables) => {
      toast.success(`"${variables.category}" muted — you can unmute it below any time`);
      utils.agenda.today.invalidate();
      utils.agenda.mutedCategories.invalidate();
    },
    onError: (err) => showErrorToast(err),
  });

  const unmuteMutation = trpc.agenda.unmuteCategory.useMutation({
    onSuccess: () => {
      utils.agenda.today.invalidate();
      utils.agenda.mutedCategories.invalidate();
    },
    onError: (err) => showErrorToast(err),
  });

  const categories = useMemo(() => {
    const source = mineOnly ? (items as any[]).filter((i) => i.assignedTo === user?.id) : (items as any[]);
    const groups = new Map<string, typeof items>();
    for (const item of source) {
      const key = item.category || "Other";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(item);
    }
    const order = { urgent: 0, high: 1, normal: 2, info: 3 };
    return Array.from(groups.entries()).sort(
      (a, b) => (order as any)[a[1][0].urgency] - (order as any)[b[1][0].urgency]
    );
  }, [items, mineOnly, user?.id]);

  const mineCount = (items as any[]).filter((i) => i.assignedTo === user?.id).length;

  const goToItem = (item: any) => {
    setViewAllOpen(false);
    switch (item.linkType) {
      case "quote":
        navigate(`/quotes/${item.linkId}`);
        break;
      case "invoice":
        navigate(item.linkId ? `/invoices?invoice=${item.linkId}` : `/invoices`);
        break;
      case "job":
        navigate(`/jobs/${item.linkId}`);
        break;
      case "materialRequest":
        navigate(`/inventory`);
        break;
      case "customer":
        navigate(`/customers/${item.linkId}`);
        break;
      case "inventory":
        navigate(`/inventory`);
        break;
      case "task":
        navigate(`/task-centre`);
        break;
      default:
        break;
    }
  };

  if (agendaQuery.isLoading) {
    return <div className="h-full min-h-[10rem] skeleton rounded-xl" />;
  }

  return (
    <>
      <Card className="flex h-full min-h-0 flex-col">
        <button
          className="w-full shrink-0 border-b border-slate-200 px-4 py-2.5 text-left hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent"
          onClick={() => setViewAllOpen(true)}
          disabled={items.length === 0}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Today's Agenda</h2>
            {items.length > 0 && (
              <span className="text-xs font-medium text-ink-light">
                View all by category →
              </span>
            )}
          </div>
        </button>
        <div className="max-h-40 overflow-y-auto p-2 lg:max-h-none lg:min-h-0 lg:flex-1">
          {items.length === 0 ? (
            <div className="p-4 text-center text-sm text-slate-500">
              No items require attention.
            </div>
          ) : (
            <div className="space-y-1">
              {items.map((item: any) => {
                const colors = agendaUrgencyColors[item.urgency] || agendaUrgencyColors.info;
                return (
                  <button
                    key={item.id}
                    onClick={() => goToItem(item)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${colors.bg} hover:brightness-95`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`} />
                    <span className={`flex-1 ${colors.text}`}>{item.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Dialog open={viewAllOpen} onOpenChange={setViewAllOpen}>
        <DialogContent className="max-h-[80vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Today's Agenda — by category</DialogTitle>
            <DialogDescription>
              {mineOnly
                ? "Just the items assigned to you personally."
                : "Every item needing attention across the business, grouped by what it's about."}
            </DialogDescription>
          </DialogHeader>
          {mineCount > 0 && (
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <button
                onClick={() => setMineOnly(false)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${!mineOnly ? "bg-navy text-white" : "bg-slate-100 text-slate-600"}`}
              >
                Everything ({items.length})
              </button>
              <button
                onClick={() => setMineOnly(true)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${mineOnly ? "bg-navy text-white" : "bg-slate-100 text-slate-600"}`}
              >
                Assigned to me ({mineCount})
              </button>
            </div>
          )}
          <div className="space-y-5">
            {categories.map(([category, categoryItems]) => (
              <div key={category}>
                <div className="mb-1.5 flex items-center gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {category}
                  </h3>
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">
                    {categoryItems.length}
                  </span>
                  <button
                    onClick={() => muteMutation.mutate({ category })}
                    disabled={muteMutation.isPending}
                    className="ml-auto text-xs font-medium text-slate-400 hover:text-slate-700"
                    title={`Stop showing "${category}" reminders for you`}
                  >
                    Mute
                  </button>
                </div>
                <div className="space-y-1">
                  {categoryItems.map((item: any) => {
                    const colors = agendaUrgencyColors[item.urgency] || agendaUrgencyColors.info;
                    return (
                      <div
                        key={item.id}
                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${colors.bg}`}
                      >
                        <button onClick={() => goToItem(item)} className="flex flex-1 items-center gap-2 text-left hover:opacity-80">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`} />
                          <span className={colors.text}>{item.title}</span>
                          {item.assignedTo != null && item.assignedTo === user?.id && (
                            <span className="shrink-0 rounded-full bg-white/70 px-1.5 py-0.5 text-xs font-semibold text-slate-600">
                              Mine
                            </span>
                          )}
                        </button>
                        {category === "Job Running Long" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              notifyDelayMutation.mutate({ id: item.linkId });
                            }}
                            disabled={notifyDelayMutation.isPending}
                            className="shrink-0 rounded-md border border-current px-2 py-1 text-xs font-medium text-slate-700 hover:bg-white/60"
                          >
                            Notify customer
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {mutedCategoriesQuery.data && mutedCategoriesQuery.data.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Muted for you</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {mutedCategoriesQuery.data.map((category: string) => (
                  <button
                    key={category}
                    onClick={() => unmuteMutation.mutate({ category })}
                    className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-700"
                    title="Unmute"
                  >
                    {category} ✕
                  </button>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <RevisionCallbackPopup items={items as any[]} onNavigate={(id) => navigate(`/quotes/${id}`)} />
    </>
  );
}

/** Interrupts with a real dialog — rather than just another agenda row —
 * for a quote that's been revised twice with nothing resolved, since a
 * customer stuck in that back-and-forth needs a phone call, not another
 * automated email. Stays open across reloads until someone actually
 * dismisses it (the call gets made); if a new revision happens afterward,
 * it comes back on its own since that's a new, un-dismissed quote row. */
function RevisionCallbackPopup({ items, onNavigate }: { items: any[]; onNavigate: (quoteId: number) => void }) {
  const utils = trpc.useUtils();
  const popupItem = items.find((i) => i.popup);

  const dismissMutation = trpc.quotes.dismissRevisionFollowUp.useMutation({
    onSuccess: () => {
      toast.success("Marked as contacted");
      utils.agenda.today.invalidate();
    },
    onError: (err) => showErrorToast(err),
  });

  if (!popupItem) return null;

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent className="max-w-md" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Customer follow-up required</DialogTitle>
          <DialogDescription>{popupItem.title}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-slate-600">
          Three or more rounds of quote revisions with no acceptance or rejection usually means email
          back-and-forth isn't working — a quick call is more likely to actually resolve it.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onNavigate(popupItem.linkId)}>
            View Quote
          </Button>
          <Button
            className="bg-navy hover:bg-navy-700"
            disabled={dismissMutation.isPending}
            onClick={() => dismissMutation.mutate({ quoteId: popupItem.linkId })}
          >
            {dismissMutation.isPending ? "Saving..." : "I've called them"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Different roles genuinely see different priorities here — Management
 * gets an operations-capacity view (workload, stock), Office Staff gets a
 * quotes-and-accounts view (deposits, invoices, quotes). Admin sees both,
 * since they see everything anyway. Reuses the already-built and tested
 * weeklyOperationsSummary — no new backend logic, just a different lens
 * on the same real data. */
function RoleFocusPanel({ role }: { role?: string }) {
  const [, navigate] = useLocation();
  const summaryQuery = trpc.analytics.weeklyOperationsSummary.useQuery(undefined, {
    enabled: role === "admin" || role === "management" || role === "office_staff",
  });
  const s = summaryQuery.data;

  if (!s || (role !== "admin" && role !== "management" && role !== "office_staff")) return null;

  const showOps = role === "admin" || role === "management";
  const showAccounts = role === "admin" || role === "office_staff";

  return (
    <div className="grid h-full gap-4 sm:grid-cols-2">
      {showOps && (
        <Card>
          <div className="border-b border-slate-200 px-4 py-2">
            <h2 className="text-sm font-semibold text-slate-900">Operations Snapshot</h2>
          </div>
          <div className="space-y-1.5 p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Jobs overdue</span>
              <span className={`font-semibold ${s.jobsOverdue > 0 ? "text-red-600" : "text-slate-900"}`}>{s.jobsOverdue}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Stock shortages</span>
              <span className={`font-semibold ${s.stockShortages > 0 ? "text-red-600" : "text-slate-900"}`}>{s.stockShortages}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Technicians available now</span>
              <span className="font-semibold text-emerald-700">{s.techniciansAvailable}</span>
            </div>
            <button onClick={() => navigate("/analytics")} className="text-xs text-ink-light hover:underline">
              View full workload breakdown →
            </button>
          </div>
        </Card>
      )}

      {showAccounts && (
        <Card>
          <div className="border-b border-slate-200 px-4 py-2">
            <h2 className="text-sm font-semibold text-slate-900">Quotes & Accounts Snapshot</h2>
          </div>
          <div className="space-y-1.5 p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Quotes awaiting approval</span>
              <span className="font-semibold text-slate-900">{s.quotesAwaitingApproval}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Deposits outstanding</span>
              <span className="font-semibold text-amber-700">
                {s.depositsOutstandingCount} (${s.depositsOutstandingAmount.toFixed(2)})
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Final invoices outstanding</span>
              <span className="font-semibold text-amber-700">
                {s.invoicesOutstandingCount} (${s.invoicesOutstandingAmount.toFixed(2)})
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Draft invoices (not yet sent)</span>
              <span className="font-semibold text-slate-700">
                {s.draftInvoicesCount ?? 0} (${(s.draftInvoicesAmount ?? 0).toFixed(2)})
              </span>
            </div>
            <button onClick={() => navigate("/invoices")} className="text-xs text-ink-light hover:underline">
              View invoices →
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
