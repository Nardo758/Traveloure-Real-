/**
 * The Details view for a live Viator item: the same DetailsView the gem and service use, with the
 * existing transportFact row fed by the shared v2 logistics envelope.
 */
import { DetailsView } from "./DetailsView";
import { transportFact } from "@/lib/details";
import { formatTransportProvision } from "@/lib/service-good-to-know";
import type { ContentLogisticsEnvelope } from "@shared/content-logistics";

export interface ViatorDetailsItem {
  productCode: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  productUrl: string | null;
  city?: string | null;
  transport: ContentLogisticsEnvelope["transport"];
}

export function ViatorDetails({ item, open = true, onClose }: { item: ViatorDetailsItem; open?: boolean; onClose?: () => void }) {
  const transport = transportFact(
    {
      transportProvision:
        item.transport.provided === "yes" ? "pickup_included" : item.transport.provided === "no" ? "meet_at_point" : null,
      pickupAddress: item.transport.pickupPoint,
    },
    formatTransportProvision,
  );
  const facts = transport ? [{ label: "Transport", value: transport.value, source: transport.note }] : null;
  const photos = item.imageUrl ? [{ url: item.imageUrl, creditRequired: false }] : [];
  return (
    <DetailsView
      open={open}
      onClose={onClose ?? (() => {})}
      title={item.title}
      type="Activity"
      city={item.city ?? "Kyoto"}
      host="Viator"
      text={item.description}
      photos={photos}
      facts={facts}
      actions={
        item.productUrl
          ? {
              officialSite: (
                <a
                  href={item.productUrl}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  className="inline-flex h-9 items-center rounded-lg border px-4 text-[13px] font-medium"
                  data-testid={`viator-details-link-${item.productCode}`}
                >
                  View on Viator
                </a>
              ),
            }
          : {}
      }
      menuKeysOverride={["officialSite"]}
    />
  );
}
