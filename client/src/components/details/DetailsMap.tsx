/**
 * The Details map block (owner ruling, Dec 10 2026): a street map with pins, under "Location and getting there".
 *
 * The street layer is the SAME base tile layer the plan maps draw: `SceneMapLeaflet`'s TileLayer, fed by
 * `/api/maps/tiles` (`MAP_FALLBACK_TILE_URL` when configured, otherwise public OpenStreetMap), with its ODbL
 * attribution. It is never Google: this block mounts the Leaflet renderer explicitly, so a Google browser key changes
 * nothing here, and there is no Google tile, photo or route line anywhere in it.
 *
 * The pins are the existing planning renderer's (`sceneMarkers`), so a pin looks the same here as on the plan. One pin
 * for the item; two when the caller knows an earlier located plan stop, and the framing fits both with padding.
 * It renders NOTHING when the item holds no coordinates (no frame, no placeholder). A gem gets the same block as an
 * event with no address and no map link.
 *
 * `tiles` stays a prop so a test or a capture can turn the layer off: no request, no network. The suite never mounts the
 * renderer (it is loaded on the client only), so the default costs a test nothing.
 */
import React, { useEffect, useState, type ComponentType } from "react";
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
  tiles = true,
}: {
  /** The item's own stored point, or null (then nothing is drawn). */
  item: DetailsMapPoint | null;
  /** An earlier, located stop of the plan this item sits in: pin 1, with the item as pin 2. */
  earlierStop?: DetailsMapPoint | null;
  testId?: string;
  /** On by default (the plan maps' street layer). A test passes false: no tile request at all. */
  tiles?: boolean;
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
      className="relative mt-1.5 h-[180px] overflow-hidden rounded-[10px] bg-[#E6EBDF] md:h-[220px]"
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
          tiles={tiles}
          // `r3` re-measures the canvas and FITS the block's pins with padding (48px each side) whenever there are two,
          // and drops Leaflet's "Leaflet |" prefix so the one attribution line is the ODbL line the boards show.
          r3
        />
      ) : null}
    </div>
  );
}
