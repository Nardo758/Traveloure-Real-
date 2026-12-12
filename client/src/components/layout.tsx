import { type CSSProperties } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { useRecentlyViewed } from "@/hooks/use-recently-viewed";
import { useLocale } from "@/hooks/use-locale";
import { LanguageMenu } from "@/components/language-menu";
import { useAuth } from "@/hooks/use-auth";
import { useSignInModal } from "@/contexts/SignInModalContext";
import { KyotoMarketNotice } from "@/components/KyotoMarketNotice";
import { usePlanning } from "@/contexts/PlanningContext";
import { cityPageSource, experiencesPopupSource, PLAN_START_HREF, planStartClick } from "@/lib/plan-entry";
import { START_PLAN_LABEL } from "@/lib/plan-vocabulary";
import { Button } from "@/components/ui/button";
import { TraveloureLogo } from "@/components/ui/traveloure-logo";
import { 
  Map,
  ArrowRight,
  Compass,
  MessageSquare, 
  LogOut, 
  Menu, 
  X,
  ChevronDown,
  Home,
  Plane,
  MapPin,
  Heart,
  Gem,
  Sparkles,
  Cake,
  Building2,
  Users,
  Briefcase,
  Calendar,
  Clock,
  Globe,
  Bot,
  Facebook,
  Instagram,
  Twitter,
  CreditCard,
  UserCheck,
  HelpCircle,
  FileText,
  PartyPopper,
  Baby,
  Gift,
  TreePine,
  Wine,
  Palmtree,
  Ticket,
  ConciergeBell,
  ShoppingBag,
  Lamp,
  Waypoints,
  UsersRound,
  Crown,
  Flower2,
  HandHeart,
  Umbrella,
  User
} from "lucide-react";
import { useState, useRef, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { UserMenu } from "@/components/user-menu";
import { NotificationBell } from "@/components/notification-bell";
import { navGroupsConfig, authNavConfig, visibleFooterSections, activeNavGroupName, navEntryHref } from "@/lib/nav-config";
import { TripStrip } from "@/components/trip/trip-strip";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
// Cut-list #1 slice A: the ribbon still mounts on the MARKETING pages. It left the TRAVELER path
// only, by dropping /experiences from TICKER_MARKETING_PATHS — not by unmounting it everywhere.
import { CityTickerTape } from "@/components/CityTickerTape";
import { showsTicker } from "@/lib/ticker-mount";
import { headerDatesTarget, headerPlanState } from "@/lib/header-plan";
import { useActivePlan } from "@/hooks/use-active-plan";
import { hasGuestPresenceCookie } from "@shared/guest-presence";
import { useGuestPlan } from "@/lib/waitlist-guest-plan";
import { useDefaultCityPath, useExpertsLive } from "@/lib/signup-mode";

// ── Icon maps ─────────────────────────────────────────────────────────────────
// ONE source object for the earn-grammar nav leaves (ruling 2026-08-25-nav-icons):
// it feeds the desktop dropdown, the mobile sheet, AND the Experts & Services page
// mastheads (experts.tsx / providers-directory.tsx import it — never a restated copy).
// Keys MUST track nav-config.ts's `name` values (the lookup is NAV_LEAF_ICONS[item.name]);
// note the leaf is "Ready-Made Trips" (nav-config), which the ruling shorthands "Ready-Made".
// The 8 earn leaves: Destinations Palmtree · Ready-Made Trips Gem · Events Ticket ·
// Services ConciergeBell · Service Providers ShoppingBag · Local Experts Lamp ·
// Trip Planners Waypoints · Event Planners Wine. No Send/Plane/Navigation/arrow glyph and
// no Compass/Store/MapPin/Calendar reaches an earn masthead. Non-earn Experiences/Planning
// leaves keep their themed icons below; anything unlisted falls back to MapPin.
export const NAV_LEAF_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "Destinations":      Palmtree,
  "Events":            Ticket,
  "Local Experts":     Lamp,
  "Trip Planners":     Waypoints,
  "Service Providers": ShoppingBag,
  "Event Planners":    Wine,
  "Services":          ConciergeBell,
  "Ready-Made Trips":  Gem,
  "Travel Planning":   Plane,
  "Romantic Getaways": Sparkles,
  "Date Night":        Wine,
  "Retreats":          Palmtree,
  "Birthday Party":    Cake,
  "Wedding":           Heart,
  "Proposal":          Gem,
  "Engagement Party":  Flower2,
  "Baby Shower":       Baby,
  "Wedding Anniversary": Gift,
  "Corporate Events":  Building2,
  "Corporate Retreats": Briefcase,
  "Boys Trip":         Users,
  "Girls Trip":        UsersRound,
  "Reunions":          PartyPopper,
  "Plan assistant":    Bot,
  "Visa Help":         FileText,
  "Live Intel":        Sparkles,
  "Today's Deals":     CreditCard,
};

const AUTH_NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "My Plans":    Map,
  "Marketplace": Compass,
  "Concierge":   Sparkles,
  "Expert Chat": MessageSquare,
};

// Ruling 60 Phase A (chrome i18n): `i18nKey` rides through from nav-config. Every English
// `name`/`title` is KEPT, because it is both the translation fallback and the source of this
// file's data-testid values (`link-nav-*`, `link-mobile-*`, `nav-dropdown-*`) — translating a
// name in place would have renamed selectors the Playwright suites depend on.
// H1: a `hidden` group is not drawn — desktop bar and mobile sheet both read this list.
const navItems = navGroupsConfig.filter((group) => !group.hidden).map((group) => ({
  name: group.name,
  i18nKey: group.i18nKey,
  // R2 (cosmetic-public-surfaces dispatch, A2): carried through ONLY for the desktop trigger's
  // own render sites (DesktopDropdown, below) — the mobile menu heading and dropdown section
  // headings read `name`/`i18nKey` above, untouched, and keep the long form.
  shortName: group.shortName,
  shortI18nKey: group.shortI18nKey,
  href: group.href,
  defaultCity: group.defaultCity,
  icon: ChevronDown,
  // The group-level footer leaf (nav-config `footer`), carried through verbatim. Rendered from
  // the config key alone — no group is named in the JSX — so a second group gaining one is a
  // one-line data change (the same posture the `featured` leaf uses).
  footer: group.footer,
  sections: group.sections?.map((section) => ({
    title: section.title,
    i18nKey: section.i18nKey,
    items: section.items.map((item) => ({
      ...item,
      icon: NAV_LEAF_ICONS[item.name] ?? MapPin,
    })),
  })),
}));

const authNavItems = authNavConfig.map((item) => ({
  ...item,
  icon: AUTH_NAV_ICONS[item.label] ?? User,
}));

// ── WCAG 2.1 AA: focus-ring helper shared by all interactive nav elements ──
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:rounded";

// ── Chrome earn grammar (ruling 2026-08-28-chrome-alignment, Variant A) ──
// Chrome sits on --earn-ground; white is reserved for cards; hairlines do all
// separation. Geist Mono for nav links/eyebrows/counts, Inter for buttons and
// trip name, Fraunces nowhere in chrome. Reskin only: every testid, href,
// handler and open/close behavior below is unchanged.
const CHROME_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const CHROME_LINK_REST = "text-[color:var(--earn-ink)] hover:text-[color:var(--earn-teal-ink)] hover:underline underline-offset-2";
const CHROME_LINK_ACTIVE = "text-[color:var(--earn-teal-ink)] underline underline-offset-2";
const CHROME_EYEBROW = "text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--earn-coral-ink)]";

/**
 * EXACTLY ONE PANEL IS OPEN AT A TIME, and that is structural rather than a rule every close
 * path has to remember (QA F6). Each trigger used to own a private `isOpen`, so nothing told the
 * Experiences panel that Planning Tools had just opened — a click on the second left BOTH
 * painted, one over the other. "Which menu is open" is now ONE piece of state owned by `Layout`
 * and keyed by the group's name, with these six triggers as its callers (§18 rule 1); the
 * per-instance hover/blur timers below are unchanged and stay local, because they are about THIS
 * trigger's pointer, not about which menu the navbar is showing.
 */
function DesktopDropdown({
  item,
  isActive,
  openMenu,
  setOpenMenu,
}: {
  item: typeof navItems[0];
  isActive?: boolean;
  openMenu: string | null;
  setOpenMenu: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { t } = useTranslation("nav");
  // A config entry with no i18nKey renders English in every locale — the documented migration
  // path for anything added to nav-config later. Never passes an empty key to t().
  const tr = (key: string | undefined, fallback: string) => (key ? t(key, fallback) : fallback);
  const isOpen = openMenu === item.name;
  /**
   * Shim so every call site below reads exactly as it did. A CLOSE only ever clears THIS group
   * (the functional update compares before writing), so a 300 ms hover timer left over from a
   * menu the traveler has already moved past cannot shut the menu that replaced it.
   */
  const setIsOpen = useCallback(
    (next: boolean) => {
      setOpenMenu((prev) => (next ? item.name : prev === item.name ? null : prev));
    },
    [item.name, setOpenMenu],
  );
  const [megaStyle, setMegaStyle] = useState<CSSProperties>({});
  const recentCities = useRecentlyViewed();
  const { user } = useAuth();
  const { openSignInModal } = useSignInModal();
  // THE single planning entry (ruling 2026-08-28-single-planning-entry). The nav opens the same
  // chooser every other surface opens — it never routes to a planning page of its own.
  const planning = usePlanning();
  const defaultCityPath = useDefaultCityPath();
  const [location] = useLocation();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const dropdownId = `nav-dropdown-${item.name.toLowerCase().replace(/\s+/g, "-")}`;

  const computeMegaPosition = () => {
    if (!item.sections || item.sections.length <= 2 || !wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const dropdownWidth = Math.min(800, window.innerWidth - 16);
    const buttonCenter = rect.left + rect.width / 2;
    const idealLeft = buttonCenter - dropdownWidth / 2;
    const clampedPageLeft = Math.max(8, Math.min(idealLeft, window.innerWidth - dropdownWidth - 8));
    const offsetFromWrapper = clampedPageLeft - rect.left;
    setMegaStyle({ left: `${offsetFromWrapper}px`, transform: "none", width: `${dropdownWidth}px` });
  };

  const open = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    computeMegaPosition();
    setIsOpen(true);
  };

  const scheduleClose = () => {
    timeoutRef.current = setTimeout(() => setIsOpen(false), 300);
  };

  const handleMouseEnter = open;
  const handleMouseLeave = scheduleClose;

  // TEST 1 — Keyboard: open on focus, close when focus leaves wrapper entirely
  const handleFocusIn = open;
  const handleFocusOut = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!wrapperRef.current?.contains(e.relatedTarget as Node)) {
      scheduleClose();
    }
  };

  // TEST 1 — Keyboard: Enter/Space toggle, Escape close, ArrowDown open
  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (isOpen) { setIsOpen(false); } else { open(); }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      open();
    }
  };

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  // A wouter navigation preserves this component instance, so close the menu
  // explicitly when a child link changes the route. Without this, the old
  // Marketplace menu can remain painted over the newly selected surface.
  useEffect(() => {
    setIsOpen(false);
  }, [location]);

  const slugify = (str: string) => str.toLowerCase().replace(/\s+/g, '-');

  // TEST 8 — Reduced motion: skip animations when user prefers reduced motion
  const motionProps = shouldReduceMotion
    ? {}
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 8 }, transition: { duration: 0.15 } };

  if (!item.sections) {
    return (
      <Link
        href={item.href || "#"}
        className={cn(
          "text-[12.5px] font-medium tracking-[.05em] transition-colors px-3 py-2 relative rounded-md whitespace-nowrap",
          FOCUS_RING,
          isActive ? CHROME_LINK_ACTIVE : CHROME_LINK_REST
        )}
        style={{ fontFamily: CHROME_MONO }}
        // TEST 5 — aria-current for active page
        aria-current={isActive ? "page" : undefined}
        data-testid={`link-nav-${slugify(item.name)}`}
      >
        {/* R2: the desktop trigger prefers the short label (item.shortName); the mobile menu's
            own render of this same config item, below, deliberately keeps `name`/`i18nKey`. */}
        {tr(item.shortI18nKey ?? item.i18nKey, item.shortName ?? item.name)}
      </Link>
    );
  }

  const sections = item.sections;

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusIn}
      onBlurCapture={handleFocusOut}
    >
      {/* OCC-1 (ledger `2026-11-04-occ1-occasion-entries`): a group with its own href is a real link (crawlable,
          opens in a new tab) and still opens its dropdown on hover, focus, Space or ArrowDown; Enter follows the
          link. The one-open-menu rule (QA F6) is unchanged — it lives in `setOpenMenu`. */}
      {item.href ? (
        <Link
          href={navEntryHref(item.href, item.defaultCity, defaultCityPath)}
          ref={triggerRef as unknown as React.Ref<HTMLAnchorElement>}
          className={cn(
            "flex items-center text-[12.5px] font-medium tracking-[.05em] transition-colors px-3 py-2 rounded-md whitespace-nowrap",
            isActive ? CHROME_LINK_ACTIVE : CHROME_LINK_REST,
            FOCUS_RING
          )}
          style={{ fontFamily: CHROME_MONO }}
          aria-current={isActive ? "true" : undefined}
          aria-expanded={isOpen}
          aria-haspopup="true"
          aria-controls={dropdownId}
          onKeyDown={(e: React.KeyboardEvent<HTMLAnchorElement>) => {
            if (e.key === "Enter") return;
            handleKeyDown(e as unknown as React.KeyboardEvent<HTMLButtonElement>);
          }}
          data-testid={`button-nav-dropdown-${slugify(item.name)}`}
        >
          {tr(item.shortI18nKey ?? item.i18nKey, item.shortName ?? item.name)}
          <ChevronDown className={cn("ml-1 w-4 h-4 transition-transform text-[color:var(--earn-faint)]", isOpen && "rotate-180")} aria-hidden="true" />
        </Link>
      ) : (
      // TEST 1+5: aria-expanded + aria-haspopup + aria-controls for keyboard/SR
      <button
        ref={triggerRef}
        className={cn(
          "flex items-center text-[12.5px] font-medium tracking-[.05em] transition-colors px-3 py-2 rounded-md whitespace-nowrap",
          isActive ? CHROME_LINK_ACTIVE : CHROME_LINK_REST,
          FOCUS_RING
        )}
        style={{ fontFamily: CHROME_MONO }}
        // The current page sits inside this group (activeNavGroupName).
        aria-current={isActive ? "true" : undefined}
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-controls={dropdownId}
        onKeyDown={handleKeyDown}
        data-testid={`button-nav-dropdown-${slugify(item.name)}`}
      >
        {/* R2: short trigger text only — the dropdown panel's own aria-label below keeps the
            full name for screen readers, and the panel's section headings are untouched. */}
        {tr(item.shortI18nKey ?? item.i18nKey, item.shortName ?? item.name)}
        <ChevronDown className={cn("ml-1 w-4 h-4 transition-transform text-[color:var(--earn-faint)]", isOpen && "rotate-180")} aria-hidden="true" />
      </button>
      )}

      <AnimatePresence>
        {isOpen && (
          <motion.div
            id={dropdownId}
            role="menu"
            aria-label={`${tr(item.i18nKey, item.name)} ${t("mainNavigation")}`}
            {...motionProps}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            className={cn(
              "absolute top-full mt-0 pt-1 rounded-lg border shadow-xl z-50 bg-[color:var(--earn-card)] border-[color:var(--earn-border)]",
              sections.length > 2
                ? "w-[800px]"
                : "left-0 w-72"
            )}
            /**
             * THE PANEL IS OPAQUE IN BOTH THEMES, AND SAYS SO IN THE ONE DECLARATION THE CASCADE
             * CANNOT LOSE (QA F6). The class above already asks for `--earn-card`; this repeats
             * it inline — an element style beats any rule that could out-specify or fail to
             * generate the utility — and names a SECOND theme token as the fallback, so a panel
             * whose primary surface token is missing in one theme lands on the other opaque
             * surface rather than on transparent (the page's hero showing through a menu). Both
             * `--earn-card` (:root and .dark) and `--popover` are fully opaque in both themes;
             * neither is a hardcoded colour, so the panel still follows the theme it is in.
             */
            style={{
              ...(sections.length > 2 ? megaStyle : {}),
              backgroundColor: "var(--earn-card, hsl(var(--popover)))",
            }}
            onPointerDown={() => setIsOpen(false)}
            onClickCapture={() => setIsOpen(false)}
          >
            <div className={cn(
              "py-3",
              sections.length > 2 ? "grid grid-cols-4 gap-1 px-2" : ""
            )}>
              {sections.map((section, sIdx) => (
                <div key={section.title} className={sections.length > 2 ? "px-2" : ""}>
                  {sIdx > 0 && sections.length <= 2 && <div className="border-t border-[color:var(--earn-border)] my-2" />}
                  {/* TEST 5 — section titles are decorative, hide from SR */}
                  <div
                    className={cn(
                      CHROME_EYEBROW,
                      sections.length > 2 ? "px-2 py-2 border-b border-[color:var(--earn-border)] mb-1" : "px-4 py-2"
                    )}
                    style={{ fontFamily: CHROME_MONO }}
                    aria-hidden="true"
                  >
                    {tr(section.i18nKey, section.title)}
                  </div>
                  {section.items.map((child) => {
                    const sharedClass = cn(
                      "flex items-start gap-2 text-sm transition-colors group rounded-md w-full text-left hover:bg-[color:var(--earn-teal-wash)]",
                      FOCUS_RING,
                      sections.length > 2 ? "px-2 py-2" : "px-4 py-2.5 gap-3"
                    );
                    const inner = (
                      <>
                        {child.icon && (
                          <span
                            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[color:var(--earn-teal-wash)]"
                            aria-hidden="true"
                          >
                            <child.icon className="w-3.5 h-3.5 text-[color:var(--earn-teal-ink)]" />
                          </span>
                        )}
                        <div className="min-w-0">
                          {/* A3 (cosmetic-public-surfaces dispatch): `truncate` clipped a label to
                              one line with no way to read the rest ("Wedding Anniver…"). The row
                              is `items-start` with a fixed-size icon beside it, so a second line
                              costs nothing layout-wise; `line-clamp-2` shows the whole label for
                              every name this menu carries while still capping runaway length. */}
                          <div className="text-[color:var(--earn-ink)] font-medium line-clamp-2">
                            {tr(child.i18nKey, child.name)}
                          </div>
                          {child.description && sections.length <= 2 && (
                            <div className="text-xs text-[color:var(--earn-muted)]">{child.description}</div>
                          )}
                        </div>
                      </>
                    );
                    // FEATURED leaf (nav-config `featured`) — the row keeps its link and gains a
                    // secondary affordance beside it. Rendered from the config key alone: no leaf
                    // is named here, so a second featured row is a one-line data change and the
                    // menu never grows a per-occasion branch (Locked Decision 28).
                    //
                    // The affordance is dimmed until hover/focus, NOT hidden: `opacity-0` keeps it
                    // in the accessibility tree and in the tab order, and `focus:opacity-100`
                    // paints it the moment a keyboard reaches it. `hidden`/`display:none` would
                    // have taken it away from assistive tech entirely.
                    if (child.featured && !(child.requiresAuth && !user)) {
                      const featured = child.featured;
                      return (
                        <div key={child.name} className="group/featured relative flex items-center">
                          <Link
                            href={navEntryHref(child.href, child.defaultCity, defaultCityPath) || "#"}
                            role="menuitem"
                            className={cn(sharedClass, "min-w-0 flex-1")}
                            data-testid={`link-nav-${slugify(child.name)}`}
                            onClick={() => setIsOpen(false)}
                          >
                            {inner}
                          </Link>
                          {/*
                            THE AFFORDANCE IS OUT OF FLOW, so it cannot take width from the label
                            beside it (QA F9). It used to be a `shrink-0` flex sibling with
                            `whitespace-nowrap` text, which in the 4-up mega layout (an ~184 px
                            column) reserved ~half the row even while invisible — the Wedding link
                            was then `truncate`d to "W..", while its unfeatured neighbours showed
                            their full labels. Overlaying it on the row's right edge gives the
                            label the whole column back and changes nothing else: the button keeps
                            its testid, its handler and its place in the DOM order, so the
                            accessibility tree and the tab order are as they were. `opacity-0`
                            still dims rather than hides it, and the added `pointer-events-none`
                            (lifted on hover, exactly when it is visible) keeps an invisible
                            overlay from swallowing clicks meant for the link underneath —
                            keyboard activation is unaffected, pointer-events never gates focus.
                          */}
                          <button
                            type="button"
                            role="menuitem"
                            className={cn(
                              "absolute right-1 top-1/2 -translate-y-1/2 z-10",
                              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] whitespace-nowrap",
                              "bg-[color:var(--earn-card)] text-[color:var(--earn-teal-ink)] hover:bg-[color:var(--earn-teal-wash)]",
                              "pointer-events-none opacity-0 transition-opacity",
                              "group-hover/featured:pointer-events-auto group-hover/featured:opacity-100",
                              "focus:pointer-events-auto focus:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100",
                              FOCUS_RING
                            )}
                            style={{ fontFamily: CHROME_MONO }}
                            onClick={() => {
                              // Close the menu first, then open the chooser — the plan surface must
                              // never be painted under an open dropdown.
                              setIsOpen(false);
                              planning.open(featured.source);
                            }}
                            data-testid={`button-nav-featured-${slugify(child.name)}`}
                          >
                            {featured.cta ?? START_PLAN_LABEL}
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    }
                    if ((child as any).requiresAuth && !user) {
                      return (
                        <button
                          key={child.name}
                          type="button"
                          role="menuitem"
                          className={sharedClass}
                          data-testid={`link-nav-${slugify(child.name)}`}
                          onClick={() => { setIsOpen(false); openSignInModal({ returnTo: child.href }); }}
                        >
                          {inner}
                        </button>
                      );
                    }
                    return (
                      <Link
                        key={child.name}
                        href={navEntryHref(child.href, child.defaultCity, defaultCityPath) || "#"}
                        role="menuitem"
                        className={sharedClass}
                        data-testid={`link-nav-${slugify(child.name)}`}
                        onClick={() => setIsOpen(false)}
                      >
                        {inner}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* THE GROUP FOOTER (nav-config `footer`) — "browse all of them", past the menu's own
                curation. Data-driven: whichever group carries the key gets the row. */}
            {item.footer && (
              <div className="border-t border-[color:var(--earn-border)] mx-4 pt-2.5 pb-3">
                <Link
                  href={navEntryHref(item.footer.href, item.footer.defaultCity, defaultCityPath)}
                  role="menuitem"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[12.5px] font-medium text-[color:var(--earn-teal-ink)] hover:underline",
                    FOCUS_RING
                  )}
                  style={{ fontFamily: CHROME_MONO }}
                  data-testid={`link-nav-footer-${slugify(item.footer.name)}`}
                  onClick={() => setIsOpen(false)}
                >
                  {tr(item.footer.i18nKey, item.footer.name)}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            )}

            {item.name === "Experiences" && recentCities.length > 0 && (
              <div className="border-t border-[color:var(--earn-border)] mx-4 pt-3 pb-3">
                <div className={cn("flex items-center gap-1.5 mb-2 px-1", CHROME_EYEBROW)} style={{ fontFamily: CHROME_MONO }}>
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  Recently Viewed
                </div>
                <div className="flex gap-2">
                  {recentCities.map((c) => (
                    <Link
                      key={c.slug}
                      href={`/discover/location/${encodeURIComponent(c.slug)}`}
                      role="menuitem"
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium bg-[color:var(--earn-chip)] text-[color:var(--earn-muted)] hover:bg-[color:var(--earn-teal-wash)] hover:text-[color:var(--earn-teal-ink)] transition-colors",
                        FOCUS_RING
                      )}
                      data-testid={`link-recent-city-${c.slug}`}
                        onClick={() => setIsOpen(false)}
                    >
                      <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {c.name}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const expertsLive = useExpertsLive();
  // D2: the "Destinations" entries carry `defaultCity` in the config; their rendered href is the
  // live default city feed, never the stale "/destinations".
  const defaultCityPath = useDefaultCityPath();
  const { t } = useTranslation("nav");
  const { t: tCommon } = useTranslation("common");
  const { locale } = useLocale();
  const tr = (key: string | undefined, fallback: string) => (key ? t(key, fallback) : fallback);
  // `isAuthLoading` is the third state the header has always had and never rendered (QA F8):
  // "not signed in" and "we do not know yet" are different facts, and only the first one may be
  // drawn as a sign-in CTA (§13 — an unresolved answer is not a negative answer).
  const { user, isLoading: isAuthLoading, logout } = useAuth();
  const { openSignInModal } = useSignInModal();
  // The nav's, the phone menu's and the footer's "Start a plan" all start a NEW plan in PlanEntry (E2).
  // On /experiences the city and the experience already chosen ride in as props (H-10). open()
  // stores that object in React state and does not write it — Q15.2. Off this page, nothing is carried.
  const { open: openPlanning, experiencesPick } = usePlanning();
  // ED-1 footer count: the server answers a bare boolean; until it answers `true` the Blog link stays hidden.
  const { data: blogFooter } = useQuery<boolean>({
    queryKey: ["/api/blog/footer-visible"],
    staleTime: 5 * 60_000,
    retry: false,
  });
  const [location] = useLocation();
  const search = useSearch();
  const openNewPlan = () => {
    const path = location.split("?")[0].replace(/\/+$/, "") || "/";
    const onExperiences = path === "/experiences" || path.startsWith("/experiences/");
    // ENTRY-1: a city page carries its city — the pop-up then opens at the occasion step.
    const cityPage = onExperiences ? null : cityPageSource(path);
    openPlanning({
      newPlan: true,
      ...(onExperiences ? experiencesPopupSource(search, experiencesPick) : {}),
      ...(cityPage ?? {}),
    });
  };
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // ── Cut-list #1, the ONE plan state (slice A; header fix v2 moves its render into the Trip Strip) ──
  // Computed ONCE here and passed down: the strip renders it, the nav's "Start a plan" shows only
  // while it is `start`. The guest read is gated on the presence cookie — the same check
  // `shouldClaimGuestPlans` makes — so a visitor who has never saved an item never touches
  // /api/guest-plans (that read would 404 for them anyway). The signed-in plan is `useActivePlan`'s —
  // `?tripId=`, then the pen, then the most recently updated un-finalized plan — the one rule the
  // picker and the pending-add flush read too.
  const guestPresent = typeof document !== "undefined" && hasGuestPresenceCookie(document.cookie);
  const guestPlanQuery = useGuestPlan({ authLoading: isAuthLoading, signedIn: !!user }, guestPresent);
  const { trips: headerTrips, bound: headerBound, loading: headerTripsLoading } = useActivePlan();
  const headerState = headerPlanState({
    isSignedIn: !!user,
    // QA round 3 PR 5: the guest read waits for the session read (`guestPlanReadAllowed`); until then a browser with a
    // guest is "loading", never "idle" (a disabled query does not report loading).
    guestStatus: guestPlanQuery.isLoading || (guestPresent && isAuthLoading)
      ? "loading"
      : guestPlanQuery.isError
        ? "error"
        : guestPlanQuery.data
          ? "ready"
          : "idle",
    guestPlan: (guestPlanQuery.data ?? null) as unknown as Parameters<typeof headerPlanState>[0]["guestPlan"],
    // Signed in: `undefined` until /api/trips answers ⇒ `loading` (nothing drawn); signed out: null.
    trips: user ? (headerTripsLoading ? undefined : (headerTrips ?? [])) : null,
    bound: headerBound,
  });
  // Slice B: the plan the strip's dates segment re-dates (the same plan the label names).
  const headerDates = headerDatesTarget(headerState, {
    guestPlan: (guestPlanQuery.data ?? null) as unknown as Parameters<typeof headerDatesTarget>[1]["guestPlan"],
    trips: headerTrips ?? null,
    bound: headerBound,
  });
  // Header fix v2: the nav keeps ONLY the start CTA. Anything else is the strip's. While a read is
  // in flight (`loading`) the slot draws nothing — width reserved — so no second plan can start
  // before the first one has been read (QA round 3, major 5).
  const navShowsStart = headerState.kind === "start";
  const navReservesStart = headerState.kind === "loading";
  // QA F6 — see DesktopDropdown: the navbar, not each trigger, knows which menu is open.
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const shouldReduceMotion = useReducedMotion();
  // THE PEN FOLLOWS THE ACCOUNT, NOT THE TAB (lane L18, ledger `2026-09-07-client-pen-scope`).
  // The ONE binder (`useTripContextSync`) no longer mounts here: this layout is the PUBLIC chrome
  // only, and a signed-in traveler on a console-shelled route never rendered it, so nothing bound
  // (RC-3). It is `PenBinder` in `App.tsx`, above every shell — do not re-add a second one here.

  // Escape key + click-outside close
  useEffect(() => {
    // QA F6: Escape and a click anywhere outside the navbar dismiss the open desktop dropdown
    // too — the same two gestures that already dismissed the mobile sheet. A click INSIDE the
    // panel is not "outside": the panel closes itself on pointer-down so a menu item still acts.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMobileMenuOpen(false);
        setOpenMenu(null);
      }
    };
    const onOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setIsMobileMenuOpen(false);
        setOpenMenu(null);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onOutside);
    };
  }, []);

  // TEST 7 — Focus trap: when mobile menu is open, keep Tab inside it
  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const getFocusable = (): HTMLElement[] => {
      if (!mobileMenuRef.current) return [];
      return Array.from(
        mobileMenuRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    };

    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };

    document.addEventListener("keydown", trapTab);

    // A6 (cosmetic-public-surfaces dispatch): the menu opens pre-scrolled (scrollTop measured
    // 72 on one run, 38 on another — never 0). Root cause: the container is still mid-height-
    // animation (framer motion, 200ms `height: 0 -> auto`) when this rAF fires, so the browser's
    // native focus-brings-element-into-view behaviour scrolls the not-yet-fully-open container
    // by whatever partial height it has at that instant — a race, which is why the two runs
    // measured two different numbers. `{ preventScroll: true }` stops the browser from doing
    // that scroll at all, and the explicit `scrollTop = 0` covers the residual case where a
    // previous open left the container scrolled before it was hidden.
    if (mobileMenuRef.current) mobileMenuRef.current.scrollTop = 0;
    const focusable = getFocusable();
    if (focusable.length > 0) {
      requestAnimationFrame(() => {
        focusable[0].focus({ preventScroll: true });
        if (mobileMenuRef.current) mobileMenuRef.current.scrollTop = 0;
      });
    }

    return () => document.removeEventListener("keydown", trapTab);
  }, [isMobileMenuOpen]);

  // TEST 7 — Return focus to hamburger button when menu closes
  useEffect(() => {
    if (!isMobileMenuOpen && wasOpenRef.current) {
      hamburgerRef.current?.focus();
    }
    wasOpenRef.current = isMobileMenuOpen;
  }, [isMobileMenuOpen]);

  // Mobile-nav (Chrome smoke at 390 wide, ledger `2026-10-10-mobile-nav-close`): the phone menu and any open
  // desktop dropdown close on EVERY route change — path or query (the group links on /experiences change only
  // the query) — however the change happened: a menu link, a link elsewhere on the page, Back/Forward, or a
  // programmatic navigation. A menu item's own onClick closing it is not the only path to a new route.
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setOpenMenu(null);
  }, [location, search]);

  const isActive = (path: string) => location === path;
  // A dropdown page lights its parent group (footer-pages ruling): the ONE rule, nav-config.
  const activeGroup = activeNavGroupName(location);

  // TEST 8 — Reduced motion props for Framer Motion
  const slideMotion = shouldReduceMotion
    ? {}
    : { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: "auto" }, exit: { opacity: 0, height: 0 }, transition: { duration: 0.2 } };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* TEST 6 — Skip navigation link (visible on focus, hidden otherwise) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[200] focus:px-4 focus:py-2 focus:bg-background focus:text-foreground focus:ring-2 focus:ring-primary focus:rounded-md focus:outline-none focus:shadow-lg"
      >
        {t("skipToContent")}
      </a>

      {/* LW-1f: the launch-market ribbon, above the header, on the public marketing pages only
          (lib/ticker-mount). RULING (Leon, Nov 12 2026): visible whether or not the traveler is
          signed in — no auth dimension, and nothing held while auth is in flight. The only question
          is the path, and /experiences is not on the list (QA3 ruling 2). */}
      {showsTicker(location) && <CityTickerTape />}

      {/* TEST 5 — aria-label="Main navigation" announces the landmark to screen readers */}
      <nav
        ref={navRef}
        aria-label={t("mainNavigation")}
        className="border-b border-[color:var(--earn-border)] sticky top-0 z-50"
        style={{ background: "var(--earn-ground)" }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex" style={{ height: "var(--chrome-nav-h)" }}>
            <div className="flex items-center flex-1 min-w-0">
              {/* TEST 3 — Logo link: aria-label describes destination for screen readers */}
              <Link
                href="/"
                className={cn("flex-shrink-0 flex items-center gap-3", FOCUS_RING)}
                aria-label={t("homeAria")}
                data-testid="link-logo"
              >
                <TraveloureLogo className="h-[26px]" />
              </Link>

              {/* Cut-list #1 slice A: the BETA pill was a <span> INSIDE the logo link, so the word
                  BETA announced the homepage and could never be clicked on its own. It is its own
                  link now — no nested anchors — pointing at the launch surface it stands for.
                  Copy unchanged: "BETA". */}
              <Link
                href="/discover/location/Kyoto"
                className={cn("flex-shrink-0", FOCUS_RING)}
                data-testid="link-beta"
              >
                <span
                  className="px-2 py-0.5 text-[10px] font-medium tracking-[0.08em] rounded-full border"
                  style={{
                    fontFamily: CHROME_MONO,
                    background: "var(--earn-coral-bg)",
                    borderColor: "var(--earn-coral-border)",
                    color: "var(--earn-coral-ink)",
                  }}
                >
                  BETA
                </span>
              </Link>

              <div className="hidden xl:ml-8 xl:flex xl:items-center gap-1">
                {navItems.map((item) => (
                  <DesktopDropdown
                    key={item.name}
                    item={item}
                    isActive={item.href === location || activeGroup === item.name}
                    openMenu={openMenu}
                    setOpenMenu={setOpenMenu}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Ruling 60 Phase A — the ONE selector, entry point (b). Rendered for guests AND
                  signed-in travelers: a guest's choice persists to localStorage, which the
                  resolution order honors ahead of Accept-Language on the next visit. */}
              <LanguageMenu />

              {/*
                WHILE THE SESSION IS UNKNOWN THE HEADER CLAIMS NOTHING (QA F8). `GET /api/auth/user`
                takes 1–3 s on a cold load, and until this gate the account slot rendered the
                signed-out CTAs ("Sign up" / "Sign In") for that whole window — a signed-in
                traveler watched the header tell them they were logged out and then replace itself.
                The neutral placeholder below holds the slot's width so nothing jumps when the
                answer arrives; it carries no label, because "we are still asking" is not a message
                worth wording. The signed-out CTAs render only once the query has RESOLVED with no
                user, and the signed-in cluster only once it has resolved with one.
              */}
              {isAuthLoading && (
                <div
                  className="hidden xl:flex items-center gap-2"
                  aria-hidden="true"
                  data-testid="nav-account-pending"
                >
                  <div className="h-8 w-[132px] rounded-md bg-[color:var(--earn-chip)]" />
                  <div className="h-8 w-[72px] rounded-md bg-[color:var(--earn-chip)]" />
                </div>
              )}

              {!user && !isAuthLoading && (
                <div className="hidden xl:flex items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        data-testid="button-become-expert-nav"
                        className="gap-1 text-sm border-[color:var(--earn-navy)] text-[color:var(--earn-navy)] bg-transparent hover:bg-[color:var(--earn-navy)] hover:text-white"
                      >
                        {t("joinAsPartner")}
                        <ChevronDown className="w-3.5 h-3.5 text-[color:var(--earn-faint)]" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-72 p-2 bg-[color:var(--earn-card)] border-[color:var(--earn-border)]"
                    >
                      {[
                        // `label` stays English: it is the React key AND the source of the
                        // `link-partner-*` testid. Only `k` drives what the user reads.
                        { label: "Trip Planner", k: "tripPlanner", href: "/become-expert?type=travel_expert", icon: Plane },
                        { label: "Local Expert", k: "localExpert", href: "/become-expert?type=local_expert", icon: MapPin },
                        { label: "Event Planner", k: "eventPlanner", href: "/start/events", icon: Calendar },
                        { label: "Service Provider", k: "serviceProvider", href: "/become-provider", icon: Building2 },
                        { label: "Executive Assistant", k: "executiveAssistant", href: "/become-expert?type=executive_assistant", icon: Briefcase },
                      ].map(({ label, k, href, icon: Icon }) => (
                        <DropdownMenuItem key={label} asChild className="p-0 focus:bg-transparent">
                          <Link href={href} data-testid={`link-partner-${label.toLowerCase().replace(/[\s/]+/g, "-")}`}>
                            <div className="flex items-start gap-3 px-3 py-2.5 rounded-md hover:bg-[color:var(--earn-teal-wash)] w-full cursor-pointer">
                              <div className="mt-0.5 w-7 h-7 rounded-lg bg-[color:var(--earn-teal-wash)] flex items-center justify-center flex-shrink-0">
                                <Icon className="w-3.5 h-3.5 text-[color:var(--earn-teal-ink)]" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-[color:var(--earn-ink)]">{t(`partner.${k}`)}</p>
                                <p className="text-xs text-[color:var(--earn-muted)] leading-snug mt-0.5">{t(`partner.${k}Desc`)}</p>
                              </div>
                            </div>
                          </Link>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    size="sm"
                    className="text-sm text-white bg-[color:var(--coral-fill)] hover:bg-[color:var(--coral-fill)]/90"
                    onClick={() => openSignInModal({ returnTo: `${window.location.pathname}${window.location.search}` })}
                    data-testid="button-sign-in"
                  >
                    {t("signIn")}
                  </Button>
                </div>
              )}

              {user && (
                <>
                  <NotificationBell />
                  <div className="hidden xl:block">
                    <UserMenu />
                  </div>
                </>
              )}

              {/* H1 (ledger `2026-10-08-h1-home-copy`): the nav's primary — "Start a plan" on the coral
                  fill, for every visitor. E2 (ledger `2026-10-09-e2-plan-entry`, which landed second and
                  wires it): it STARTS A NEW PLAN — `newPlan: true` opens PlanEntry even while a plan is
                  bound (a bare open would edit the bound plan). No door is recorded; `PLAN_DOORS` is a
                  closed list. The phone menu's and the footer's "Start a plan" do the same. */}
              {/* Header fix v2 (decision-maker Nov 11, 2026): the nav slot is the plain "Start a plan"
                  ONLY while there is no plan; with one, the Trip Strip under the nav is the plan surface
                  and this slot draws nothing. */}
              {navReservesStart && <span className="hidden xl:inline-block w-[7.5rem]" aria-hidden="true" data-testid="nav-start-plan-reserved" />}
              {navShowsStart && (
                <Button
                  asChild
                  size="sm"
                  className="hidden xl:inline-flex text-sm text-white bg-[color:var(--coral-fill)] hover:bg-[color:var(--coral-fill)]/90"
                  onClick={planStartClick(openNewPlan)}
                  data-testid="button-nav-start-plan"
                >
                  <Link href={PLAN_START_HREF}>{START_PLAN_LABEL}</Link>
                </Button>
              )}

              {/* TEST 3 + 9 — Hamburger: aria-label, aria-expanded, aria-controls; min 44×44px */}
              <div className="flex items-center xl:hidden">
                <button
                  ref={hamburgerRef}
                  onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                  className={cn(
                    "inline-flex items-center justify-center p-2 min-w-[44px] min-h-[44px] rounded-md text-muted-foreground hover-elevate",
                    FOCUS_RING
                  )}
                  aria-label={isMobileMenuOpen ? t("closeMenu") : t("openMenu")}
                  aria-expanded={isMobileMenuOpen}
                  aria-controls="mobile-menu"
                  data-testid="button-mobile-menu"
                >
                  {isMobileMenuOpen ? (
                    <X className="block h-6 w-6" aria-hidden="true" />
                  ) : (
                    <Menu className="block h-6 w-6" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* TEST 7 — Mobile menu: id for aria-controls, role=dialog, aria-modal, focus-trapped */}
        {/* Mobile-nav (ledger `2026-10-10-mobile-nav-close`): keyed on the route so a navigation REMOUNTS the
            presence. Without it, a route change landing on /experiences left the closing panel mid-exit —
            the menu state was already closed, but framer-motion never finished the exit, so the panel stayed
            drawn over the page at full height. A route change drops any exiting panel at once. */}
        <AnimatePresence key={`${location}?${search}`}>
          {isMobileMenuOpen && (
            <motion.div
              id="mobile-menu"
              ref={mobileMenuRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("navigationMenu")}
              {...slideMotion}
              className="xl:hidden border-t border-[color:var(--earn-border)] max-h-[calc(100svh-60px)] overflow-y-auto"
              style={{ background: "var(--earn-ground)" }}
            >
              {/* A7 (cosmetic-public-surfaces dispatch): the panel is a flat ~1,979px list
                  (≈2.5 screens) with the ONLY sign-in affordance at its very bottom. Restructuring
                  the list into an accordion is out of scope (FOLLOWUPS.md); moving the one control
                  a signed-out visitor is most likely to want is not. Signed-out only — a signed-in
                  visitor's identity/logout stays where it already was, at the panel's foot. */}
              {navShowsStart && (
                <div className="px-4 pt-3">
                  <Button
                    asChild
                    className="w-full text-white bg-[color:var(--coral-fill)] hover:bg-[color:var(--coral-fill)]/90"
                    onClick={planStartClick(() => {
                      setIsMobileMenuOpen(false);
                      openNewPlan();
                    })}
                    data-testid="button-mobile-start-plan"
                  >
                    <Link href={PLAN_START_HREF}>{START_PLAN_LABEL}</Link>
                  </Button>
                </div>
              )}
              {/* QA round 4 R4-4 (d): the phone menu claims nothing while the session is unknown (QA F8's rule). */}
              {!user && !isAuthLoading && (
                <div className="px-4 pt-3">
                  <Button
                    className="w-full text-white bg-[color:var(--coral-fill)] hover:bg-[color:var(--coral-fill)]/90"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      openSignInModal({ returnTo: `${window.location.pathname}${window.location.search}` });
                    }}
                    data-testid="button-mobile-sign-in-top"
                  >
                    {t("signIn")}
                  </Button>
                </div>
              )}
              {/* Mobile Nav */}
              <div className="pt-2 pb-3 space-y-1 px-4">
                {navItems.map((item) => (
                  item.sections ? (
                    <div key={item.name} className="py-2">
                      <div className="px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--earn-muted)]" style={{ fontFamily: CHROME_MONO }} aria-hidden="true">
                        {tr(item.i18nKey, item.name)}
                      </div>
                      {item.sections.map((section) => (
                        <div key={section.title}>
                          <div className="px-6 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[color:var(--earn-faint)]" style={{ fontFamily: CHROME_MONO }} aria-hidden="true">
                            {tr(section.i18nKey, section.title)}
                          </div>
                          {section.items.map((child) => {
                            const mobileClass = cn(
                              "flex items-center gap-3 px-8 py-2.5 text-[13px] font-medium tracking-[.05em] rounded-lg transition-colors w-full text-left",
                              CHROME_LINK_REST,
                              "hover:no-underline hover:bg-[color:var(--earn-teal-wash)]",
                              FOCUS_RING
                            );
                            const testId = `link-mobile-${child.name.toLowerCase().replace(/\s+/g, '-')}`;
                            if ((child as any).requiresAuth && !user) {
                              return (
                                <button
                                  key={child.name}
                                  type="button"
                                  className={mobileClass}
                                  data-testid={testId}
                                  onClick={() => { setIsMobileMenuOpen(false); openSignInModal({ returnTo: child.href }); }}
                                >
                                  {child.icon && <child.icon className="w-5 h-5" aria-hidden="true" />}
                                  {tr(child.i18nKey, child.name)}
                                </button>
                              );
                            }
                            return (
                              <Link
                                key={child.name}
                                href={navEntryHref(child.href, child.defaultCity, defaultCityPath) || "#"}
                                className={mobileClass}
                                onClick={() => setIsMobileMenuOpen(false)}
                                data-testid={testId}
                                aria-current={isActive(child.href) ? "page" : undefined}
                              >
                                {child.icon && <child.icon className="w-5 h-5" aria-hidden="true" />}
                                {tr(child.i18nKey, child.name)}
                              </Link>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Link
                      key={item.name}
                      href={navEntryHref(item.href ?? "", item.defaultCity, defaultCityPath) || "#"}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium tracking-[.05em] transition-colors",
                        CHROME_LINK_REST,
                        "hover:no-underline hover:bg-[color:var(--earn-teal-wash)]",
                        FOCUS_RING
                      )}
                      onClick={() => setIsMobileMenuOpen(false)}
                      data-testid={`link-mobile-${item.name.toLowerCase().replace(/\s+/g, '-')}`}
                      aria-current={item.href && isActive(item.href) ? "page" : undefined}
                    >
                      {tr(item.i18nKey, item.name)}
                    </Link>
                  )
                ))}
              </div>
              <div className="pt-4 pb-4 border-t border-[color:var(--earn-border)] px-4">
                {user ? (
                  <div className="flex items-center gap-4">
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={user.profileImageUrl || undefined} alt={`${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Profile"} />
                      <AvatarFallback className="bg-primary/10 text-primary font-bold">
                        {user.firstName?.[0]}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1">
                      <div className="text-base font-medium text-foreground">{user.firstName} {user.lastName}</div>
                      <div className="text-sm text-muted-foreground">{user.email}</div>
                    </div>
                    {/* TEST 3 + 9 — Icon-only logout: aria-label; min 44×44px */}
                    <Button
                      variant="ghost"
                      onClick={() => logout()}
                      className={cn("text-destructive hover-elevate min-w-[44px] min-h-[44px] px-3", FOCUS_RING)}
                      aria-label={t("signOut")}
                      data-testid="button-mobile-logout"
                    >
                      <LogOut className="h-5 w-5" aria-hidden="true" />
                    </Button>
                  </div>
                ) : isAuthLoading ? null : (
                  <div className="flex flex-col gap-2">
                    <p className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--earn-muted)] px-1 mb-1" style={{ fontFamily: CHROME_MONO }}>{t("joinAsPartnerMobile")}</p>
                    {[
                      // `label` stays English — React key + `button-mobile-*` testid source.
                      { label: "Trip Planner", k: "tripPlanner", href: "/become-expert?type=travel_expert", icon: Plane },
                      { label: "Local Expert", k: "localExpert", href: "/become-expert?type=local_expert", icon: MapPin },
                      { label: "Event Planner", k: "eventPlanner", href: "/start/events", icon: Calendar },
                      { label: "Service Provider", k: "serviceProvider", href: "/become-provider", icon: Building2 },
                      { label: "Executive Assistant", k: "executiveAssistant", href: "/become-expert?type=executive_assistant", icon: Briefcase },
                    ].map(({ label, k, href, icon: Icon }) => (
                      <Link key={label} href={href} onClick={() => setIsMobileMenuOpen(false)}>
                        <Button variant="outline" className="w-full justify-start gap-2 border-[color:var(--earn-navy)] text-[color:var(--earn-navy)] bg-transparent hover:bg-[color:var(--earn-navy)] hover:text-white" data-testid={`button-mobile-${label.toLowerCase().replace(/[\s/]+/g, "-")}`}>
                          <Icon className="w-4 h-4" aria-hidden="true" />
                          {t(`partner.${k}`)}
                        </Button>
                      </Link>
                    ))}
                    <Button
                      className="w-full mt-1 text-white bg-[color:var(--coral-fill)] hover:bg-[color:var(--coral-fill)]/90"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        openSignInModal({ returnTo: `${window.location.pathname}${window.location.search}` });
                      }}
                      data-testid="button-mobile-sign-in"
                    >
                      {t("signIn")}
                    </Button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </nav>

      <KyotoMarketNotice />

      <PaymentMethodSetupGate placement="band" tone="site" />

      {/* Global trip strip — THE plan surface (header fix v2): sticky under the nav, fed the one plan state. */}
      <TripStrip planState={headerState} datesTarget={headerDates} signedIn={!!user} />

      {/* TEST 6 — id="main-content" is the skip-link target */}
      <main id="main-content" className="flex-1" tabIndex={-1}>
        {children}
      </main>

      {/* Footer — the white card closing the page (ruling 2026-08-28-chrome-alignment):
          white is reserved for cards, the page sits on ground, a hairline separates. */}
      <footer className="border-t border-[color:var(--earn-border)] py-16" style={{ background: "var(--earn-card)" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-8 lg:gap-12">
            {/* Brand Column */}
            <div className="lg:col-span-2">
              <div className="flex items-center mb-4" aria-hidden="true">
                <TraveloureLogo mono className="h-8" />
              </div>
              {/* COPY-1 F1/§4k: the tagline promises a local; it shows only once the launch market has an approved
                  expert. Otherwise it is omitted, never replaced. */}
              {expertsLive && (
                <p className="text-[color:var(--earn-muted)] text-sm mb-6 max-w-sm leading-relaxed" data-testid="footer-tagline">
                  {t("footer.tagline")}
                </p>
              )}
              {/* TEST 3 — Social links: aria-label for icon-only anchors */}
              <div className="flex items-center gap-3">
                <a
                  href="https://www.facebook.com/Traveloure/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn("w-10 h-10 rounded-xl bg-[color:var(--earn-chip)] flex items-center justify-center transition-colors text-[color:var(--earn-muted)] hover:bg-[color:var(--earn-teal-wash)] hover:text-[color:var(--earn-teal-ink)]", FOCUS_RING)}
                  aria-label="Traveloure on Facebook (opens in new tab)"
                  data-testid="link-social-facebook"
                >
                  <Facebook className="w-5 h-5" aria-hidden="true" />
                </a>
                <a
                  href="https://x.com/Traveloure_"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn("w-10 h-10 rounded-xl bg-[color:var(--earn-chip)] flex items-center justify-center transition-colors text-[color:var(--earn-muted)] hover:bg-[color:var(--earn-teal-wash)] hover:text-[color:var(--earn-teal-ink)]", FOCUS_RING)}
                  aria-label="Traveloure on X / Twitter (opens in new tab)"
                  data-testid="link-social-twitter"
                >
                  <Twitter className="w-5 h-5" aria-hidden="true" />
                </a>
                <a
                  href="https://www.instagram.com/traveloure_"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn("w-10 h-10 rounded-xl bg-[color:var(--earn-chip)] flex items-center justify-center transition-colors text-[color:var(--earn-muted)] hover:bg-[color:var(--earn-teal-wash)] hover:text-[color:var(--earn-teal-ink)]", FOCUS_RING)}
                  aria-label="Traveloure on Instagram (opens in new tab)"
                  data-testid="link-social-instagram"
                >
                  <Instagram className="w-5 h-5" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Footer columns */}
            {visibleFooterSections({ blogFooter }).map((section) => (
              <div key={section.title}>
                <h3
                  className="mb-4 text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--earn-muted)]"
                  style={{ fontFamily: CHROME_MONO }}
                >
                  {tr(section.i18nKey, section.title)}
                </h3>
                <ul className="space-y-3 text-sm text-[color:var(--earn-muted)]">
                  {section.links.map((link) =>
                    link.href ? (
                      <li key={link.href}>
                        <Link
                          href={navEntryHref(link.href, link.defaultCity, defaultCityPath)}
                          className={cn("transition-colors hover:text-[color:var(--earn-teal-ink)] hover:underline underline-offset-2", FOCUS_RING)}
                          data-testid={`link-footer-${link.href.replace(/^\//, '').replace(/[/?=]/g, '-')}`}
                        >
                          {tr(link.i18nKey, link.label)}
                        </Link>
                      </li>
                    ) : (
                      // QA round 3 PR 2 (Leon, Nov 11, 2026): the footer's "Start a plan" gates on the start state like
                      // the nav's — with a plan (or while it loads) the Trip Strip is the way back, and the footer draws none.
                      navShowsStart && (
                        <li key={`action-${link.action}`}>
                          {/* E2: "Start a plan" starts a NEW plan in PlanEntry, never the bound plan's edit window. */}
                          <Link href={PLAN_START_HREF}
                            onClick={planStartClick(openNewPlan)}
                            className={cn("text-left transition-colors hover:text-[color:var(--earn-teal-ink)] hover:underline underline-offset-2", FOCUS_RING)}
                            data-testid="button-footer-start-plan"
                          >
                            {tr(link.i18nKey, link.label)}
                          </Link>
                        </li>
                      )
                    ),
                  )}
                </ul>
              </div>
            ))}
          </div>

          {/* Bottom Bar */}
          <div className="border-t border-[color:var(--earn-border)] mt-12 pt-8 flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-xs text-[color:var(--earn-faint)]" style={{ fontFamily: CHROME_MONO }}>
              {t("footer.rights", { year: new Date().getFullYear() })}
            </p>
            <div className="flex items-center gap-6 text-xs text-[color:var(--earn-faint)]" style={{ fontFamily: CHROME_MONO }}>
              {/* Ruling 60 Phase A: this pill read a hardcoded "English (US)" and would have
                  stayed English while the whole footer above it rendered Japanese. It now shows
                  the LIVE locale's endonym. The currency pill beside it is deliberately
                  untouched — currency display is explicitly OUT of ruling 60's scope. */}
              <span className="flex items-center gap-1.5" data-testid="text-footer-locale">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                {tCommon(`language.${locale}`, { lng: locale })}
              </span>
              <span>USD ($)</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
