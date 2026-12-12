/**
 * Admin: venue "what's on" pages (board-venue-whats-on, approved Dec 11 2026; migration 487).
 *
 * `event_venues` is born empty and a venue exists only once a person creates it here (the board's question 1, settled
 * as "created by hand in admin only"; server/services/event-venues.service.ts says so at the top). Until this screen
 * existed the table stayed empty and every built venue page was dark, so this is the write half of a rail whose read
 * half, routes and schema already shipped.
 *
 * Every rule is the server's and is never restated here: the cities are `venueCity` over `OPERATING_MARKETS` (so the
 * list cannot drift from what the routes accept), a live venue's slug is fixed by Q8 and the field says so rather than
 * offering an edit the server will refuse, and a refusal is shown in the server's own words (`VENUE_COPY`, via
 * `parseApiErrorMessage`). `coord_source` is not offered: a point entered here is `admin`, which the service stamps.
 *
 * Section 13: an absent field reads as "None" and a venue with no point says so. Nothing is zero-filled, and a slug
 * is never guessed on the client: left empty, the server makes one from the name.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AdminLayout } from "@/components/admin-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { parseApiErrorMessage } from "@/lib/api-error";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import { EVENT_VENUE_STATUSES, VENUE_COPY, venueCity, type EventVenueStatus } from "@shared/event-venues";

export const ADMIN_VENUES_URL = "/api/admin/venues";
const ADMIN_NEIGHBORHOODS_URL = "/api/admin/neighborhoods";

/** The cities a venue page may be in, read from the one authority rather than listed again here. */
const VENUE_CITIES = OPERATING_MARKETS
  .map((m) => venueCity(m.marketKey))
  .filter((c): c is NonNullable<ReturnType<typeof venueCity>> => c !== null);

interface AdminVenue {
  id: string;
  cityKey: string;
  city: string;
  slug: string;
  name: string;
  neighbourhoodId: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  placeId: string | null;
  officialUrl: string | null;
  status: string;
  path: string;
  linkedEvents: number;
}

interface AdminNeighborhood {
  id: string;
  city: string;
  name: string;
}

/** What the form holds. Every value is a string so an empty box is distinguishable from a zero. */
interface VenueFormState {
  name: string;
  slug: string;
  neighbourhoodId: string;
  address: string;
  lat: string;
  lng: string;
  placeId: string;
  officialUrl: string;
  status: EventVenueStatus;
}

const EMPTY_FORM: VenueFormState = {
  name: "", slug: "", neighbourhoodId: "", address: "", lat: "", lng: "", placeId: "", officialUrl: "", status: "live",
};

const formOf = (v: AdminVenue): VenueFormState => ({
  name: v.name,
  slug: v.slug,
  neighbourhoodId: v.neighbourhoodId ?? "",
  address: v.address ?? "",
  lat: v.lat == null ? "" : String(v.lat),
  lng: v.lng == null ? "" : String(v.lng),
  placeId: v.placeId ?? "",
  officialUrl: v.officialUrl ?? "",
  status: v.status === "hidden" ? "hidden" : "live",
});

const text = (value: string): string | null => (value.trim() === "" ? null : value.trim());

/** A blank box is no coordinate; anything that is not a number is reported here rather than sent as one. */
function coord(value: string): { ok: true; value: number | null } | { ok: false } {
  if (value.trim() === "") return { ok: true, value: null };
  const n = Number(value.trim());
  return Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
}

function useNeighborhoods(city: string | null) {
  return useQuery<AdminNeighborhood[]>({
    queryKey: [ADMIN_NEIGHBORHOODS_URL, { city: city ?? "" }],
    enabled: !!city,
  });
}

export default function AdminVenuesPage() {
  const [cityKey, setCityKey] = useState<string>(VENUE_CITIES[0]?.cityKey ?? "");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const city = useMemo(() => VENUE_CITIES.find((c) => c.cityKey === cityKey) ?? null, [cityKey]);
  const venues = useQuery<{ venues: AdminVenue[] }>({ queryKey: [ADMIN_VENUES_URL, { city: cityKey }] });
  const neighborhoods = useNeighborhoods(city?.name ?? null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [ADMIN_VENUES_URL] });
  };

  const create = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      await apiRequest("POST", ADMIN_VENUES_URL, body);
    },
    onSuccess: () => { setError(null); refresh(); },
    onError: (err) => setError(parseApiErrorMessage(err, "The venue was not created.")),
  });

  const update = useMutation({
    mutationFn: async (input: { id: string; body: Record<string, unknown> }) => {
      await apiRequest("PATCH", `${ADMIN_VENUES_URL}/${encodeURIComponent(input.id)}`, input.body);
    },
    onSuccess: () => { setError(null); setEditing(null); refresh(); },
    onError: (err) => setError(parseApiErrorMessage(err, "The venue was not saved.")),
  });

  const rows = venues.data?.venues ?? [];

  return (
    <AdminLayout>
      <div className="mx-auto w-full max-w-[1100px] p-4 md:p-6" data-testid="admin-venues">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold text-foreground">Venues</h1>
            <p className="mt-1 max-w-[62ch] text-[13px] text-muted-foreground">
              One row per venue with a page at /venues/&lt;city&gt;/&lt;address&gt;. A venue exists only once it is
              entered here. An approved local expert's event is tied to a live venue automatically when the name
              matches and the two points are within 300 m; anything short of that is left for a person.
            </p>
          </div>
          <div>
            <Label htmlFor="venue-city-filter">City</Label>
            <select
              id="venue-city-filter"
              value={cityKey}
              onChange={(e) => { setCityKey(e.target.value); setEditing(null); setError(null); }}
              className="mt-1 block h-10 rounded-md border border-input bg-background px-2 text-sm"
              data-testid="select-venue-city-filter"
            >
              {VENUE_CITIES.map((c) => (
                <option key={c.cityKey} value={c.cityKey}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>

        {error ? <p className="mb-4 text-sm text-destructive" data-testid="text-venue-error">{error}</p> : null}

        {city ? (
          <section className="mb-8 rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 text-[15px] font-semibold text-foreground">Add a venue in {city.name}</h2>
            <VenueForm
              key={`create-${city.cityKey}`}
              initial={EMPTY_FORM}
              neighborhoods={neighborhoods.data ?? []}
              neighborhoodsLoading={neighborhoods.isLoading}
              slugFixed={false}
              submitLabel="Create venue"
              pending={create.isPending}
              testIdPrefix="venue-create"
              onSubmit={(body, invalid) => {
                if (invalid) return setError(invalid);
                create.mutate({ city: city.cityKey, ...body });
              }}
            />
            <p className="mt-3 text-[12px] text-muted-foreground">
              Leave the page address empty and it is made from the name. A point is optional, and both halves are
              needed together.
            </p>
          </section>
        ) : null}

        <h2 className="mb-3 text-[15px] font-semibold text-foreground">
          {city ? `Venues in ${city.name}` : "Venues"}
          {venues.isSuccess ? <span className="ml-2 text-[13px] font-normal text-muted-foreground" data-testid="text-venue-count">{rows.length}</span> : null}
        </h2>

        {venues.isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {venues.isError ? <p className="text-sm text-destructive">The venue list did not load.</p> : null}
        {venues.isSuccess && rows.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-[13px] text-muted-foreground" data-testid="text-venues-empty">
            No venues in this city yet. Until one is entered, no venue page in {city?.name ?? "this city"} exists.
          </p>
        ) : null}

        <ul className="space-y-3" data-testid="list-venues">
          {rows.map((v) => (
            <li key={v.id} className="rounded-xl border border-border bg-card p-4" data-testid={`venue-row-${v.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[15px] font-semibold text-foreground" data-testid={`text-venue-name-${v.id}`}>{v.name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${v.status === "live" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                      data-testid={`text-venue-status-${v.id}`}
                    >
                      {v.status === "live" ? "Live" : "Hidden"}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {v.status === "live" ? (
                      <Link href={v.path} className="underline" data-testid={`link-venue-page-${v.id}`}>{v.path}</Link>
                    ) : (
                      <span title="A hidden venue has no page." data-testid={`text-venue-path-${v.id}`}>{v.path}</span>
                    )}
                  </p>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    <span data-testid={`text-venue-events-${v.id}`}>
                      {v.linkedEvents === 0 ? "No events tied to it" : v.linkedEvents === 1 ? "1 event tied to it" : `${v.linkedEvents} events tied to it`}
                    </span>
                    {" | "}
                    <span data-testid={`text-venue-point-${v.id}`}>
                      {v.lat != null && v.lng != null ? `${v.lat}, ${v.lng}` : "No point, so no map and no automatic match"}
                    </span>
                  </p>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    Address: {v.address ?? "None"} | Place: {v.placeId ?? "None"} | Official site: {v.officialUrl ?? "None"}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => { setEditing(editing === v.id ? null : v.id); setError(null); }}
                  data-testid={`button-venue-edit-${v.id}`}
                >
                  {editing === v.id ? "Close" : "Edit"}
                </Button>
              </div>

              {editing === v.id ? (
                <div className="mt-4 border-t border-border pt-4">
                  <VenueForm
                    key={`edit-${v.id}`}
                    initial={formOf(v)}
                    neighborhoods={neighborhoods.data ?? []}
                    neighborhoodsLoading={neighborhoods.isLoading}
                    slugFixed={v.status === "live"}
                    submitLabel="Save changes"
                    pending={update.isPending}
                    testIdPrefix={`venue-edit-${v.id}`}
                    onSubmit={(body, invalid) => {
                      if (invalid) return setError(invalid);
                      const changed = changedFields(v, body);
                      if (Object.keys(changed).length === 0) return setError("Nothing was changed.");
                      update.mutate({ id: v.id, body: changed });
                    }}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </AdminLayout>
  );
}

/** Only the fields whose value actually moved, so the audit row names what a person really changed. */
function changedFields(venue: AdminVenue, body: Record<string, unknown>): Record<string, unknown> {
  const current: Record<string, unknown> = {
    name: venue.name,
    slug: venue.slug,
    neighbourhoodId: venue.neighbourhoodId,
    address: venue.address,
    lat: venue.lat,
    lng: venue.lng,
    placeId: venue.placeId,
    officialUrl: venue.officialUrl,
    status: venue.status,
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (current[key] !== value) out[key] = value;
  }
  return out;
}

function VenueForm({
  initial, neighborhoods, neighborhoodsLoading, slugFixed, submitLabel, pending, testIdPrefix, onSubmit,
}: {
  initial: VenueFormState;
  neighborhoods: AdminNeighborhood[];
  neighborhoodsLoading: boolean;
  slugFixed: boolean;
  submitLabel: string;
  pending: boolean;
  testIdPrefix: string;
  /** `invalid` is a refusal this form can make on its own; the server makes every other one. */
  onSubmit: (body: Record<string, unknown>, invalid: string | null) => void;
}) {
  const [form, setForm] = useState<VenueFormState>(initial);
  const set = <K extends keyof VenueFormState>(key: K, value: VenueFormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    const lat = coord(form.lat);
    const lng = coord(form.lng);
    if (!lat.ok || !lng.ok) return onSubmit({}, "A latitude and a longitude must be numbers.");
    if ((lat.value == null) !== (lng.value == null)) return onSubmit({}, VENUE_COPY.halfPoint);
    const body: Record<string, unknown> = {
      name: form.name.trim(),
      neighbourhoodId: text(form.neighbourhoodId),
      address: text(form.address),
      lat: lat.value,
      lng: lng.value,
      placeId: text(form.placeId),
      officialUrl: text(form.officialUrl),
      status: form.status,
    };
    const slug = form.slug.trim();
    if (!slugFixed && slug !== "") body.slug = slug;
    onSubmit(body, null);
  };

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); if (form.name.trim() !== "") submit(); }}
      data-testid={`form-${testIdPrefix}`}
    >
      <div>
        <Label htmlFor={`${testIdPrefix}-name`}>Name</Label>
        <Input
          id={`${testIdPrefix}-name`}
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          className="mt-1"
          data-testid={`input-${testIdPrefix}-name`}
        />
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-slug`}>Page address</Label>
        <Input
          id={`${testIdPrefix}-slug`}
          value={form.slug}
          onChange={(e) => set("slug", e.target.value)}
          disabled={slugFixed}
          placeholder={slugFixed ? undefined : "made from the name"}
          className="mt-1"
          data-testid={`input-${testIdPrefix}-slug`}
        />
        {slugFixed ? (
          <p className="mt-1 text-[12px] text-muted-foreground" data-testid={`text-${testIdPrefix}-slug-fixed`}>{VENUE_COPY.slugFixed}</p>
        ) : null}
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-hood`}>Neighborhood</Label>
        <select
          id={`${testIdPrefix}-hood`}
          value={form.neighbourhoodId}
          onChange={(e) => set("neighbourhoodId", e.target.value)}
          className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
          data-testid={`select-${testIdPrefix}-hood`}
        >
          <option value="">{neighborhoodsLoading ? "Loading..." : "Not set"}</option>
          {neighborhoods.map((h) => (
            <option key={h.id} value={h.id}>{h.name}</option>
          ))}
        </select>
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-status`}>Status</Label>
        <select
          id={`${testIdPrefix}-status`}
          value={form.status}
          onChange={(e) => set("status", e.target.value as EventVenueStatus)}
          className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
          data-testid={`select-${testIdPrefix}-status`}
        >
          {EVENT_VENUE_STATUSES.map((s) => (
            <option key={s} value={s}>{s === "live" ? "Live" : "Hidden"}</option>
          ))}
        </select>
      </div>

      <div className="md:col-span-2">
        <Label htmlFor={`${testIdPrefix}-address`}>Address</Label>
        <Input
          id={`${testIdPrefix}-address`}
          value={form.address}
          onChange={(e) => set("address", e.target.value)}
          className="mt-1"
          data-testid={`input-${testIdPrefix}-address`}
        />
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-lat`}>Latitude</Label>
        <Input
          id={`${testIdPrefix}-lat`}
          value={form.lat}
          onChange={(e) => set("lat", e.target.value)}
          inputMode="decimal"
          className="mt-1"
          data-testid={`input-${testIdPrefix}-lat`}
        />
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-lng`}>Longitude</Label>
        <Input
          id={`${testIdPrefix}-lng`}
          value={form.lng}
          onChange={(e) => set("lng", e.target.value)}
          inputMode="decimal"
          className="mt-1"
          data-testid={`input-${testIdPrefix}-lng`}
        />
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-place`}>Place id</Label>
        <Input
          id={`${testIdPrefix}-place`}
          value={form.placeId}
          onChange={(e) => set("placeId", e.target.value)}
          placeholder="a place we already hold"
          className="mt-1"
          data-testid={`input-${testIdPrefix}-place`}
        />
        <p className="mt-1 text-[12px] text-muted-foreground">The cover photo, the checked hours and Save all read this place.</p>
      </div>

      <div>
        <Label htmlFor={`${testIdPrefix}-url`}>Official site</Label>
        <Input
          id={`${testIdPrefix}-url`}
          value={form.officialUrl}
          onChange={(e) => set("officialUrl", e.target.value)}
          placeholder="https://"
          className="mt-1"
          data-testid={`input-${testIdPrefix}-url`}
        />
      </div>

      <div className="md:col-span-2">
        <Button type="submit" disabled={pending || form.name.trim() === ""} data-testid={`button-${testIdPrefix}-submit`}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
