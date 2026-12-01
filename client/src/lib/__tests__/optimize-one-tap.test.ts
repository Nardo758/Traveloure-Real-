/**
 * One-tap saved-card pay for Optimize (ledger `2026-11-30-optimize-one-tap`).
 *
 * O1 the cell: one-tap ONLY for a priced run, a vaulted default, and a method a click may confirm; every other
 *    combination keeps the sheet cell (a covered/disabled/loading quote never offers a charge)
 * O2 the CTA carries the SERVER's amount, formatted — and refuses to invent one (disabled, covered, zero, absent)
 * O3 the Apple-Pay carve-out is the SHARED predicate, not a second copy of "not apple_pay"
 * O4 the panel: the press sends `useSavedCard` only from the one-tap cell, keeps the double-tap guard, falls back to
 *    the sheet when the card vanished, says "declined" in place, and leaves the stamped sheet line untouched
 * O5 the one-tap note reuses the already-ruled sentence instead of inventing a second promise
 *
 * Run: npx tsx --test client/src/lib/__tests__/optimize-one-tap.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { optimizePayCell, oneTapCtaLabel, PAY_WITH_SAVED_CARD, USE_DIFFERENT_CARD, CARD_DECLINED } from "../optimize-one-tap";
import { savedMethodConfirmsOnClick, ON_SESSION_CLICK_NOTE } from "@shared/saved-payment-method";

const here = path.dirname(fileURLToPath(import.meta.url));
const panelRaw = readFileSync(path.join(here, "../../components/r3/OptimizePayPanel.tsx"), "utf8");
/** Comments are prose: a count or a "does not contain" only means something against the CODE. */
const stripComments = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
const panel = stripComments(panelRaw);
const FEE = { complexityTier: "standard", feeCents: 599, currency: "USD", aiDisabled: false, coveredByTripPass: false };

describe("O1 the cell", () => {
  it("offers one tap only for a priced run with a clickable vaulted default", () => {
    assert.equal(optimizePayCell({ priced: true, hasSavedCard: true, confirmsOnClick: true }), "one_tap");
  });
  it("keeps the sheet cell when the quote is not priced (covered, disabled, still loading)", () => {
    assert.equal(optimizePayCell({ priced: false, hasSavedCard: true, confirmsOnClick: true }), "sheet");
  });
  it("keeps the sheet cell with no vaulted default", () => {
    assert.equal(optimizePayCell({ priced: true, hasSavedCard: false, confirmsOnClick: true }), "sheet");
  });
  it("keeps the sheet cell for a saved method a click may NOT confirm (Apple Pay)", () => {
    assert.equal(optimizePayCell({ priced: true, hasSavedCard: true, confirmsOnClick: false }), "sheet");
    assert.equal(savedMethodConfirmsOnClick({ wallet: "apple_pay" }), false, "the predicate is the carve-out");
    assert.equal(savedMethodConfirmsOnClick({ wallet: "google_pay" }), true);
    assert.equal(savedMethodConfirmsOnClick(null), false);
  });
});

describe("O2 the amount is the server's", () => {
  it("labels the press with the quote, in its currency", () => {
    assert.equal(oneTapCtaLabel(FEE), "Pay $5.99");
    assert.equal(oneTapCtaLabel({ ...FEE, feeCents: 1200, currency: "EUR" }), "Pay €12.00");
  });
  it("invents no amount when there is no price to pay", () => {
    assert.equal(oneTapCtaLabel(null), null);
    assert.equal(oneTapCtaLabel(undefined), null);
    assert.equal(oneTapCtaLabel({ ...FEE, aiDisabled: true }), null);
    assert.equal(oneTapCtaLabel({ ...FEE, coveredByTripPass: true }), null);
    assert.equal(oneTapCtaLabel({ ...FEE, feeCents: 0 }), null);
    assert.equal(oneTapCtaLabel({ ...FEE, feeCents: Number.NaN }), null);
  });
  it("holds no fee literal and no /100 in the module (the format helper owns the division)", () => {
    const src = readFileSync(path.join(here, "../optimize-one-tap.ts"), "utf8");
    assert.doesNotMatch(src, /599/);
    assert.doesNotMatch(src, /\/\s*100\b/);
    assert.equal(oneTapCtaLabel(FEE), PAY_WITH_SAVED_CARD("$5.99"), "the label is the constant around the formatted amount");
  });
});

describe("O3 the panel's one-tap path", () => {
  it("reads the vaulted card through the ONE shared hook, gated on the panel being open", () => {
    assert.match(panel, /useSavedPayment\(open\)/);
    assert.match(panel, /optimizePayCell\(\{/);
    assert.match(panel, /formatCardLabel\(saved\.defaultCard\)/);
    assert.match(panel, /savedMethodConfirmsOnClick\(saved\.defaultCard\)/);
    assert.doesNotMatch(panel, /apple_pay/, "the carve-out is the shared predicate, never an inline literal");
  });

  it("sends useSavedCard from the one-tap press and nowhere else", () => {
    assert.match(panel, /const start = \(\) => requestPay\(false\)/);
    assert.match(panel, /const paySaved = \(\) => requestPay\(true\)/);
    assert.match(panel, /\.\.\.\(useSavedCard \? \{ useSavedCard: true \} : \{\}\)/);
    // exactly one call site posts the flag, inside requestPay
    assert.equal((panel.match(/useSavedCard: true/g) ?? []).length, 1);
  });

  it("keeps ONE press = ONE request: a synchronous ref guard before the gate call", () => {
    const requestPay = panel.slice(panel.indexOf("async function requestPay"), panel.indexOf("const start = () => requestPay(false)"));
    assert.match(requestPay, /if \(inFlight\.current\) return;/, "the guard flips synchronously, not after a re-render");
    assert.equal((requestPay.match(/requestOptimizationGate\(/g) ?? []).length, 1, "the press calls the gate once");
    assert.match(panel, /const inFlight = useRef\(false\)/);
    assert.match(panel, /inFlight\.current = next;/, "setWorking owns the ref, so no branch can leave it stuck true");
  });

  it("falls back to the sheet exactly once when the card vanished, and never loops", () => {
    assert.match(panel, /outcome\.kind === "no_saved_card" && useSavedCard[\s\S]{0,120}await requestPay\(false\)/);
    assert.doesNotMatch(panel, /requestPay\(true\)[\s\S]{0,80}requestPay\(true\)/, "a saved-card retry cannot recurse into itself");
  });

  it("says the card was declined in place, with the press left usable", () => {
    assert.match(panel, /outcome\.kind === "card_declined"[\s\S]{0,160}setError\(outcome\.message\)[\s\S]{0,80}setWorking\(false\)/);
    assert.ok(CARD_DECLINED.length > 0);
    // the DECLINE branch never tells the payer to go and add a card
    const decline = panel.slice(panel.indexOf('outcome.kind === "card_declined"'), panel.indexOf('outcome.kind === "no_saved_card"'));
    assert.doesNotMatch(decline, /Add a payment method/, "a decline is never dressed as 'no card'");
  });

  it("draws the card cell and the escape hatch only when the one-tap cell is on", () => {
    assert.match(panel, /data-testid="r3-pay-saved-card"/);
    assert.match(panel, /data-testid="r3-pay-use-different"/);
    assert.match(panel, /\{USE_DIFFERENT_CARD\}/);
    assert.match(panel, /onClick=\{oneTapLabel \? paySaved : start\}/);
  });

  it("leaves the sheet path's stamped line untouched", () => {
    assert.match(panel, /OPTIMIZE_PAY_LINE/);
    assert.match(panel, /\{oneTapLabel\s*\?\s*ON_SESSION_CLICK_NOTE\s*:\s*state === "paid"\s*\?\s*OPTIMIZE_PAY_LINE/);
  });

  it("clears the busy state when the sheet reports an error (no stuck spinner after a decline)", () => {
    assert.match(panel, /onError=\{\(err\) => \{[\s\S]{0,240}setError\(err\);[\s\S]{0,80}setWorking\(false\);/);
  });
});

describe("O5 the note is the ruled sentence, not a new one", () => {
  it("reuses ON_SESSION_CLICK_NOTE", () => {
    assert.match(panel, /ON_SESSION_CLICK_NOTE/);
    assert.equal(ON_SESSION_CLICK_NOTE.includes("confirms the charge while you are here"), true);
  });
  it("marks every new string DRAFT", () => {
    assert.match(PAY_WITH_SAVED_CARD("$5.99"), /^Pay \$5\.99$/);
    assert.equal(USE_DIFFERENT_CARD, "Use a different card");
    assert.match(CARD_DECLINED, /declined/);
    const src = readFileSync(path.join(here, "../optimize-one-tap.ts"), "utf8");
    assert.ok((src.match(/DRAFT/g) ?? []).length >= 5, "each new string carries a DRAFT marker");
  });
});
