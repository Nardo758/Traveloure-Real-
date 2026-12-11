/**
 * The pins for a plain-language search, as filtered. Our OSM tiles and our own pins only: an event sits at
 * its venue, and everything else is counted at its area's center (the feed holds no exact point for a place).
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { escapeHtml } from "@/lib/map-scene";
import type { PlainPin } from "@/lib/plain-search";

const VIOLET = "#6d28d9";

function pinIcon(pin: PlainPin): L.DivIcon {
  const size = pin.kind === "area" ? 26 : 16;
  const body =
    pin.kind === "area"
      ? `width:${size}px;height:${size}px;border-radius:50%;background:${VIOLET};color:#fff;font:700 12px/26px system-ui,sans-serif;text-align:center;border:2px solid #fff;box-sizing:border-box;line-height:22px;box-shadow:0 0 0 1px ${VIOLET};`
      : `width:${size}px;height:${size}px;border-radius:50%;background:#fff;border:4px solid ${VIOLET};box-sizing:border-box;`;
  return L.divIcon({
    className: "",
    html: `<div data-testid="pls-pin" data-kind="${pin.kind}" title="${escapeHtml(pin.label)}" style="${body}">${pin.kind === "area" ? pin.count : ""}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function captureMode(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("capture") === "1";
}

function FitPins({ pins }: { pins: readonly PlainPin[] }) {
  const map = useMap();
  const key = pins.map((p) => `${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    map.attributionControl?.setPrefix(false);
    if (pins.length === 0) return;
    if (pins.length === 1) map.setView([pins[0].lat, pins[0].lng], 14, { animate: false });
    else map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])), { padding: [32, 32], maxZoom: 15, animate: false });
    // `key` is the pins' own positions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

export default function PlainPinsMap({ pins }: { pins: readonly PlainPin[] }) {
  const { data: tiles } = useQuery<{ url: string; attribution: string }>({ queryKey: ["/api/maps/tiles"], staleTime: Infinity });
  const first = pins[0];
  return (
    <MapContainer
      center={first ? [first.lat, first.lng] : [20, 0]}
      zoom={first ? 13 : 2}
      style={{ width: "100%", height: "100%" }}
      scrollWheelZoom={false}
      fadeAnimation={!captureMode()}
      zoomAnimation={!captureMode()}
      markerZoomAnimation={!captureMode()}
    >
      <TileLayer url={tiles?.url ?? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"} attribution={tiles?.attribution ?? "\u00A9 OpenStreetMap contributors"} />
      <FitPins pins={pins} />
      {pins.map((pin) => (
        <Marker key={pin.key} position={[pin.lat, pin.lng]} icon={pinIcon(pin)} title={pin.label} keyboard={false} />
      ))}
    </MapContainer>
  );
}
