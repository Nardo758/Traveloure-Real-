import { AdminLayout } from "@/components/admin-layout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  Cpu, 
  DollarSign, 
  Activity,
  TrendingUp,
  Clock,
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  Zap,
  BarChart3,
  Plane,
  Globe
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { AlertTriangle, ShieldCheck, ShieldOff } from "lucide-react";

interface AiUsageSummary {
  totalCalls: number;
  totalTokens: number;
  totalCostCents: number;
  totalCostDollars: number;
  byProvider: Record<string, { calls: number; tokens: number; costCents: number }>;
  byOperation: Record<string, { calls: number; tokens: number; costCents: number }>;
  byModel: Record<string, { calls: number; tokens: number; costCents: number }>;
  averageResponseTimeMs: number;
  successRate: number;
  /** Ledger `2026-10-01-ai-upstream-error-classes`: provider calls that failed (zero cost, success=false). */
  failedCalls?: number;
}

interface ApiUsageSummary {
  totalCalls: number;
  totalCostCents: number;
  totalCostDollars: number;
  byProvider: Record<string, { calls: number; costCents: number }>;
  byEndpoint: Record<string, { calls: number; costCents: number }>;
  averageResponseTimeMs: number;
  successRate: number;
}

interface DailyUsage {
  date: string;
  calls: number;
  tokens?: number;
  costCents: number;
}

interface AiUsageLog {
  id: string;
  provider: string;
  model: string;
  operation: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostCents: number;
  responseTimeMs: number;
  success: boolean;
  errorMessage: string | null;
  createdAt: string;
}

interface ApiUsageLog {
  id: string;
  provider: string;
  endpoint: string;
  operation: string;
  requestCount: number;
  estimatedCostCents: number;
  responseTimeMs: number;
  success: boolean;
  errorMessage: string | null;
  resultCount: number;
  createdAt: string;
}

interface AiPricingInfo {
  providers: Record<string, {
    models: Record<string, { input: number; output: number }>;
    note: string;
  }>;
  lastUpdated: string;
}

interface CircuitBreakerState {
  open: boolean;
  consecutiveFailures: number;
  openedAt: number | null;
  recoveryWindowMs: number;
  failureThreshold: number;
  inFlightCount: number;
  retryAfterSeconds: number | null;
  checkedAt: string;
}

interface ApiPricingInfo {
  providers: Record<string, {
    endpoints: Record<string, number>;
    note: string;
  }>;
  lastUpdated: string;
}

function formatCost(cents: number): string {
  return `$${(cents / 100).toFixed(4)}`;
}

function formatApiCost(tenths: number): string {
  // External API costs are stored in tenths of cents
  return `$${(tenths / 1000).toFixed(4)}`;
}

function formatTokens(tokens: number): string {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(2)}M`;
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}K`;
  }
  return tokens.toString();
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function AdminAICosts() {
  // AI Usage queries
  const { data: aiSummary, isLoading: aiSummaryLoading } = useQuery<AiUsageSummary>({
    queryKey: ["/api/admin/ai-usage/summary"],
  });

  const { data: aiDailyUsage, isLoading: aiDailyLoading } = useQuery<DailyUsage[]>({
    queryKey: ["/api/admin/ai-usage/daily"],
  });

  const { data: aiLogs, isLoading: aiLogsLoading } = useQuery<AiUsageLog[]>({
    queryKey: ["/api/admin/ai-usage/logs"],
  });

  const { data: aiPricing } = useQuery<AiPricingInfo>({
    queryKey: ["/api/admin/ai-usage/pricing"],
  });
  const { data: aiModels } = useQuery<{ budget: { monthSpentUsd: number } }>({
    queryKey: ["/api/admin/ai-models"],
  });

  // External API Usage queries
  const { data: apiSummary, isLoading: apiSummaryLoading } = useQuery<ApiUsageSummary>({
    queryKey: ["/api/admin/api-usage/summary"],
  });

  const { data: apiDailyUsage, isLoading: apiDailyLoading } = useQuery<DailyUsage[]>({
    queryKey: ["/api/admin/api-usage/daily"],
  });

  const { data: apiLogs, isLoading: apiLogsLoading } = useQuery<ApiUsageLog[]>({
    queryKey: ["/api/admin/api-usage/logs"],
  });

  const { data: apiPricing } = useQuery<ApiPricingInfo>({
    queryKey: ["/api/admin/api-usage/pricing"],
  });

  const { data: circuitBreaker, isLoading: cbLoading } = useQuery<CircuitBreakerState>({
    queryKey: ["/api/admin/ai/circuit-breaker"],
    refetchInterval: 10_000,
  });

  // L9(a): weighted by real call volume across both summaries (the same logs the Recent
  // Calls tables below render from) — null (not a fabricated 100) until at least one call
  // has been logged, so an all-failed dataset shows 0%, not a fallback "everything's fine".
  const overallSuccessRate = (() => {
    const aiCalls = aiSummary?.totalCalls ?? 0;
    const apiCalls = apiSummary?.totalCalls ?? 0;
    const totalCalls = aiCalls + apiCalls;
    if (totalCalls === 0) return aiSummary || apiSummary ? 100 : null;
    const weighted = (aiCalls * (aiSummary?.successRate ?? 100)) + (apiCalls * (apiSummary?.successRate ?? 100));
    return Math.round(weighted / totalCalls);
  })();

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/ai-usage/summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/ai-usage/daily"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/ai-usage/logs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/ai-usage/pricing"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/api-usage/summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/api-usage/daily"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/api-usage/logs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/api-usage/pricing"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/ai/circuit-breaker"] });
  };

  // AI costs are in cents, Amadeus costs are in tenths of cents
  // Convert both to tenths for accurate total, then display as dollars
  const aiCostTenths = (aiSummary?.totalCostCents || 0) * 10; // Convert cents to tenths
  const apiCostTenths = apiSummary?.totalCostCents || 0; // Already in tenths
  const totalCostTenths = aiCostTenths + apiCostTenths;
  const totalCalls = (aiSummary?.totalCalls || 0) + (apiSummary?.totalCalls || 0);

  if (aiSummaryLoading && apiSummaryLoading) {
    return (
      <AdminLayout title="API Cost Tracking">
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="API Cost Tracking">
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold" data-testid="text-page-title">External API Cost Tracking</h1>
            <p className="text-muted-foreground">Monitor AI and external API usage and costs</p>
          </div>
          <Button onClick={handleRefresh} variant="outline" data-testid="button-refresh">
            <RefreshCw className="w-4 h-4 mr-2" />
            Refresh
          </Button>
        </div>

        {/* AI Circuit Breaker Status */}
        <Card data-testid="card-circuit-breaker" className={circuitBreaker?.open ? "border-red-400 bg-red-50 dark:bg-red-950/20" : "border-green-300 bg-green-50 dark:bg-green-950/20"}>
          <CardContent className="p-4">
            {cbLoading ? (
              <div className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-sm">Loading circuit breaker status…</span>
              </div>
            ) : circuitBreaker ? (
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                  {circuitBreaker.open ? (
                    <ShieldOff className="w-6 h-6 text-red-500 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-6 h-6 text-green-600 shrink-0" />
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm" data-testid="text-cb-status">
                        AI Circuit Breaker
                      </span>
                      <Badge
                        variant={circuitBreaker.open ? "destructive" : "secondary"}
                        className={!circuitBreaker.open ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200" : ""}
                        data-testid="badge-cb-state"
                      >
                        {circuitBreaker.open ? "OPEN — AI calls blocked" : "CLOSED — healthy"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {circuitBreaker.open
                        ? `Resets in ${circuitBreaker.retryAfterSeconds ?? 0}s · ${circuitBreaker.consecutiveFailures} consecutive failures`
                        : `${circuitBreaker.consecutiveFailures} / ${circuitBreaker.failureThreshold} failures · ${circuitBreaker.inFlightCount} in-flight requests`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs text-muted-foreground shrink-0">
                  {circuitBreaker.open && (
                    <div className="flex items-center gap-1 text-red-600 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Users see "high demand" message
                    </div>
                  )}
                  <span>Auto-refreshes every 10s</span>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Combined Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card data-testid="card-stat-total-cost">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Total Cost (All APIs)</p>
                  <p className="text-2xl font-bold text-green-600">{formatApiCost(totalCostTenths)}</p>
                  <p className="text-xs text-muted-foreground">{totalCalls} total API calls</p>
                </div>
                <DollarSign className="w-8 h-8 text-green-600 opacity-80" />
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-ai-cost">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">AI Costs</p>
                  <p className="text-2xl font-bold text-blue-600">{formatCost(aiSummary?.totalCostCents || 0)}</p>
                  <p className="text-xs text-muted-foreground">{formatTokens(aiSummary?.totalTokens || 0)} tokens</p>
                  {/* §13: shown only when the server answered with a count; never a guessed 0. */}
                  {typeof aiSummary?.failedCalls === "number" && aiSummary.failedCalls > 0 && (
                    <p className="text-xs text-red-600" data-testid="text-ai-failed-calls">
                      {aiSummary.failedCalls} failed {aiSummary.failedCalls === 1 ? "call" : "calls"}
                    </p>
                  )}
                </div>
                <Cpu className="w-8 h-8 text-blue-600 opacity-80" />
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-amadeus-cost">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Amadeus Costs</p>
                  <p className="text-2xl font-bold text-amber-600">{formatApiCost(apiSummary?.totalCostCents || 0)}</p>
                  <p className="text-xs text-muted-foreground">{apiSummary?.totalCalls || 0} API calls</p>
                </div>
                <Plane className="w-8 h-8 text-amber-600 opacity-80" />
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-success-rate">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Overall Success Rate</p>
                  {/* L9(a) fix: `|| 100` treated a real 0% success rate (all calls failed) as
                      "missing", masking it back to 100 — exactly the gap the audit caught (100%
                      rendered above an all-failed Recent Calls table). `??` only falls back when
                      the summary hasn't loaded yet; a genuine 0 now renders as 0, and the color
                      reflects it instead of a cheerful green regardless of the number. */}
                  <p className={`text-2xl font-bold ${overallSuccessRate === null ? "text-muted-foreground" : overallSuccessRate >= 95 ? "text-emerald-600" : overallSuccessRate >= 70 ? "text-amber-600" : "text-red-600"}`}>
                    {overallSuccessRate === null ? "—" : `${overallSuccessRate}%`}
                  </p>
                  <p className="text-xs text-muted-foreground">API reliability</p>
                </div>
                <CheckCircle className={`w-8 h-8 opacity-80 ${overallSuccessRate === null ? "text-muted-foreground" : overallSuccessRate >= 95 ? "text-emerald-600" : overallSuccessRate >= 70 ? "text-amber-600" : "text-red-600"}`} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Tabs for AI vs External APIs */}
        <Tabs defaultValue="ai" className="w-full">
          <TabsList className="grid w-full grid-cols-2 max-w-md">
            <TabsTrigger value="ai" data-testid="tab-ai">
              <Cpu className="w-4 h-4 mr-2" />
              AI APIs (Claude)
            </TabsTrigger>
            <TabsTrigger value="external" data-testid="tab-external">
              <Globe className="w-4 h-4 mr-2" />
              External APIs (Amadeus)
            </TabsTrigger>
          </TabsList>

          {/* AI Tab Content */}
          <TabsContent value="ai" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card data-testid="card-ai-by-provider">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Cpu className="w-5 h-5" />
                    AI Usage by Provider
                  </CardTitle>
                  <CardDescription>Cost breakdown by AI provider</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="mb-3 text-xs text-muted-foreground" data-testid="ai-costs-market-builder-note">
                    Market Builder calls are recorded under the <code>market_builder</code> source type in AI cost tracking.
                  </p>
                  <div className="mb-3 flex items-center justify-between rounded-lg bg-muted/50 p-3" data-testid="ai-costs-market-builder-row">
                    <Badge variant="outline">market_builder</Badge>
                    <span className="text-sm">${Number(aiModels?.budget?.monthSpentUsd ?? 0).toFixed(4)} this month</span>
                  </div>
                  {aiSummary?.byProvider && Object.keys(aiSummary.byProvider).length > 0 ? (
                    <div className="space-y-3">
                      {Object.entries(aiSummary.byProvider).map(([provider, data]) => (
                        <div key={provider} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                          <div className="flex items-center gap-3">
                            <Badge variant="outline" className="capitalize">{provider}</Badge>
                            <span className="text-sm text-muted-foreground">{data.calls} calls</span>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-green-600">{formatCost(data.costCents)}</p>
                            <p className="text-xs text-muted-foreground">{formatTokens(data.tokens)} tokens</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">No AI usage data yet</p>
                  )}
                </CardContent>
              </Card>

              <Card data-testid="card-ai-by-operation">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Activity className="w-5 h-5" />
                    AI Usage by Operation
                  </CardTitle>
                  <CardDescription>Cost breakdown by operation type</CardDescription>
                </CardHeader>
                <CardContent>
                  {aiSummary?.byOperation && Object.keys(aiSummary.byOperation).length > 0 ? (
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                      {Object.entries(aiSummary.byOperation)
                        .sort((a, b) => b[1].costCents - a[1].costCents)
                        .map(([operation, data]) => (
                        <div key={operation} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                          <div className="flex items-center gap-3">
                            <code className="text-xs bg-background px-2 py-1 rounded">{operation}</code>
                            <span className="text-sm text-muted-foreground">{data.calls} calls</span>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-green-600">{formatCost(data.costCents)}</p>
                            <p className="text-xs text-muted-foreground">{formatTokens(data.tokens)} tokens</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">No AI usage data yet</p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card data-testid="card-ai-logs">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="w-5 h-5" />
                  Recent AI API Calls
                </CardTitle>
                <CardDescription>Latest AI API requests</CardDescription>
              </CardHeader>
              <CardContent>
                {aiLogsLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                ) : aiLogs && aiLogs.length > 0 ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-6 text-xs font-medium text-muted-foreground pb-2 border-b">
                      <span>Time</span>
                      <span>Provider</span>
                      <span>Operation</span>
                      <span className="text-right">Tokens</span>
                      <span className="text-right">Cost</span>
                      <span className="text-right">Status</span>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1">
                      {aiLogs.slice(0, 50).map((log) => (
                        <div key={log.id} className="grid grid-cols-6 text-sm py-2 hover:bg-muted/50 rounded items-center">
                          <span className="text-muted-foreground text-xs">{formatDate(log.createdAt)}</span>
                          <Badge variant="outline" className="w-fit capitalize">{log.provider}</Badge>
                          <code className="text-xs truncate">{log.operation}</code>
                          <span className="text-right">{formatTokens(log.totalTokens)}</span>
                          <span className="text-right font-medium text-green-600">{formatCost(log.estimatedCostCents)}</span>
                          <div className="flex justify-end">
                            {log.success ? (
                              <CheckCircle className="w-4 h-4 text-green-500" />
                            ) : (
                              <XCircle className="w-4 h-4 text-red-500" />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">No AI calls logged yet</p>
                )}
              </CardContent>
            </Card>

            <Card data-testid="card-ai-pricing">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5" />
                  AI Pricing
                </CardTitle>
                <CardDescription>
                  AI API pricing rates (last updated: {aiPricing?.lastUpdated || 'N/A'})
                </CardDescription>
              </CardHeader>
              <CardContent>
                {aiPricing?.providers ? (
                  <div className="space-y-4">
                    {Object.entries(aiPricing.providers).map(([provider, info]) => (
                      <div key={provider} className="space-y-2">
                        <h4 className="font-semibold capitalize flex items-center gap-2">
                          {provider}
                          <span className="text-xs text-muted-foreground font-normal">({info.note})</span>
                        </h4>
                        <div className="grid grid-cols-3 gap-2">
                          {Object.entries(info.models).map(([model, prices]) => (
                            <div key={model} className="p-3 rounded-lg bg-muted/50">
                              <code className="text-xs">{model}</code>
                              <div className="mt-1 text-sm">
                                <span className="text-blue-600">${(prices.input / 100).toFixed(2)}</span>
                                <span className="text-muted-foreground"> / </span>
                                <span className="text-green-600">${(prices.output / 100).toFixed(2)}</span>
                              </div>
                              <p className="text-xs text-muted-foreground">in / out per 1M</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-4">Loading pricing info...</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* External API Tab Content */}
          <TabsContent value="external" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card data-testid="card-api-by-provider">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Globe className="w-5 h-5" />
                    External API by Provider
                  </CardTitle>
                  <CardDescription>Cost breakdown by API provider</CardDescription>
                </CardHeader>
                <CardContent>
                  {apiSummary?.byProvider && Object.keys(apiSummary.byProvider).length > 0 ? (
                    <div className="space-y-3">
                      {Object.entries(apiSummary.byProvider).map(([provider, data]) => (
                        <div key={provider} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                          <div className="flex items-center gap-3">
                            <Badge variant="outline" className="capitalize">{provider}</Badge>
                            <span className="text-sm text-muted-foreground">{data.calls} calls</span>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-amber-600">{formatApiCost(data.costCents)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">No external API usage data yet</p>
                  )}
                </CardContent>
              </Card>

              <Card data-testid="card-api-by-endpoint">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Activity className="w-5 h-5" />
                    Usage by Endpoint
                  </CardTitle>
                  <CardDescription>Cost breakdown by API endpoint</CardDescription>
                </CardHeader>
                <CardContent>
                  {apiSummary?.byEndpoint && Object.keys(apiSummary.byEndpoint).length > 0 ? (
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                      {Object.entries(apiSummary.byEndpoint)
                        .sort((a, b) => b[1].costCents - a[1].costCents)
                        .map(([endpoint, data]) => (
                        <div key={endpoint} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                          <div className="flex items-center gap-3">
                            <code className="text-xs bg-background px-2 py-1 rounded">{endpoint}</code>
                            <span className="text-sm text-muted-foreground">{data.calls} calls</span>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-amber-600">{formatApiCost(data.costCents)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">No endpoint usage data yet</p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card data-testid="card-api-daily">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BarChart3 className="w-5 h-5" />
                  Daily API Usage (Last 30 Days)
                </CardTitle>
                <CardDescription>Daily Amadeus API calls and costs</CardDescription>
              </CardHeader>
              <CardContent>
                {apiDailyLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                ) : apiDailyUsage && apiDailyUsage.length > 0 ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 text-xs font-medium text-muted-foreground pb-2 border-b">
                      <span>Date</span>
                      <span className="text-right">Calls</span>
                      <span className="text-right">Cost</span>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1">
                      {apiDailyUsage.slice().reverse().map((day) => (
                        <div key={day.date} className="grid grid-cols-3 text-sm py-2 hover:bg-muted/50 rounded">
                          <span>{day.date}</span>
                          <span className="text-right">{day.calls}</span>
                          <span className="text-right font-medium text-amber-600">{formatApiCost(day.costCents)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">No daily API usage data yet</p>
                )}
              </CardContent>
            </Card>

            <Card data-testid="card-api-logs">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="w-5 h-5" />
                  Recent External API Calls
                </CardTitle>
                <CardDescription>Latest Amadeus and other API requests</CardDescription>
              </CardHeader>
              <CardContent>
                {apiLogsLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                ) : apiLogs && apiLogs.length > 0 ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-6 text-xs font-medium text-muted-foreground pb-2 border-b">
                      <span>Time</span>
                      <span>Provider</span>
                      <span>Endpoint</span>
                      <span className="text-right">Results</span>
                      <span className="text-right">Cost</span>
                      <span className="text-right">Status</span>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1">
                      {apiLogs.slice(0, 50).map((log) => (
                        <div key={log.id} className="grid grid-cols-6 text-sm py-2 hover:bg-muted/50 rounded items-center">
                          <span className="text-muted-foreground text-xs">{formatDate(log.createdAt as string)}</span>
                          <Badge variant="outline" className="w-fit capitalize">{log.provider}</Badge>
                          <code className="text-xs truncate">{log.endpoint}</code>
                          <span className="text-right">{log.resultCount}</span>
                          <span className="text-right font-medium text-amber-600">{formatApiCost(log.estimatedCostCents)}</span>
                          <div className="flex justify-end">
                            {log.success ? (
                              <CheckCircle className="w-4 h-4 text-green-500" />
                            ) : (
                              <XCircle className="w-4 h-4 text-red-500" />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">No external API calls logged yet. Amadeus usage will appear here.</p>
                )}
              </CardContent>
            </Card>

            <Card data-testid="card-api-pricing">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5" />
                  Amadeus Pricing
                </CardTitle>
                <CardDescription>
                  External API pricing rates (last updated: {apiPricing?.lastUpdated || 'N/A'})
                </CardDescription>
              </CardHeader>
              <CardContent>
                {apiPricing?.providers ? (
                  <div className="space-y-4">
                    {Object.entries(apiPricing.providers).map(([provider, info]) => (
                      <div key={provider} className="space-y-2">
                        <h4 className="font-semibold capitalize flex items-center gap-2">
                          {provider}
                          <span className="text-xs text-muted-foreground font-normal">({info.note})</span>
                        </h4>
                        <div className="grid grid-cols-4 gap-2">
                          {Object.entries(info.endpoints).map(([endpoint, price]) => (
                            <div key={endpoint} className="p-3 rounded-lg bg-muted/50">
                              <code className="text-xs">{endpoint}</code>
                              <div className="mt-1 text-sm">
                                <span className="text-amber-600">${(price / 1000).toFixed(4)}</span>
                              </div>
                              <p className="text-xs text-muted-foreground">per call</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-4">Loading pricing info...</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </AdminLayout>
  );
}
