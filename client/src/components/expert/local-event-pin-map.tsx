/**
 * The hand-placed pin for a local event (ruling Q2): a click drops the pin, a drag moves it.
 *
 * The street layer is the plan maps' own: `/api/maps/tiles` when configured, otherwise public OpenStreetMap, with the
 * ODbL attribution. It is never Google: there is no Google tile, photo, geocode or place lookup in this file, and the
 * point is exactly where the expert put it.
 *
 * `tiles={false}` draws the pin on a plain ground and makes no request at all (captures and tests).
 */
import { useQuery } from "@tanstack/react-query";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useEffect } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { PIN_STYLE } from "@/lib/map-scene";

export interface PinPoint { lat: number; lng: number }

const pinIcon = L.divIcon({
  className: "",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  html: `<div data-testid="event-pin-marker" style="width:28px;height:28px;border-radius:9999px;background:${PIN_STYLE.plan.fill};border:3px solid ${PIN_STYLE.plan.ring};box-shadow:0 1px 4px rgba(0,0,0,.35)"></div>`,
});

const round = (n: number) => Math.round(n * 1e6) / 1e6;

function ClickToPlace({ onChange }: { onChange: (p: PinPoint) => void }) {
  useMapEvents({ click: (e) => onChange({ lat: round(e.latlng.lat), lng: round(e.latlng.lng) }) });
  return null;
}

/** A change of city moves the view to that city; a pin already placed is left where it is. */
function Recenter({ center }: { center: PinPoint }) {
  const map = useMap();
  useEffect(() => {
    map.setView([center.lat, center.lng], map.getZoom(), { animate: false });
  }, [center.lat, center.lng, map]);
  return null;
}

export function LocalEventPinMap({
  center,
  pin,
  onChange,
  tiles = true,
}: {
  center: PinPoint;
  pin: PinPoint | null;
  onChange: (p: PinPoint) => void;
  tiles?: boolean;
}) {
  const { data: tilesConfig } = useQuery<{ url: string; attribution: string }>({
    queryKey: ["/api/maps/tiles"],
    staleTime: Infinity,
    enabled: tiles,
  });
  const view = pin ?? center;
  return (
    <MapContainer
      center={[view.lat, view.lng]}
      zoom={pin ? 15 : 12}
      style={{ width: "100%", height: "100%", background: tiles ? undefined : "#E6EBDF", cursor: "crosshair" }}
      scrollWheelZoom={false}
      zoomControl={tiles}
      // The form draws the ODbL credit itself, in full, so it is never cut short by the control.
      attributionControl={false}
      fadeAnimation={false}
      zoomAnimation={false}
      markerZoomAnimation={false}
    >
      {tiles ? (
        <TileLayer
          url={tilesConfig?.url ?? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"}
        />
      ) : null}
      {pin ? null : <Recenter center={center} />}
      <ClickToPlace onChange={onChange} />
      {pin ? (
        <Marker
          position={[pin.lat, pin.lng]}
          icon={pinIcon}
          draggable
          eventHandlers={{
            dragend: (e) => {
              const at = (e.target as L.Marker).getLatLng();
              onChange({ lat: round(at.lat), lng: round(at.lng) });
            },
          }}
        />
      ) : null}
    </MapContainer>
  );
}
