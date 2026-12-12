import { ProviderLayout } from "@/components/provider/provider-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MapPin,
  Phone,
  Mail,
  Globe,
  Star,
  Users,
  Calendar,
  Camera,
  CheckCircle,
  Pencil,
  Loader2,
} from "lucide-react";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { initialsFromUser } from "@/lib/initials";
import {
  LocationPointPicker,
  parseStoredPoint,
  formatPoint,
  type LocationPoint,
} from "@/components/backoffice/location-point-picker";

// Console IA C9 (§17 17→9 collapse): this page is hosted as Settings' FIRST tab (provider
// settings.tsx lazy-mounts it with embedded — the expert C8 pattern). It has no internal
// ?tab= reading, so no param seam is needed; embedded skips the ProviderLayout wrap and the
// page's own p-6 (the Settings tab container already provides both).
// /provider/profile redirects to /provider/settings?tab=profile.
//
// Punchlist Phase 3 (§13 honesty), amended by the Aug 10 2026 provider-console fix wave
// (docs/findings/PROVIDER_CONSOLE_IMPROVEMENT_AUDIT.md): of the page's original 7
// "Edit"/"Change logo"/"Manage" buttons, SIX stay removed — their fields (businessName,
// businessType, address, phone, website, amenities, capacities, photos) are not real `users`
// columns (shared/models/auth.ts) and no route writes them (PATCH /api/provider/settings
// covers the seven booking/payout prefs only). Honest absence beats dead chrome; re-add
// those only alongside a real backing endpoint. The Phase-3 note's "none are real columns"
// overreached for ONE control: `users.bio` (the About text below) IS a real column, written
// by the mounted PATCH /api/profile (server/replit_integrations/auth/routes.ts
// updateProfileSchema) — so Edit About is WIRED to that rail. The avatar likewise shows
// the real profileImageUrl when set and computes real initials (shared lib/initials.ts, the
// sidebar's logic) instead of the old hardcoded "GE". Intake-fixes C3 (ratified Aug 27
// 2026): the photo-UPLOAD rail now exists here too — PATCH /api/expert/photo is the SHARED
// earner photo rail (isAuthenticated, not role-gated; validates + writes
// users.profileImageUrl), so the provider camera button reuses it verbatim, no fork.
/**
 * P0-6: the fields this page shows, read from the row that actually holds them.
 *
 * The block below used to read `user.businessName`, `user.businessType`, `user.address`,
 * `user.phone`, `user.website`, `user.amenities`, `user.capacities` and `user.photos` off the
 * ACCOUNT. None of those is a `users` column (shared/models/auth.ts), so every one was `undefined`
 * at runtime and an error at compile time - thirteen of the repository's tsc errors came from this
 * one block. The page then fell back to invented values, including an amenity reading "Service
 * Available" that no provider had ever claimed.
 *
 * Five of them ARE real, on `service_provider_forms`, which this page ALREADY fetches for the
 * office pin: `business_name`, `business_type`, `address`, `mobile`, `website` (plus `city` and
 * `photo1`..`photo5`). So the fix is not to delete the fields but to read them from the row that
 * holds them. `amenities` and `capacities` have NO account-level column anywhere, so they render an
 * honest empty state and nothing is invented for them (CLAUDE.md 13).
 */
interface ProviderApplicationView {
  businessName?: string | null;
  businessType?: string | null;
  address?: string | null;
  city?: string | null;
  mobile?: string | null;
  email?: string | null;
  website?: string | null;
  description?: string | null;
  photo1?: string | null;
  photo2?: string | null;
  photo3?: string | null;
  photo4?: string | null;
  photo5?: string | null;
  officeLocation?: { address?: string | null; lat: number; lng: number } | null;
}

/** A photo the application row actually carries. `label` is its slot, never a stored caption. */
interface ProviderProfilePhoto {
  id: string;
  url: string;
  label: string;
}

export default function ProviderProfile({ embedded = false }: { embedded?: boolean } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();

  // Edit About — the one profile field with a real write rail (PATCH /api/profile → users.bio,
  // the same endpoint/pattern useAuth's updatePreferredCurrency already uses).
  const [editingAbout, setEditingAbout] = useState(false);
  const [aboutDraft, setAboutDraft] = useState("");

  const saveAboutMutation = useMutation({
    mutationFn: async (bio: string) => {
      const res = await apiRequest("PATCH", "/api/profile", { bio });
      return res.json();
    },
    onSuccess: (updatedUser) => {
      queryClient.setQueryData(["/api/auth/user"], updatedUser);
      setEditingAbout(false);
      toast({ title: "About updated", description: "Your business description has been saved." });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't save",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  // Intake-fixes C3: profile photo upload through the SHARED earner photo rail
  // (PATCH /api/expert/photo — isAuthenticated, not role-gated; server-validates
  // type + decoded size and writes users.profileImageUrl). Mirrors the expert
  // profile page's uploader (expert/profile.tsx) — same rail, no fork.
  const photoInputRef = useRef<HTMLInputElement>(null);
  const uploadPhotoMutation = useMutation({
    mutationFn: (imageData: string) =>
      apiRequest("PATCH", "/api/expert/photo", { imageData }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Profile photo updated" });
    },
    onError: (error: any) => {
      let message = "Failed to upload photo";
      try {
        const raw: string = error?.message ?? "";
        const jsonStart = raw.indexOf("{");
        if (jsonStart !== -1) {
          const body = JSON.parse(raw.slice(jsonStart));
          if (body?.message) message = body.message;
        }
      } catch {}
      toast({ title: message, variant: "destructive" });
    },
  });

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const allowed = ["image/png", "image/jpeg"];
    if (!allowed.includes(file.type)) {
      toast({ title: "Photo must be a PNG or JPEG image", variant: "destructive" });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "Photo must be smaller than 2 MB", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        uploadPhotoMutation.mutate(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Ruling 85: the provider's account-level office / place-of-business location. GET returns the
  // provider form (or null); the ONLY fields this card touches are `officeLocation` (the confirmed
  // {address,lat,lng} pin — NULL = not set, rendered honestly) and `address` (the existing free-text
  // business address, reused only as the geocode SEED — never written by this card).
  const { data: providerForm } = useQuery<ProviderApplicationView | null>({
    queryKey: ["/api/provider-application"],
  });
  const officeLocation = providerForm?.officeLocation ?? null;
  const officePoint: LocationPoint | null = officeLocation
    ? parseStoredPoint(officeLocation.lat, officeLocation.lng)
    : null;

  const saveOfficeLocationMutation = useMutation({
    // A confirmed point, or null to clear. The picker only ever calls onChange after an explicit
    // Confirm / Remove, so every save here is a provider-confirmed value (§13).
    mutationFn: async (point: LocationPoint | null) => {
      const payload = point
        ? { officeLocation: { address: providerForm?.address ?? null, lat: point.lat, lng: point.lng } }
        : { officeLocation: null };
      const res = await apiRequest("PATCH", "/api/provider-application", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/provider-application"] });
      toast({ title: "Office location saved", description: "New listings will pre-fill their map pin from this." });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't save office location",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  // P0-6: every line here comes from a column that exists. The account's own name and email ARE
  // real `users` columns, so they stay as the fallback where no application row has been filed;
  // everything else is the application row's or it is empty, never invented.
  const accountName = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();
  const businessInfo = {
    name: providerForm?.businessName || accountName || "Service Provider",
    // Absent type renders as nothing rather than the word "Service Provider" standing in for an
    // answer the provider never gave.
    type: providerForm?.businessType || "",
    description: user?.bio || "Welcome to our business profile",
    address: [providerForm?.address, providerForm?.city].filter(Boolean).join(", "),
    phone: providerForm?.mobile || "",
    email: providerForm?.email || user?.email || "",
    website: providerForm?.website || "",
    // §13: no fabricated trust stats. Real rating/reviews/verification aren't wired
    // into this self-view yet, so show honest empties ("New" / 0 / no badge) rather
    // than invented numbers. memberSince is the only real signal available (createdAt).
    rating: null as number | null,
    totalReviews: 0,
    totalEvents: 0,
    memberSince: user?.createdAt
      ? new Date(user.createdAt as string | Date).toLocaleDateString("en-US", { month: "long", year: "numeric" })
      : null,
    verified: false,
  };

  // P0-6: the fabricated fallback is GONE. "Service Available" was shown as an amenity the
  // provider had claimed, on a page they read as their own public-facing record; no column holds
  // an account-level amenity, so the honest answer is none. Same for capacities, which no table on
  // the platform carries at all. Both cards say so below instead of standing something in.
  const amenities: string[] = [];
  const capacities: Array<{ space: string; seated: number | string; standing: number | string }> = [];

  // The five photo slots the application row actually has. An empty slot is not a photo.
  const photos: ProviderProfilePhoto[] = (
    [providerForm?.photo1, providerForm?.photo2, providerForm?.photo3, providerForm?.photo4, providerForm?.photo5] as Array<string | null | undefined>
  )
    .map((url, idx) => ({ id: `photo-${idx + 1}`, url: (url ?? "").trim(), label: `Photo ${idx + 1}` }))
    .filter((photo) => photo.url.length > 0);

  const content = (
      <div className={embedded ? "space-y-6" : "p-6 space-y-6"}>
        {/* Header Card */}
        <Card>
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row gap-6">
              <div className="relative">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={handlePhotoSelected}
                  data-testid="input-provider-photo-file"
                />
                <Avatar className="w-24 h-24">
                  {user?.profileImageUrl && <AvatarImage src={user.profileImageUrl} alt={businessInfo.name} />}
                  <AvatarFallback className="bg-primary/10 text-primary text-2xl" data-testid="text-avatar-initials">
                    {initialsFromUser(user)}
                  </AvatarFallback>
                </Avatar>
                {/* Intake-fixes C3: upload goes through the SHARED earner photo rail
                    (PATCH /api/expert/photo → users.profileImageUrl) — see header comment. */}
                <Button
                  size="icon"
                  className="absolute bottom-0 right-0 rounded-full w-8 h-8 bg-primary"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={uploadPhotoMutation.isPending}
                  data-testid="button-provider-change-photo"
                >
                  <Camera className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-bold text-console-darkest" data-testid="text-business-name">
                    {businessInfo.name}
                  </h2>
                  {businessInfo.verified && (
                    <Badge className="bg-blue-100 text-blue-700 border-blue-200" data-testid="badge-verified">
                      <CheckCircle className="w-3 h-3 mr-1" /> Verified
                    </Badge>
                  )}
                </div>
                {/* P0-6: the business type the application stated, or no line at all. */}
                {businessInfo.type && (
                  <p className="text-console-dark" data-testid="text-business-type">{businessInfo.type}</p>
                )}

                <div className="flex flex-wrap items-center gap-4 mt-3">
                  <div className="flex items-center gap-1">
                    <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
                    {businessInfo.rating !== null && businessInfo.totalReviews > 0 ? (
                      <>
                        <span className="font-semibold">{businessInfo.rating}</span>
                        <span className="text-console-mid">({businessInfo.totalReviews} reviews)</span>
                      </>
                    ) : (
                      <span className="font-semibold">New</span>
                    )}
                  </div>
                  {businessInfo.totalEvents > 0 && (
                    <div className="flex items-center gap-1 text-console-dark">
                      <Calendar className="w-4 h-4" />
                      <span>{businessInfo.totalEvents} events hosted</span>
                    </div>
                  )}
                  {businessInfo.memberSince && (
                    <div className="flex items-center gap-1 text-console-dark">
                      <Users className="w-4 h-4" />
                      <span>Member since {businessInfo.memberSince}</span>
                    </div>
                  )}
                </div>
              </div>
              {/* No businessName/businessType write rail exists — button removed. */}
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* About & Contact */}
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle>About</CardTitle>
                {!editingAbout && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setAboutDraft(user?.bio ?? "");
                      setEditingAbout(true);
                    }}
                    data-testid="button-edit-about"
                  >
                    <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {editingAbout ? (
                  <div className="space-y-3">
                    <Textarea
                      value={aboutDraft}
                      onChange={(e) => setAboutDraft(e.target.value.slice(0, 500))}
                      maxLength={500}
                      rows={4}
                      placeholder="Tell travelers about your business…"
                      data-testid="input-about"
                    />
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-console-mid">{aboutDraft.length}/500</p>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingAbout(false)}
                          disabled={saveAboutMutation.isPending}
                          data-testid="button-cancel-about"
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => saveAboutMutation.mutate(aboutDraft)}
                          disabled={saveAboutMutation.isPending}
                          data-testid="button-save-about"
                        >
                          {saveAboutMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-console-dark" data-testid="text-description">{businessInfo.description}</p>
                )}
              </CardContent>
            </Card>

            {/* Photos */}
            <Card>
              <CardHeader>
                {/* No photo-management rail exists — button removed. */}
                <CardTitle>Photos ({photos.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {photos.map((photo) => (
                    <div
                      key={photo.id}
                      className="aspect-video bg-console-bg rounded-lg flex items-center justify-center relative group overflow-hidden"
                      data-testid={`photo-${photo.id}`}
                    >
                      {/* P0-6: a real URL from the application row, so the photo is drawn rather
                          than an icon standing in for one. A broken URL falls back to the icon. */}
                      <img
                        src={photo.url}
                        alt={photo.label}
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                      <Camera className="w-8 h-8 text-console-mid" />
                      <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/60 to-transparent rounded-b-lg">
                        <p className="text-white text-sm">{photo.label}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Capacity */}
            <Card>
              <CardHeader>
                {/* No capacity-write rail exists (not a real users column) — button removed. */}
                <CardTitle>Venue Capacity</CardTitle>
              </CardHeader>
              <CardContent>
                {capacities.length === 0 && (
                  // P0-6: no table on the platform holds a venue capacity, so this says nothing
                  // rather than drawing an empty grid that looks like a load failure.
                  <p className="text-sm text-console-mid" data-testid="text-capacity-empty">
                    Seated and standing capacity is not captured yet. Describe your spaces in About for now.
                  </p>
                )}
                <div className={capacities.length === 0 ? "hidden" : "overflow-x-auto"}>
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-console-light">
                        <th className="text-left py-2 text-sm font-medium text-console-mid">Space</th>
                        <th className="text-center py-2 text-sm font-medium text-console-mid">Seated</th>
                        <th className="text-center py-2 text-sm font-medium text-console-mid">Standing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {capacities.map((cap, index) => (
                        <tr key={index} className="border-b border-console-light last:border-0" data-testid={`row-capacity-${index}`}>
                          <td className="py-3 font-medium text-console-darkest">{cap.space}</td>
                          <td className="py-3 text-center text-console-dark">{cap.seated}</td>
                          <td className="py-3 text-center text-console-dark">{cap.standing}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Contact Info */}
            <Card>
              <CardHeader>
                {/* No address/phone/website write rail exists — button removed. */}
                <CardTitle>Contact Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* P0-6: a field with no value draws NO row. These used to be `user.address` and
                    friends, which are not columns at all, so every icon sat beside an empty line
                    on every provider's page. Address, type, mobile and email are NOT NULL on the
                    application row, so an empty set here means no application has been filed. */}
                {businessInfo.address && (
                  <div className="flex items-start gap-3">
                    <MapPin className="w-5 h-5 text-console-mid mt-0.5" />
                    <p className="text-console-dark" data-testid="text-contact-address">{businessInfo.address}</p>
                  </div>
                )}
                {businessInfo.phone && (
                  <div className="flex items-center gap-3">
                    <Phone className="w-5 h-5 text-console-mid" />
                    <p className="text-console-dark" data-testid="text-contact-phone">{businessInfo.phone}</p>
                  </div>
                )}
                {businessInfo.email && (
                  <div className="flex items-center gap-3">
                    <Mail className="w-5 h-5 text-console-mid" />
                    <p className="text-console-dark" data-testid="text-contact-email">{businessInfo.email}</p>
                  </div>
                )}
                {businessInfo.website && (
                  <div className="flex items-center gap-3">
                    <Globe className="w-5 h-5 text-console-mid" />
                    <p className="text-console-dark" data-testid="text-contact-website">{businessInfo.website}</p>
                  </div>
                )}
                {!businessInfo.address && !businessInfo.phone && !businessInfo.email && !businessInfo.website && (
                  <p className="text-sm text-console-mid" data-testid="text-contact-empty">
                    Your business contact details come from your provider application.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Office / place of business (ruling 85) — the account-level confirmed location that
                pre-fills a NEW listing's map pin. Two entry paths in one control: type the business
                address (geocoded via POST /api/geocode) OR drop/adjust a pin; the point persists
                ONLY on explicit Confirm. NULL renders honestly as "not set" — never a fake pin. */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin className="w-4 h-4" /> Office / place of business
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-console-mid">
                  Set your business location once. New service listings will pre-fill their map pin
                  from it, so you don&apos;t have to place it every time (you can still adjust or
                  remove the pin per listing).
                </p>
                <div className="text-sm" data-testid="text-office-location-status">
                  {officePoint ? (
                    <span className="text-console-dark">Saved: {formatPoint(officePoint)}</span>
                  ) : (
                    <span className="text-console-mid">No office location set yet.</span>
                  )}
                </div>
                <LocationPointPicker
                  value={officePoint}
                  addressHint={providerForm?.address || ""}
                  onChange={(point) => saveOfficeLocationMutation.mutate(point)}
                  label="Place your office on the map"
                  helpText="Type your business address and press Find, or drop a pin, then Confirm. This is saved to your account and used to pre-fill new listings."
                  idPrefix="office-location"
                />
              </CardContent>
            </Card>

            {/* Amenities */}
            <Card>
              <CardHeader>
                {/* No amenities write rail exists (not a real users column) — button removed. */}
                <CardTitle>Amenities</CardTitle>
              </CardHeader>
              <CardContent>
                {amenities.length === 0 && (
                  // P0-6: the fabricated "Service Available" badge stood here. Amenities are a
                  // LISTING's answer (provider_services.amenities), never the account's, so this
                  // names where they are set instead of claiming one on the provider's behalf.
                  <p className="text-sm text-console-mid" data-testid="text-amenities-empty">
                    No account-level amenities. Amenities are set on each listing, under its own details.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {amenities.map((amenity, index) => (
                    <Badge
                      key={index}
                      variant="outline"
                      className="text-console-dark"
                      data-testid={`badge-amenity-${index}`}
                    >
                      {amenity}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
  );

  // C9: embedded, the host Settings page already provides the ProviderLayout shell.
  if (embedded) return content;
  return <ProviderLayout title="Business Profile">{content}</ProviderLayout>;
}
