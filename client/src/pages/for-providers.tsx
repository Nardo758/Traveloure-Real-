/**
 * /for-providers — the provider outreach landing page (ledger `2026-12-01-for-providers-landing`).
 *
 * A PUBLIC page, mounted in the same `Layout` chrome as /about and /providers. It is deliberately NOT /providers: that
 * route is `ProvidersDirectoryPage`, the directory of provider businesses, and it is untouched.
 *
 * The page states CONTENT only — the chrome, the cream ground, the width token and the type scale all come from
 * `PageLayout` (the company/footer page layout). Its copy lives in `lib/for-providers-copy.ts`, where a unit test pins
 * the wording and the copy rules (no fee claim, no fee number, no city, no "AI"/"bot"/"verified"/"founding"/"coming
 * soon").
 */
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { SEOHead } from "@/components/seo-head";
import { PAGE_ACTION, PageLayout, PageSection } from "@/components/company/company-page";
import {
  FOR_PROVIDERS_APPLY_HREF,
  FOR_PROVIDERS_BOTTOM_HEADING,
  FOR_PROVIDERS_CTA,
  FOR_PROVIDERS_CURRENCY_NOTE,
  FOR_PROVIDERS_DIRECT_HEADING,
  FOR_PROVIDERS_DIRECT_INTRO,
  FOR_PROVIDERS_EYEBROW,
  FOR_PROVIDERS_REACH_BODY,
  FOR_PROVIDERS_REACH_HEADING,
  FOR_PROVIDERS_SUBHEAD,
  FOR_PROVIDERS_TITLE,
  FOR_PROVIDERS_TOOLS,
} from "@/lib/for-providers-copy";

function ProviderCta({ testId }: { testId: string }) {
  return (
    <Link href={FOR_PROVIDERS_APPLY_HREF} className="inline-flex" data-testid={testId}>
      <Button className={PAGE_ACTION.primary} data-testid={`${testId}-button`}>
        {FOR_PROVIDERS_CTA}
      </Button>
    </Link>
  );
}

export default function ForProvidersPage() {
  return (
    <>
      <SEOHead title="For service providers" description={FOR_PROVIDERS_SUBHEAD} url="/for-providers" />
      <PageLayout
        testId="page-for-providers"
        titleTestId="for-providers-title"
        eyebrow={FOR_PROVIDERS_EYEBROW}
        title={FOR_PROVIDERS_TITLE}
        lead={<p data-testid="for-providers-subhead">{FOR_PROVIDERS_SUBHEAD}</p>}
        actions={<ProviderCta testId="for-providers-cta-top" />}
      >
        <PageSection title={FOR_PROVIDERS_DIRECT_HEADING} testId="for-providers-section-direct">
          <p data-testid="for-providers-direct-intro">{FOR_PROVIDERS_DIRECT_INTRO}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="for-providers-tools">
            {FOR_PROVIDERS_TOOLS.map((tool) => (
              <article
                key={tool.key}
                className="rounded-xl border p-4"
                style={{ backgroundColor: "var(--earn-card)", borderColor: "var(--earn-border)" }}
                data-testid={`for-providers-tool-${tool.key}`}
              >
                <h3 className="text-[16px] font-semibold" style={{ color: "var(--earn-navy)" }}>
                  {tool.title}
                </h3>
                <p className="mt-1.5 text-[13.5px] leading-relaxed" style={{ color: "var(--earn-ink)" }}>
                  {tool.body}
                </p>
              </article>
            ))}
          </div>
          <p className="text-[13px]" style={{ color: "var(--earn-muted)" }} data-testid="for-providers-currency">
            {FOR_PROVIDERS_CURRENCY_NOTE}
          </p>
        </PageSection>

        <PageSection title={FOR_PROVIDERS_REACH_HEADING} testId="for-providers-section-travelers">
          <p data-testid="for-providers-reach-body">{FOR_PROVIDERS_REACH_BODY}</p>
        </PageSection>

        <section
          className="rounded-xl border p-6 text-center"
          style={{ backgroundColor: "var(--earn-card)", borderColor: "var(--earn-border)" }}
          data-testid="for-providers-bottom-cta"
        >
          <h2 className="text-[26px] font-semibold leading-snug" style={{ color: "var(--earn-navy)" }}>
            {FOR_PROVIDERS_BOTTOM_HEADING}
          </h2>
          <div className="mt-5 flex justify-center">
            <ProviderCta testId="for-providers-cta-bottom" />
          </div>
        </section>
      </PageLayout>
    </>
  );
}
