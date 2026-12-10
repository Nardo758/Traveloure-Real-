import { CityFeedShell } from "@/components/city-feed-shell";

/**
 * BrowseShell - the browse surfaces' one chrome chooser. A signed-in traveler gets the
 * CityFeedShell (V24 bar, payment band, Trip Strip) and a guest gets the public Layout.
 * The choice lives in CityFeedShell so there is exactly one implementation.
 */
export function BrowseShell({ children }: { children: React.ReactNode }) {
  return <CityFeedShell>{children}</CityFeedShell>;
}
