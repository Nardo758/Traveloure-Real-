/**
 * V31 part 2a - the Details view for a vendor-service listing, drawn through the same DetailsView the gem uses.
 * No new data path: every field below is the one the card already carries, and the fee/booking rail is untouched.
 */
import { useState, type ReactNode } from "react";
import { DetailsView } from "./DetailsView";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { buildSaveItem } from "@/lib/saved-items";
import { SaveToggle } from "@/components/SaveToggle";
import { PlanActions } from "@/components/plan/PlanActions";
import type { DetailsActionKey } from "@/lib/details";

const BOOK_BTN_STYLE = { backgroundColor: "var(--earn-ink, #1F2937)", color: "#fff" } as const;
const ADD_BTN_STYLE = { backgroundColor: "var(--earn-ink, #1F2937)", color: "#fff" } as const;

export function ServiceDetails({
  service,
  city,
  open = true,
  scheduledDate,
  onAdd,
  onClose,
}: {
  service: any;
  city: string;
  open?: boolean;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  if (!service) return null;

  const externalUrl: string | null = service.vendorBookingLink || service.vendorWebsite || null;
  const photo = service.serviceImage || service.vendorPhoto || null;
  const photos = photo ? [{ url: String(photo), creditRequired: false }] : [];
  const typeLabel = service.categoryName || service.serviceType || "Service";
  const saveItem = buildSaveItem({
    contentType: "service",
    contentId: String(service.id),
    name: service.serviceName,
    image: photo ? String(photo) : null,
    city,
  });

  const actions: Partial<Record<DetailsActionKey, ReactNode>> = {
    add: (
      <button
        type="button"
        data-testid={`btn-svc-details-add-${service.id}`}
        className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white"
        style={ADD_BTN_STYLE}
        onClick={() =>
          onAdd?.({
            title: service.serviceName,
            description: service.shortDescription,
            city,
            type: "service",
            scheduledDate: scheduledDate ?? null,
            sourceContentId: String(service.id),
          })
        }
      >
        {PLAN_ACTIONS_COPY.saveToPlan}
      </button>
    ),
    book: (
      <PlanActions
        site="bento"
        city={city}
        order={["book"]}
        book={{
          variant: "availability",
          href: `/services/${service.id}`,
          testId: `btn-svc-details-book-${service.id}`,
          className: "h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium",
          style: { borderColor: "var(--earn-border, #DAD9D1)" },
        }}
      />
    ),
    save: saveItem ? (
      <SaveToggle
        item={saveItem}
        showLabel
        testId={`btn-svc-details-save-${service.id}`}
        className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px]"
      />
    ) : null,
    share: (
      <button
        type="button"
        data-testid={`btn-svc-details-share-${service.id}`}
        className="h-9 whitespace-nowrap rounded-lg border px-4 text-[13px] font-medium"
        style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
        onClick={() => {
          const url = `${window.location.origin}/services/${service.id}`;
          if (typeof navigator !== "undefined" && "share" in navigator) {
            void ((navigator as any)).share({ title: service.serviceName, url }).catch(() => {});
          } else if (typeof navigator !== "undefined" && (navigator as any).clipboard) {
            void (navigator as any).clipboard.writeText(url).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }).catch(() => {});
          }
        }}
      >
        {copied ? "Link copied" : "Share"}
      </button>
    ),
    ...(externalUrl
      ? {
          officialSite: (
            <a
              href={String(externalUrl)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`btn-svc-details-official-${service.id}`}
              className="block h-9 w-full whitespace-nowrap rounded-lg border px-4 text-left text-[13px] font-medium leading-9"
              style={{ borderColor: "var(--earn-border, #DAD9D1)" }}
            >
              Official site
            </a>
          ),
        }
      : {}),
  };

  return (
    <DetailsView
      open={open}
      onClose={onClose}
      title={service.serviceName}
      type={typeLabel}
      neighbourhood={service.neighborhoodName ?? null}
      city={service.city ?? city}
      text={service.shortDescription ?? service.description ?? null}
      photos={photos}
      actions={actions}
    />
  );
}
