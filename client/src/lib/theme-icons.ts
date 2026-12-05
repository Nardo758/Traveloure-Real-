/**
 * E1-E3 (design pass 2026-12-05): ONE theme-slug icon map.
 *
 * This is the map the ready-made surfaces already used (`READY_MADE_THEME_ICONS` in
 * pages/discover.tsx), moved here so the discover Theme chips and the ready-made chips draw the
 * same glyph for the same theme. Icons are presentational metadata only; labels always come from
 * the shared theme vocabulary. A theme with no mapping renders its label alone.
 */
import {
  Award,
  Briefcase,
  Building2,
  Cake,
  Camera,
  Car,
  Compass,
  Flower2,
  Gem,
  Heart,
  Landmark,
  Mountain,
  Music,
  PartyPopper,
  ShoppingBag,
  Sparkles,
  Umbrella,
  Users,
  UtensilsCrossed,
} from "lucide-react";

export const THEME_ICONS: Record<string, typeof Award> = {
  hiking_itinerary: Mountain,
  road_trip_itinerary: Car,
  city_itinerary: Building2,
  food_culture_itinerary: UtensilsCrossed,
  birthday_plan: Cake,
  wedding_plan: Heart,
  proposal_plan: Gem,
  corporate_retreat_plan: Briefcase,
  adventure_outdoors: Compass,
  romance_honeymoon: Heart,
  family_trip: Users,
  wellness_retreat: Flower2,
  photography_tour: Camera,
  nightlife_entertainment: Music,
  cultural_heritage: Landmark,
  beach_island: Umbrella,
  festival_seasonal: PartyPopper,
  shopping_style: ShoppingBag,
  custom: Sparkles,
};

/** The icon for a theme slug, or null so the chip can render its label alone. */
export function themeIcon(slug: string): typeof Award | null {
  return THEME_ICONS[slug] ?? null;
}
