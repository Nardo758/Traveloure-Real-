/**
 * The Details map block (owner ruling, Dec 10 2026): a 120px, pins-only map under "Location and getting there".
 *
 * Copied from the boards, reused where the app already has it:
 *   · the block is the board's: 120px tall, 10px radius, the park-green field #E6EBDF
 *   · the pins are the EXISTING planning renderer's (SceneMapLeaflet -> sceneMarkers), the one the versions panel
 *     draws, so a pin looks the same here as on the plan. No new map library, no Google tiles or photos.
 *   · `tiles={false}`: this block makes NO request at all. It is pins on a field, exactly as the board draws it.
 *
 * It renders NOTHING when the item holds no coordinates (no frame, no placeholder). A gem gets the same block as an
 * event: no address, no map link, no "open in Maps" anywhere.
 *
 * The renderer is loaded ON THE CLIENT ONLY. Leaflet reads `window` and imports its own stylesheet, so a static import
 * would drag both into every server render of the view (and break the render tests); the dynamic import keeps it out
 * and costs one frame on open.
 */
import { useEffect, useState, type ComponentType } from "react";
import { detailsMapScene, type DetailsMapPoint } from "@/lib/details-map";

type LeafletRenderer = ComponentType<{
  scene: NonNullable<ReturnType<typeof detailsMapScene>>;
  center: { lat: number; lng: number };
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSelectBrowse: (id: string) => void;
  r3?: boolean;
  tiles?: boolean;
}>;

export function DetailsMap({
  item,
  earlierStop = null,
  testId = "details-map",
}: {
  /** The item's own stored point, or null (then nothing is drawn). */
  item: DetailsMapPoint | null;
  /** An earlier, located stop of the plan this item sits in: pin 1, with the item as pin 2. */
  earlierStop?: DetailsMapPoint | null;
  testId?: string;
}) {
  const scene = detailsMapScene({ item, earlierStop });
  const [Renderer, setRenderer] = useState<LeafletRenderer | null>(null);
  useEffect(() => {
    let alive = true;
    void import("@/components/plancard/map/SceneMapLeaflet").then((m) => {
      if (alive) setRenderer(() => m.SceneMapLeaflet as unknown as LeafletRenderer);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (!scene || scene.pins.length === 0) return null;
  const center = scene.pins[scene.pins.length - 1];
  return (
    <div
      className="relative mt-1.5 h-[120px] overflow-hidden rounded-[10px] bg-[#E6EBDF]"
      data-testid={testId}
      role="img"
      aria-label="Map"
    >
      {Renderer ? (
        <Renderer
          scene={scene}
          center={{ lat: center.lat, lng: center.lng }}
          selectedId={null}
          onSelect={() => {}}
          onSelectBrowse={() => {}}
          tiles={false}
          // `r3` framing fits the block's own pins with a margin and drops Leaflet's "Leaflet |" prefix, so the one
          // attribution line is the ODbL line the boards show.
          r3
        />
      ) : null}
      {/* ODbL is required wherever a map renders (CLAUDE.md ruling 20/22): drawn over the field, never omitted. */}
      <span className="pointer-events-none absolute bottom-0.5 right-1.5 text-[9px] text-[#4b5a4b]">
        {"\u00A9"} OpenStreetMap contributors
      </span>
    </div>
  );
}
