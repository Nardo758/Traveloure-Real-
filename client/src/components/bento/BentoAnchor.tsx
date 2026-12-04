import { Link } from "wouter";
import { TITLE_FONT as FRAUNCES } from "@/lib/title-font";
import { earnerProfilePath } from "@/lib/earner-address";

const LOCAL_TEST_COVER =
  "https://upload.wikimedia.org/wikipedia/commons/thumb/2/25/Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg/960px-Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg";

export interface AnchorExpert {
  id?: string | number;
  firstName?: string | null;
  lastName?: string | null;
  bio?: string | null;
  profileImageUrl?: string | null;
  handle?: string | null;
  price?: number | string | null;
  role?: string | null;
}

/** The 2x2 lead. LOCAL TEST cover until the expert/ready-made photo is wired. */
export function BentoAnchor({
  area,
  expert,
  packageItem,
  recruit = false,
  recruitPhoto = null,
}: {
  area: string;
  expert?: AnchorExpert | null;
  packageItem?: { title?: string | null; imageUrl?: string | null; price?: number | string | null; nights?: number | null } | null;
  recruit?: boolean;
  recruitPhoto?: string | null;
}) {
  const firstName = expert?.firstName?.trim() || "your local";
  const fullName = `${expert?.firstName ?? ""} ${expert?.lastName ?? ""}`.trim();
  const image = expert?.profileImageUrl || recruitPhoto || packageItem?.imageUrl || LOCAL_TEST_COVER;
  const price = expert?.price ?? packageItem?.price ?? null;
  const isExpert = Boolean(expert);
  const title = isExpert ? `${area}, the way ${firstName} walks it` : (packageItem?.title ?? area);
  const desc = (expert?.bio ?? "").toString().trim();

  return (
    <article
      className="relative col-span-2 row-span-2 flex min-h-[360px] flex-col justify-end overflow-hidden rounded-[16px] p-5 text-white"
      data-testid="bento-anchor"
    >
      <img src={image} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
      <div className="relative z-10">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">
          {recruit ? "NEIGHBOURHOOD LEAD · OPEN" : isExpert ? "NEIGHBOURHOOD LEAD · LOCAL EXPERT" : `READY-MADE · ${packageItem?.nights ?? 0} DAYS`}
        </div>
        <h4 className="mt-1 text-[28px] font-semibold leading-tight" style={{ fontFamily: FRAUNCES }}>
          {title}
        </h4>
        {desc ? <p className="mt-2 line-clamp-2 max-w-[44ch] text-[13px] leading-snug text-white/85">{desc}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {isExpert ? (
            <>
              <Link href={earnerProfilePath(expert as any) ?? "/experts"} className="rounded-md px-3.5 py-2 text-[12px] font-bold" style={{ background: "var(--earn-coral-ink)" }}>
                Plan with {firstName}{price != null && String(price).trim() ? ` · from $${price}` : ""}
              </Link>
              <Link href={earnerProfilePath(expert as any) ?? "/experts"} className="rounded-md border border-white/40 px-3.5 py-2 text-[12px] font-semibold text-white/90">
                View profile
              </Link>
            </>
          ) : (
            <button type="button" className="rounded-md px-3.5 py-2 text-[12px] font-bold" style={{ background: "var(--earn-coral-ink)" }}>
              Get this trip
            </button>
          )}
        </div>
        {fullName ? <span className="sr-only">{fullName}</span> : null}
      </div>
    </article>
  );
}
