/**
 * /admin/ai-keys - Market Builder P1. Owner-only provider credentials. The key input is write-only:
 * the API returns status/last4 only, never material.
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

type Provider = "anthropic" | "openai" | "deepseek" | "xai";
type KeyStatus = {
  provider: Provider;
  source: "admin" | "environment" | "none";
  last4: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
};
type Payload = { providers: KeyStatus[]; masterKeyConfigured: boolean; masterKeyVersion: number };
type TestResult = { ok: boolean; errorClass: string; message: string };

const PROVIDERS: Array<{ id: Provider; name: string; note: string }> = [
  { id: "anthropic", name: "Anthropic", note: "Claude authoring and copy." },
  { id: "openai", name: "OpenAI", note: "Optional OpenAI-compatible provider." },
  { id: "deepseek", name: "DeepSeek", note: "Extraction, classification and review." },
  { id: "xai", name: "xAI", note: "Grok research (api.x.ai/v1)." },
];

export default function AdminAiKeysPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data, isLoading, isError, error } = useQuery<Payload>({ queryKey: ["/api/admin/ai-keys"] });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tests, setTests] = useState<Record<string, TestResult | undefined>>({});

  const setKey = useMutation({
    mutationFn: async ({ provider, key }: { provider: Provider; key: string }) =>
      (await apiRequest("PUT", `/api/admin/ai-keys/${provider}`, { apiKey: key })).json(),
    onSuccess: (_out, vars) => {
      setDrafts((d) => ({ ...d, [vars.provider]: "" }));
      setKey.reset();
      toast({ title: "Key saved", description: "The key is encrypted and will not be shown again." });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-keys"] });
    },
    onError: (e: any) => toast({ title: "Key not saved", description: String(e?.message ?? "Something went wrong."), variant: "destructive" }),
  });

  const testKey = useMutation({
    mutationFn: async (provider: Provider) =>
      (await apiRequest("POST", `/api/admin/ai-keys/${provider}/test`, {})).json() as Promise<TestResult>,
    onSuccess: (result, provider) => {
      setTests((t) => ({ ...t, [provider]: result }));
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-keys"] });
    },
    onError: (e: any, provider) => {
      setTests((t) => ({ ...t, [provider]: { ok: false, errorClass: "refused", message: String(e?.message ?? "Test refused.") } }));
    },
  });

  const revoke = useMutation({
    mutationFn: async (provider: Provider) => (await apiRequest("DELETE", `/api/admin/ai-keys/${provider}`)).json(),
    onSuccess: (_out, provider) => {
      setTests((t) => ({ ...t, [provider]: undefined }));
      toast({ title: "Key revoked", description: "The stored key can no longer be used." });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-keys"] });
    },
    onError: (e: any) => toast({ title: "Key not revoked", description: String(e?.message ?? "Something went wrong."), variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <AdminLayout title="AI provider keys">
        <p className="text-sm text-gray-500" data-testid="ai-keys-loading">Loading key status...</p>
      </AdminLayout>
    );
  }

  if (isError || !data) {
    const denied = /^(401|403):/.test(String((error as any)?.message ?? ""));
    return (
      <AdminLayout title="AI provider keys">
        <Card>
          <CardHeader>
            <CardTitle>{denied ? "Owner access required" : "Could not load key status"}</CardTitle>
            <CardDescription data-testid={denied ? "ai-keys-forbidden" : "ai-keys-load-error"}>
              {denied
                ? "Provider keys are owner-only. This screen does not expose even the last four characters to another role."
                : "The key service is unavailable right now. No key material is shown; try again."}
            </CardDescription>
          </CardHeader>
        </Card>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="AI provider keys">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Provider credentials</CardTitle>
            <CardDescription>
              One key per provider, encrypted at rest. The admin key is used before its environment fallback.
            </CardDescription>
          </CardHeader>
          {!data.masterKeyConfigured ? (
            <CardContent>
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="ai-keys-master-missing">
                Admin-managed keys are disabled because <code>AI_KEYS_MASTER_KEY</code> is not configured on this server.
                Environment keys still work; a deployment owner must set the master key before keys can be stored here.
              </div>
            </CardContent>
          ) : null}
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          {PROVIDERS.map((provider) => {
            const status = data.providers.find((p) => p.provider === provider.id);
            const source = status?.source ?? "none";
            const test = tests[provider.id];
            const draft = drafts[provider.id] ?? "";
            return (
              <Card key={provider.id} data-testid={`ai-key-card-${provider.id}`}>
                <CardHeader className="pb-3">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {provider.name}
                    <Badge variant={source === "none" ? "secondary" : "default"} data-testid={`ai-key-source-${provider.id}`}>
                      {source === "admin" ? "admin" : source === "environment" ? "environment" : "none"}
                    </Badge>
                  </CardTitle>
                  <CardDescription>{provider.note}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-gray-700" data-testid={`ai-key-status-${provider.id}`}>
                    {source === "none" ? "Not set" : `Set, ends in ${status?.last4 ?? "----"}`}
                  </p>

                  <div className="space-y-1">
                    <Label htmlFor={`ai-key-input-${provider.id}`}>Set or replace key</Label>
                    <Input
                      id={`ai-key-input-${provider.id}`}
                      data-testid={`ai-key-input-${provider.id}`}
                      type="password"
                      autoComplete="new-password"
                      placeholder="Write-only; the key is never shown again"
                      value={draft}
                      onChange={(e) => setDrafts((d) => ({ ...d, [provider.id]: e.target.value }))}
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      data-testid={`ai-key-save-${provider.id}`}
                      disabled={!data.masterKeyConfigured || draft.length < 8 || setKey.isPending}
                      onClick={() => setKey.mutate({ provider: provider.id, key: draft })}
                    >
                      {source === "admin" ? "Replace" : "Set"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`ai-key-test-${provider.id}`}
                      disabled={source === "none" || testKey.isPending}
                      onClick={() => testKey.mutate(provider.id)}
                    >
                      Test
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`ai-key-revoke-${provider.id}`}
                      disabled={source !== "admin" || revoke.isPending}
                      onClick={() => {
                        if (window.confirm(`Revoke the ${provider.name} key?`)) revoke.mutate(provider.id);
                      }}
                    >
                      Revoke
                    </Button>
                  </div>

                  {test ? (
                    <p
                      className={test.ok ? "text-sm text-green-700" : "text-sm text-red-700"}
                      data-testid={`ai-key-test-result-${provider.id}`}
                    >
                      {test.ok ? "Connection accepted." : `Rejected: ${test.message}`}
                    </p>
                  ) : null}
                  <p className="text-xs text-gray-500">
                    Last test: {status?.lastTestedAt ? new Date(status.lastTestedAt).toLocaleString("en-GB") : "never"}
                    {status?.lastTestOk === false ? " (rejected)" : ""}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </AdminLayout>
  );
}
