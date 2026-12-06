/**
 * /admin/ai-models - Market Builder P2. Admin read, owner write. Stage routes, owner-entered prices,
 * and the $25 / $150 budgets. No provider call happens on this screen.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin-layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";

type Provider = "anthropic" | "openai" | "deepseek" | "xai";
type Stage = "research" | "extract" | "classify" | "photo_rank" | "hook_draft" | "review";
type StageRoute = { stage: Stage; provider: Provider; model: string; maxOutputTokens: number; temperature: number };
type Price = { id: string; provider: Provider; model: string; inputUsdPerMtok: string; outputUsdPerMtok: string; effectiveFrom: string };
type Payload = {
  stages: StageRoute[];
  prices: Price[];
  budget: { perRunCapUsd: number; monthlyCapUsd: number; runSpentUsd: number; monthSpentUsd: number };
  providersWithKey: Provider[];
};

const STAGES: Stage[] = ["research", "extract", "classify", "photo_rank", "hook_draft", "review"];
const PROVIDERS: Provider[] = ["anthropic", "openai", "deepseek", "xai"];

export default function AdminAiModelsPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isOwner = user?.role === "owner";
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<Payload>({ queryKey: ["/api/admin/ai-models"] });
  const [drafts, setDrafts] = useState<Record<string, Partial<StageRoute>>>({});
  const [price, setPrice] = useState({ provider: "deepseek" as Provider, model: "deepseek-chat", input: "", output: "", effectiveFrom: new Date().toISOString().slice(0, 10) });

  const saveStage = useMutation({
    mutationFn: async (input: StageRoute) => (await apiRequest("PUT", `/api/admin/ai-models/${input.stage}`, {
      provider: input.provider, model: input.model, maxOutputTokens: input.maxOutputTokens, temperature: input.temperature,
    })).json(),
    onSuccess: () => {
      toast({ title: "Stage saved" });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-models"] });
    },
    onError: (e: any) => toast({ title: "Stage not saved", description: String(e?.message ?? "Something went wrong."), variant: "destructive" }),
  });

  const savePrice = useMutation({
    mutationFn: async () => (await apiRequest("PUT", "/api/admin/ai-model-prices", {
      provider: price.provider, model: price.model, inputUsdPerMtok: Number(price.input), outputUsdPerMtok: Number(price.output), effectiveFrom: price.effectiveFrom,
    })).json(),
    onSuccess: () => {
      toast({ title: "Price saved" });
      setPrice((p) => ({ ...p, input: "", output: "" }));
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-models"] });
    },
    onError: (e: any) => toast({ title: "Price not saved", description: String(e?.message ?? "Something went wrong."), variant: "destructive" }),
  });

  if (isLoading) return <AdminLayout title="AI models"><p className="text-sm text-gray-500">Loading stage routing...</p></AdminLayout>;
  if (isError || !data) return <AdminLayout title="AI models"><Card><CardHeader><CardTitle>Could not load model routing</CardTitle><CardDescription>No provider call was made.</CardDescription></CardHeader></Card></AdminLayout>;

  const review = data.stages.find((s) => s.stage === "review");
  const hook = data.stages.find((s) => s.stage === "hook_draft");
  const sameProvider = review && hook && review.provider === hook.provider;

  return (
    <AdminLayout title="AI models">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Stage routing</CardTitle>
            <CardDescription>
              Seeded defaults, editable by the owner. Review uses DeepSeek at temperature 0. A key belongs to a provider, not a model.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!isOwner ? (
              <p className="text-sm text-gray-600" data-testid="ai-models-owner-note">Owner only: stage and price edits are read-only for this role.</p>
            ) : null}
            {sameProvider ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="ai-models-provider-warning">
                Review and hook drafts use the same provider; a second provider gives the review a stronger second opinion.
              </div>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="ai-models-stage-table">
                <thead><tr className="border-b text-left text-gray-500"><th className="py-2 pr-3">Stage</th><th className="pr-3">Provider</th><th className="pr-3">Model</th><th className="pr-3">Max tokens</th><th className="pr-3">Temp</th><th /></tr></thead>
                <tbody>
                  {STAGES.map((stage) => {
                    const route = data.stages.find((s) => s.stage === stage);
                    if (!route) return null;
                    const draft = { ...route, ...drafts[stage] };
                    const available = data.providersWithKey.includes(draft.provider)
                      ? data.providersWithKey
                      : [...data.providersWithKey, draft.provider];
                    return (
                      <tr key={stage} className="border-b align-middle">
                        <td className="py-2 pr-3 font-medium">{stage}</td>
                        <td className="pr-3">
                          <select className="rounded border px-2 py-1" value={draft.provider} onChange={(e) => setDrafts((d) => ({ ...d, [stage]: { ...d[stage], provider: e.target.value as Provider } }))} data-testid={`ai-model-provider-${stage}`}>
                            {available.map((p) => <option key={p} value={p}>{p}{data.providersWithKey.includes(p) ? "" : " (no key)"}</option>)}
                          </select>
                        </td>
                        <td className="pr-3"><Input value={draft.model} onChange={(e) => setDrafts((d) => ({ ...d, [stage]: { ...d[stage], model: e.target.value } }))} data-testid={`ai-model-name-${stage}`} /></td>
                        <td className="pr-3"><Input type="number" value={draft.maxOutputTokens} onChange={(e) => setDrafts((d) => ({ ...d, [stage]: { ...d[stage], maxOutputTokens: Number(e.target.value) } }))} className="w-24" /></td>
                        <td className="pr-3"><Input type="number" step="0.05" value={draft.temperature} onChange={(e) => setDrafts((d) => ({ ...d, [stage]: { ...d[stage], temperature: Number(e.target.value) } }))} className="w-20" /></td>
                        <td><Button size="sm" variant="outline" onClick={() => saveStage.mutate({ ...draft, stage })} disabled={!isOwner} data-testid={`ai-model-save-${stage}`}>Save</Button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Model prices</CardTitle>
            <CardDescription data-testid="ai-models-price-note">
              Prices are entered by the owner from each provider's price page. A stage whose model has no price row cannot run under a cap. No price is seeded.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-5">
              <div><Label>Provider</Label><select className="w-full rounded border px-2 py-2" value={price.provider} onChange={(e) => setPrice((p) => ({ ...p, provider: e.target.value as Provider }))}>{data.providersWithKey.map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
              <div><Label>Model</Label><Input value={price.model} onChange={(e) => setPrice((p) => ({ ...p, model: e.target.value }))} /></div>
              <div><Label>Input $/Mtok</Label><Input type="number" step="0.01" value={price.input} onChange={(e) => setPrice((p) => ({ ...p, input: e.target.value }))} data-testid="ai-price-input" /></div>
              <div><Label>Output $/Mtok</Label><Input type="number" step="0.01" value={price.output} onChange={(e) => setPrice((p) => ({ ...p, output: e.target.value }))} data-testid="ai-price-output" /></div>
              <div><Label>Effective</Label><Input type="date" value={price.effectiveFrom} onChange={(e) => setPrice((p) => ({ ...p, effectiveFrom: e.target.value }))} /></div>
            </div>
            <Button onClick={() => savePrice.mutate()} disabled={!isOwner || !price.input || !price.output} data-testid="ai-price-save">Save price</Button>
            {data.prices.length === 0 ? <p className="text-sm text-gray-600" data-testid="ai-prices-empty">No model prices yet. Add one before a stage can run under a budget cap.</p> : (
              <ul className="space-y-1 text-sm">{data.prices.map((p) => <li key={p.id}>{p.provider} / {p.model}: ${p.inputUsdPerMtok} in, ${p.outputUsdPerMtok} out (from {p.effectiveFrom})</li>)}</ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Budgets</CardTitle><CardDescription>Per-run default and UTC-month cap across all Market Builder runs.</CardDescription></CardHeader>
          <CardContent className="flex flex-wrap gap-6 text-sm">
            <div>Per run: <strong>${data.budget.perRunCapUsd}</strong> (spent ${data.budget.runSpentUsd.toFixed(4)})</div>
            <div>This month: <strong>${data.budget.monthlyCapUsd}</strong> (spent ${data.budget.monthSpentUsd.toFixed(4)})</div>
            <Badge variant="secondary">owner-editable settings</Badge>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}
