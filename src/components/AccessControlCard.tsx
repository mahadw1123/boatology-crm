import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { showErrorToast } from "@/lib/errors";
import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type Rules = Record<string, Record<string, string[]>>;

const ROLE_LABELS: Record<string, string> = {
  management: "Management",
  office_staff: "Office staff",
  technician: "Technicians",
};

const ACTION_LABELS: Record<string, string> = { view: "View", add: "Add", edit: "Edit", delete: "Delete" };

/**
 * Per-role view / add / edit / delete switches per area. For management and office
 * staff, unticking removes access; for technicians, ticking GRANTS access.
 * (Management / office start ticked = their normal access; technicians start unticked.)
 * Admins always
 * keep full access.
 */
export function AccessControlCard() {
  const utils = trpc.useUtils();
  const query = trpc.administration.accessRules.useQuery();
  const saveMutation = trpc.administration.saveAccessRules.useMutation({
    onSuccess: () => {
      toast.success("Access settings saved");
      utils.administration.accessRules.invalidate();
    },
    onError: (err) => showErrorToast(err),
  });

  const [role, setRole] = useState("office_staff");
  const [rules, setRules] = useState<Rules>({});
  const [grants, setGrants] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (query.data) {
      setRules(query.data.rules as Rules);
      setGrants((query.data as any).technicianGrants || {});
    }
  }, [query.data]);

  if (!query.data) return null;
  const { modules, actions, roles } = query.data;

  // Technicians work the other way round from the other roles: a ticked box
  // GIVES them office-level access to that area, on top of their own app.
  const isGrantMode = role === "technician";

  const isOn = (moduleKey: string, action: string) => {
    if (isGrantMode) return !!grants[moduleKey]?.includes(action);
    const set = rules[role]?.[moduleKey];
    return set ? set.includes(action) : true;
  };

  const toggle = (moduleKey: string, action: string) => {
    if (isGrantMode) {
      const current = grants[moduleKey] ?? [];
      setGrants({ ...grants, [moduleKey]: current.includes(action) ? current.filter((a) => a !== action) : [...current, action] });
      return;
    }
    const current = rules[role]?.[moduleKey] ?? [...actions];
    const next = current.includes(action) ? current.filter((a) => a !== action) : [...current, action];
    setRules({ ...rules, [role]: { ...(rules[role] || {}), [moduleKey]: next } });
  };

  const resetRole = () => {
    if (isGrantMode) {
      setGrants({});
      return;
    }
    const { [role]: _removed, ...rest } = rules;
    setRules(rest);
  };

  return (
    <Card className="mb-6">
      <div className="p-6">
        <h2 className="mb-1 text-lg font-semibold text-slate-900">Who can see and change what</h2>
        <p className="mb-4 text-sm text-slate-600">
          For management and office staff, untick anything they shouldn't be able to do in an area. For technicians, tick the areas you want
          to open up to them. Administrators always have full access. Pick a role below.
        </p>

        {isGrantMode && (
          <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            For technicians, a ticked box <strong>gives</strong> them access. They always keep their own app (Today, Calendar, Timesheet and
            Materials, limited to jobs assigned to them). Tick View on an area to add it to their menu, and Add / Edit / Delete to let them
            make changes there. In a ticked area they see and work with the same records office staff do, not only their assigned jobs.
            Nothing ticked means no extra access.
          </p>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {roles.map((r) => (
            <Button key={r} size="sm" variant={role === r ? "default" : "outline"} className={role === r ? "bg-navy" : ""} onClick={() => setRole(r)}>
              {ROLE_LABELS[r] || r}
            </Button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-muted/60 text-left text-xs text-slate-500">
                <th className="px-3 py-2">Area</th>
                {actions.map((a) => (
                  <th key={a} className="px-3 py-2 text-center">
                    {ACTION_LABELS[a] || a}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => (
                <tr key={m.key} className="border-b border-border/70 last:border-0">
                  <td className="px-3 py-2 text-slate-800">{m.label}</td>
                  {actions.map((a) => (
                    <td key={a} className="px-3 py-2 text-center">
                      <input type="checkbox" className="h-4 w-4" checked={isOn(m.key, a)} onChange={() => toggle(m.key, a)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex gap-2">
          <Button className="bg-navy hover:bg-navy-700" onClick={() => saveMutation.mutate({ rules, technicianGrants: grants })} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Saving..." : "Save access settings"}
          </Button>
          <Button variant="outline" onClick={resetRole}>
            Reset {ROLE_LABELS[role] || role} to normal
          </Button>
        </div>
      </div>
    </Card>
  );
}
