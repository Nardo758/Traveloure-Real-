/**
 * The no-plan page's map (board-landing-v2): one pin per city on our OpenStreetMap tiles, zoomed out to hold them
 * all. Pins only. The coordinates are our own city coordinates and no other map data is read.
 * A filled pin is an open city, a hollow pin is a waitlist city. Tapping a pin does what tapping its chip does.
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { escapeHtml } from "@/lib/map-scene";
import { cityPinStyle, noPlanPins, type NoPlanCity } from "@/lib/r3-landing";

const INK = "#1A1A18";

function cityIcon(city: NoPlanCity, selected: boolean): L.DivIcon {
  const hollow = cityPinStyle(city).hollow;
  const dot = hollow
    ? `flex:0 0 14px;width:14px;height:14px;border-radius:50%;background:#fff;border:2px solid ${INK};box-sizing:border-box;`
    : `flex:0 0 14px;width:14px;height:14px;border-radius:50%;background:${INK};border:2px solid #fff;box-sizing:border-box;box-shadow:0 0 0 1px ${INK};`;
  const label = `font:600 12px/1.2 system-ui,sans-serif;color:${INK};background:rgba(255,255,255,0.92);border-radius:4px;padding:1px 5px;white-space:nowrap;${selected ? `outline:2px solid ${INK};` : ""}`;
  return L.divIcon({
    className: "",
    html: `<div data-testid="r3-city-pin" data-city="${escapeHtml(city.slug)}" data-open="${city.open ? "true" : "false"}" data-hollow="${hollow ? "true" : "false"}" style="display:flex;align-items:center;gap:5px;width:max-content;min-height:44px;cursor:pointer;"><span style="${dot}"></span><span style="${label}">${escapeHtml(city.name)}</span></div>`,
    iconSize: [14, 44],
    iconAnchor: [7, 22],
  });
}

function captureMode(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("capture") === "1";
}

function FitCities({ points }: { points: ReadonlyArray<{ lat: number; lng: number }> }) {
  const map = useMap();
  useEffect(() => {
    map.attributionControl?.setPrefix(false);
    if (points.length === 0) return;
    const fit = () => {
      map.invalidateSize();
      if (points.length === 1) map.setView([points[0].lat, points[0].lng], 4, { animate: false });
      else map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [48, 48], maxZoom: 5, animate: false });
    };
    fit();
    const t = setTimeout(fit, 120);
    return () => clearTimeout(t);
  }, [map, points]);
  return null;
}

export default function CityPinsMap({
  cities,
  selectedSlug,
  onPick,
}: {
  cities: readonly NoPlanCity[];
  selectedSlug: string | null;
  onPick: (city: NoPlanCity) => void;
}) {
  const { data: tiles } = useQuery<{ url: string; attribution: string }>({ queryKey: ["/api/maps/tiles"], staleTime: Infinity });
  const pins = noPlanPins(cities);
  const points = pins.map((c) => c.point);
  return (
    <MapContainer
      center={points[0] ? [points[0].lat, points[0].lng] : [20, 0]}
      zoom={2}
      minZoom={0}
      style={{ width: "100%", height: "100%" }}
      scrollWheelZoom={false}
      worldCopyJump
      fadeAnimation={!captureMode()}
      zoomAnimation={!captureMode()}
      markerZoomAnimation={!captureMode()}
    >
      <TileLayer url={tiles?.url ?? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"} attribution={tiles?.attribution ?? "\u00A9 OpenStreetMap contributors"} />
      <FitCities points={points} />
      {pins.map((city) => (
        <Marker
          key={city.slug}
          position={[city.point.lat, city.point.lng]}
          icon={cityIcon(city, city.slug === selectedSlug)}
          title={city.name}
          keyboard
          eventHandlers={{ click: () => onPick(city), keypress: (e) => { if ((e.originalEvent as KeyboardEvent).key === "Enter") onPick(city); } }}
        />
      ))}
    </MapContainer>
  );
}
