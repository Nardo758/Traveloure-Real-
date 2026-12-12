import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { useAuth } from "@/hooks/use-auth";

export default function AdminMarketBuilderRunPage() {
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => fetch(`/api/admin/market-builder/${params.id}`).then((r) => r.ok ? r.json() : Promise.reject()).then(setData).catch(() => setError("Could not read build"));
  useEffect(() => { void load(); }, [params.id]);
  const owner = user?.role === "owner";
  const post = async (path: string, body?: any) => {
    const res = await fetch(`/api/admin/market-builder/${params.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    if (!res.ok) { setError("Action refused"); return; }
    await load();
  };
  if (!data) return <div className="p-6 text-sm">{error ?? "Loading\u2026"}</div>;
  const b = data.build;
  const pct = Math.max(0, Math.min(100, (Number(b.spentUsd) / Math.max(Number(b.budgetUsdCap), 0.01)) * 100));
  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <Link href="/admin/market-builder" className="text-sm underline">{"\u2190"} All runs</Link>
      <div><h1 className="text-2xl font-semibold">{b.city}</h1><p className="text-sm text-muted-foreground">{b.status} {"\u00B7"} {b.currentStage ?? "no stage"} {"\u00B7"} ${Number(b.spentUsd).toFixed(2)} / ${Number(b.budgetUsdCap).toFixed(2)}</p></div>
      <p className="text-xs">Blueprint {b.blueprintVersion} {"\u00B7"} <code>{b.blueprintHash}</code></p>
      <div data-testid="spend-bar" className="h-2 w-full overflow-hidden rounded bg-muted"><div className="h-full bg-slate-900" style={{ width: `${pct}%` }} /></div>
      {b.lastErrorClass && <p className="text-sm text-red-700">Error: {b.lastErrorClass}</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!owner && <p className="text-sm text-muted-foreground">Owner-only: Cancel, Resume and Raise budget are disabled for your role.</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={!owner} onClick={() => post("cancel")} className="rounded border px-3 py-2 disabled:opacity-50">Cancel</button>
        <button disabled={!owner} onClick={() => post("resume")} className="rounded border px-3 py-2 disabled:opacity-50">Resume</button>
        <button disabled={!owner} onClick={() => { const n = prompt("New cap (USD)", String(b.budgetUsdCap)); if (n) void post("raise-budget", { budgetUsdCap: Number(n) }); }} className="rounded border px-3 py-2 disabled:opacity-50">Raise budget</button>
      </div>
      <h2 className="font-medium">Stages</h2>
      <ol data-testid="stage-timeline" className="space-y-0 rounded border p-3">
        {data.steps.map((s: any) => <li key={s.id} className="relative flex justify-between gap-3 border-l-2 border-slate-300 py-2 pl-4 text-sm"><span className="absolute -left-[5px] top-3 h-2 w-2 rounded-full bg-slate-700" /><span>{s.stage} {"\u00B7"} {s.chunkKey}</span><span>{s.status} {"\u00B7"} attempts {s.attempts}</span></li>)}
        {data.steps.length === 0 && <li className="p-3 text-sm text-muted-foreground">No steps.</li>}
      </ol>
      <h2 className="font-medium">Gates</h2>
      <div className="divide-y rounded border">
        {data.gates.map((g: any) => <div key={g.id} className="p-3 text-sm">{g.gate} {"\u00B7"} {g.status}</div>)}
      </div>
    </div>
  );
}
