/**
 * Dec 10 2026: a plan bought as a ready-made shows the ready-made's photo and credit, who built it, its transport
 * line and Good to know list, and each stop's stored details. A ready-made is never added to a plan.
 * Run: npx tsx --test client/src/components/plancard/__tests__/ready-made-plan-card.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
// tsconfig keeps `jsx: preserve`; under tsx the classic runtime needs React in scope.
(globalThis as any).React = React;
import { ReadyMadePlanCardView, stopDetailRows, type BoughtReadyMade } from "../../plan/ReadyMadePlanCard";
import { readyMadeHref } from "../../bento/BentoCardActions";
import { tileAction } from "../../../lib/bento-action-state";

const full: BoughtReadyMade = {
  id: "rm-1",
  title: "Three days in Kyoto",
  builtBy: "Aiko",
  heroImageUrl: "/hero.jpg",
  heroImageCredit: { author: "A. Sato", authorUrl: null, licence: "CC BY 4.0", licenceUrl: null, source: "Wikimedia Commons", sourceUrl: null },
  transport: { state: "included", pickupType: null, note: null, pickupPlace: null },
  goodToKnow: ["Best from April to November."],
};

describe("the bought plan's ready-made card", () => {
  it("C1 draws the photo with its credit, built by, transport and Good to know", () => {
    const html = renderToString(<ReadyMadePlanCardView listing={full} />);
    assert.match(html, /data-testid="ready-made-plan-hero"/);
    assert.match(html, /A\. Sato/);
    assert.match(html, /Built by Aiko, local expert/);
    assert.match(html, /Included\. Transport between stops is included\./);
    assert.match(html, /Best from April to November\./);
  });
  it("C2 hides every row nobody stored, and draws nothing at all when nothing is stored", () => {
    const html = renderToString(<ReadyMadePlanCardView listing={{ ...full, heroImageUrl: null, heroImageCredit: null, transport: null, goodToKnow: null }} />);
    assert.doesNotMatch(html, /ready-made-plan-hero/);
    assert.doesNotMatch(html, /ready-made-plan-good-to-know/);
    assert.match(html, /Built by Aiko/);
    assert.equal(renderToString(<ReadyMadePlanCardView listing={{ ...full, builtBy: null, heroImageUrl: null, heroImageCredit: null, transport: null, goodToKnow: null }} />), "");
    assert.equal(renderToString(<ReadyMadePlanCardView listing={null} />), "");
  });
  it("C3 a photo with no stored credit is not drawn", () => {
    const html = renderToString(<ReadyMadePlanCardView listing={{ ...full, heroImageCredit: null }} />);
    assert.doesNotMatch(html, /ready-made-plan-hero/);
  });
  it("C3b a photo whose credit names no licence is not drawn (the one photo rule)", () => {
    const html = renderToString(<ReadyMadePlanCardView listing={{ ...full, heroImageCredit: { ...full.heroImageCredit!, licence: null } }} />);
    assert.doesNotMatch(html, /ready-made-plan-hero/);
  });
  it("C4 stop details: only the stored rows, in order", () => {
    assert.deepEqual(
      stopDetailRows({ description: " A lane. ", stopLengthMinutes: 90, pickupPoint: "Lobby", dropOffPoint: "" }).map((r) => [r.label, r.value]),
      [
        ["About this stop", "A lane."],
        ["Time here", "1 hr 30 min"],
        ["Pickup point", "Lobby"],
      ],
    );
    assert.deepEqual(stopDetailRows({}), []);
    assert.deepEqual(stopDetailRows(null), []);
  });
});

describe("the stop sheet on a bought ready-made", () => {
  // The sheet draws in a portal, which a server render does not reach, so this pins the source rule.
  it("C7 the not-checked line is hidden only when the stop has stored details", () => {
    const src = readFileSync("client/src/components/plan/ItemSheet.tsx", "utf8");
    assert.match(src, /props\.stopDetails\?\.length \? null : \(/);
  });
});

describe("a ready-made is never added to a plan", () => {
  it("C5 the feed tile link uses the listing's own id, never the tile's prefixed id", () => {
    assert.equal(readyMadeHref({ id: "package-city-wide-42", data: { id: "42" } }), "/ready-made/42");
    assert.equal(readyMadeHref({ id: "package-42", data: {} }), "/ready-made/42");
    assert.equal(readyMadeHref({ id: "package-city-wide-42", data: {} }), "/ready-made/42");
    assert.equal(tileAction({ kind: "package", id: "package-city-wide-42", data: {} } as any)?.href, "/ready-made/42");
  });
  it("C6 the tile's action row has no Add slot for a package, and the card passes no add (Ask an expert stays)", () => {
    const actions = readFileSync("client/src/components/bento/BentoCardActions.tsx", "utf8");
    assert.match(actions, /slots=\{isPackage \? \["book", "details"\] : \["add", "book", "details"\]\}/);
    const card = readFileSync("client/src/components/details/ReadyMadeDetails.tsx", "utf8");
    assert.doesNotMatch(card, /\badd:/);
    assert.match(card, /\bask: expertAvailable/);
    assert.doesNotMatch(card, /onAdd/);
  });
});
