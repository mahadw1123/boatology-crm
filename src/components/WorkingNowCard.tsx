import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { Activity } from "lucide-react";
import { useLocation } from "wouter";

const sinceLabel = (iso: string | null) => {
  if (!iso) return "";
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  const clock = new Date(iso).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
  const ago = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `since ${clock} (${ago})`;
};

/**
 * Live view for the office: who is clocked in right now and on which job and
 * task. A technician pressing Start on a task (or clocking in) shows up here
 * within seconds; auto clock-out at the end of the day clears it.
 */
export function WorkingNowCard() {
  const [, navigate] = useLocation();
  const query = trpc.timeEntries.activeNow.useQuery(undefined, { refetchInterval: 30_000 });
  const rows = query.data || [];

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity className="h-4 w-4 text-emerald-600" />
          Working now
        </h2>
        <span className="text-xs text-slate-500">{query.isLoading ? "…" : `${rows.length} clocked in`}</span>
      </div>
      <div className="divide-y divide-slate-100">
        {query.isError ? (
          <p className="p-4 text-sm text-red-600">Live activity could not be loaded. Refresh the page.</p>
        ) : rows.length === 0 && !query.isLoading ? (
          <p className="p-4 text-sm text-slate-500">Nobody is clocked in right now.</p>
        ) : (
          rows.map((row: any) => (
            <button
              key={row.id}
              type="button"
              disabled={!row.jobId}
              onClick={() => row.jobId && navigate(`/jobs/${row.jobId}`)}
              className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left enabled:hover:bg-slate-50"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{row.employeeName}</p>
                <p className="truncate text-xs text-slate-600">
                  {row.jobId ? `${row.jobNumber || `Job #${row.jobId}`}${row.taskName ? ` · ${row.taskName}` : ""}` : "General / internal hours"}
                </p>
              </div>
              <span className="shrink-0 text-xs text-emerald-700">{sinceLabel(row.clockInTime)}</span>
            </button>
          ))
        )}
      </div>
    </Card>
  );
}
