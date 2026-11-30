/** Capture-only page: a Viator item's Details view with its mapped transportFact row. */
import { SEOHead } from "@/components/seo-head";
import { ViatorDetails, type ViatorDetailsItem } from "@/components/details/ViatorDetails";

export const PICKUP_OFFERED: ViatorDetailsItem = {
  productCode: "PICKUP-OFFERED",
  title: "Kyoto pickup tour with a local host",
  description: "A hosted Kyoto day, collected from Kyoto Station.",
  imageUrl: "/images/landing/hero-kyoto-temple.jpg",
  productUrl: "https://www.viator.com/tours/Kyoto/example/d332-PICKUP",
  city: "Kyoto",
  transport: { provided: "yes", pickupPoint: "Kyoto Station, Karasuma exit", dropOffPoint: null },
};

export default function CaptureViatorDetails() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <SEOHead title="Viator details — capture" noindex />
      <ViatorDetails item={PICKUP_OFFERED} />
    </div>
  );
}
