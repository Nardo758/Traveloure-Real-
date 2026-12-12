import {
  CalendarDays,
  Camera,
  Coffee,
  ConciergeBell,
  Footprints,
  Landmark,
  MapPin,
  Mountain,
  Music,
  ShoppingBag,
  TrainFront,
  Trees,
  UserRound,
  Utensils,
  BedDouble,
  Waves,
  Wine,
  type LucideIcon,
} from "lucide-react";
import { themeIcon } from "@/lib/theme-icons";

/**
 * The item's OWN type decides its glyph. The order is kind, then place type, then MapPin.
 * Never read a theme, an occasion, a collection or an area here: the restaurant-under-a-temple
 * theme bug came from exactly that.
 */
export function itemTypeIcon(input: {
  kind?: string | null;
  type?: string | null;
  category?: string | null;
  placeType?: string | null;
  itemType?: string | null;
  name?: string | null;
  title?: string | null;
  contentType?: string | null;
  theme?: string | null;
  themeSlug?: string | null;
} | null | undefined): LucideIcon {
  const kind = String(input?.kind ?? "").trim().toLowerCase();
  if (kind === "event") return CalendarDays;
  if (kind === "service") return ConciergeBell;
  if (kind === "expert") return UserRound;
  if (kind === "hotel" || kind === "stay" || kind === "ryokan" || kind === "lodging") return BedDouble;

  const type = [input?.type, input?.category, input?.placeType, input?.itemType]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (/restaurant|dining|food/.test(type)) return Utensils;
  if (/cafe|tea room|bakery/.test(type)) return Coffee;
  if (/bar|izakaya|nightlife/.test(type)) return Wine;
  if (/temple|shrine/.test(type)) return Landmark;
  if (/museum|gallery/.test(type)) return Landmark;
  if (/park|garden/.test(type)) return Trees;
  if (/shop|market|shopping/.test(type)) return ShoppingBag;
  if (/photo spot|viewpoint/.test(type)) return Camera;
  if (/nature|hike|mountain/.test(type)) return Mountain;
  if (/onsen|spa|bath/.test(type)) return Waves;
  if (/station|transport/.test(type)) return TrainFront;
  if (/tour|walk|activity/.test(type)) return Footprints;
  if (/theater|music|show/.test(type)) return Music;
  const name = [input?.name, input?.title, input?.contentType]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (/temple|shrine/.test(name)) return Landmark;
  if (/restaurant|dining|ryori|kaiseki|soba|ramen|sushi/.test(name)) return Utensils;
  if (/cafe|tea room|bakery/.test(name)) return Coffee;
  if (/bar|izakaya/.test(name)) return Wine;
  if (/onsen|spa|bath/.test(name)) return Waves;
  if (/city_event|event/.test(name)) return CalendarDays;
  if (/attraction|experience/.test(type)) return Footprints;
  return themeIcon(input?.theme ?? input?.themeSlug ?? "") ?? MapPin;
}
