import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";

const FRIENDLY_START_ERRORS: Record<string, string> = {
  invalid: "Check the city, country, time zone and budget.",
  zone_mismatch: "This city already has a different time zone.",
  active_exists: "A run is already active for this city.",
  no_stages_registered: "No builder stages are available.",
  not_allowed: "This action is not allowed for the run's current state.",
};

export default function AdminMarketBuilderPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [builds, setBuilds] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ city: "", country: "", timeZone: "Asia/Tokyo", budgetUsd: "25" });
  const load = () => fetch("/api/admin/market-builder").then((r) => r.json()).then((d) => setBuilds(d.builds ?? [])).catch(() => setError("Could not read builds"));
  useEffect(() => { void load(); }, []);
  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/market-builder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, budgetUsd: Number(form.budgetUsd) }) });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(FRIENDLY_START_ERRORS[body?.error] ?? "Could not start build");
      return;
    }
    const data = await res.json();
    navigate(`/admin/market-builder/${data.build.id}`);
  };
  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div><h1 className="text-2xl font-semibold">Market Builder runs</h1><p className="text-sm text-muted-foreground">Durable builder runs. One active run per market.</p></div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <form onSubmit={start} className="grid gap-3 rounded-lg border p-4 md:grid-cols-5">
        <input required placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="border rounded px-3 py-2" />
        <input required placeholder="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="border rounded px-3 py-2" />
        <input required placeholder="IANA timezone" value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })} className="border rounded px-3 py-2" />
        <input required type="number" min="1" step="0.01" value={form.budgetUsd} onChange={(e) => setForm({ ...form, budgetUsd: e.target.value })} className="border rounded px-3 py-2" />
        <button className="rounded bg-slate-900 px-4 py-2 text-white">Start build</button>
      </form>
      <button type="button" onClick={() => setForm({ ...form, city: "Tokyo", country: "Japan", timeZone: "Asia/Tokyo" })} className="w-fit rounded border px-3 py-1.5 text-sm">Tokyo (Asia/Tokyo)</button>
      <p className="text-xs text-muted-foreground">Default budget $25. Tokyo preset: Asia/Tokyo. Owner-only Cancel/Resume/Raise budget.</p>
      <div className="divide-y rounded-lg border">
        {builds.length === 0 && <p className="p-4 text-sm text-muted-foreground">No runs yet.</p>}
        {builds.map((b) => (
          <Link key={b.id} href={`/admin/market-builder/${b.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-muted/40">
            <span><strong>{b.city}</strong> <span className="text-muted-foreground">{b.marketSlug}</span></span>
            <span className="text-sm">{b.status} {"\u00B7"} ${Number(b.spentUsd).toFixed(2)} / ${Number(b.budgetUsdCap).toFixed(2)}</span>
          </Link>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Signed in as {user?.role ?? "admin"}; owner-only controls are enforced server-side.</p>
    </div>
  );
}
