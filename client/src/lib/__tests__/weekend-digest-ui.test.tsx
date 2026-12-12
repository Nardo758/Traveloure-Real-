/**
 * Weekend digest (#7, part 2): the settings card, the feed prompt and the unsubscribe page. No network: every
 * call goes through a stub fetcher.
 *
 *   U1  the prompt shows only when every condition holds; an unread setting is not "off"
 *   U2  dismissal is per city per device, and a broken store reads as not dismissed
 *   U3  the card: off, on, unverified, the saved line
 *   U4  the save: one PATCH, the server's refusal sentence, a failure with no sentence
 *   U5  the unsubscribe read is a GET that stops nothing; the four states
 *   U6  the stop is one POST with exactly { token }; a double press is one POST
 *   U7  the page's words per state; the token and the whole address never render
 *   U8  wiring: the route, the settings card and the feed prompt
 *
 * Run: node --import ./client/src/lib/__tests__/lc1-css-register.mjs --import tsx --test client/src/lib/__tests__/weekend-digest-ui.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { Router } from "wouter";
import { WEEKEND_DIGEST_COPY as COPY } from "@shared/weekend-digest";
import {
  WEEKEND_DIGEST_ROUTE,
  WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE,
  digestCardCity,
  digestMarketKeyForCity,
  digestPromptDismissed,
  digestSavedDate,
  digestSingleFlight,
  digestTokenFromSearch,
  dismissDigestPrompt,
  loadDigestUnsubscribe,
  saveWeekendDigest,
  shouldShowDigestPrompt,
  stopDigestByToken,
  type DigestUnsubscribeState,
  type WeekendDigestState,
} from "@/lib/weekend-digest";
import { WeekendDigestCardView } from "@/components/weekend-digest/WeekendDigestCard";
import { WeekendDigestPromptView } from "@/components/weekend-digest/WeekendDigestPrompt";
import { DIGEST_UNSUBSCRIBE_ERROR, WeekendDigestUnsubscribeView } from "@/pages/weekend-digest-unsubscribe";

(globalThis as any).React = React;
const ROOT = resolve(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const render = (node: React.ReactNode) => renderToString(<Router ssrPath="/">{node}</Router>);
const noop = () => {};

const CITIES = [{ marketKey: "kyoto", cityName: "Kyoto" }, { marketKey: "porto", cityName: "Porto" }];
const state = (over: Partial<WeekendDigestState> = {}): WeekendDigestState => ({
  enabled: false, marketKey: null, cityName: null, emailVerified: true, sentTo: "l***@example.com", nextSendDate: null, cities: CITIES, ...over,
});

type Call = { url: string; init?: RequestInit };
function stub(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? "not json" : JSON.stringify(body), { status });
  };
  return { calls, fetcher };
}

describe("weekend digest screens", () => {
  it("U1 the prompt's conditions", () => {
    const yes = { signedIn: true, state: state(), marketKey: "kyoto", dismissed: false };
    assert.equal(shouldShowDigestPrompt(yes), true);
    assert.equal(shouldShowDigestPrompt({ ...yes, signedIn: false }), false);
    assert.equal(shouldShowDigestPrompt({ ...yes, state: undefined }), false, "not read yet");
    assert.equal(shouldShowDigestPrompt({ ...yes, state: null }), false);
    assert.equal(shouldShowDigestPrompt({ ...yes, state: state({ enabled: true, marketKey: "porto" }) }), false, "already on, for any city");
    assert.equal(shouldShowDigestPrompt({ ...yes, state: state({ emailVerified: false }) }), false);
    assert.equal(shouldShowDigestPrompt({ ...yes, marketKey: null }), false);
    assert.equal(shouldShowDigestPrompt({ ...yes, dismissed: true }), false);
    assert.equal(digestMarketKeyForCity("Kyoto"), "kyoto");
    assert.equal(digestMarketKeyForCity(" kyoto "), "kyoto");
    assert.equal(digestMarketKeyForCity("Atlantis"), null);
    assert.equal(digestMarketKeyForCity(null), null);
  });

  it("U2 dismissal", () => {
    const map = new Map<string, string>();
    const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    assert.equal(digestPromptDismissed("kyoto", s), false);
    dismissDigestPrompt("kyoto", s);
    assert.equal(digestPromptDismissed("kyoto", s), true);
    assert.equal(digestPromptDismissed("porto", s), false, "per city");
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    assert.equal(digestPromptDismissed("kyoto", broken), false);
    assert.doesNotThrow(() => dismissDigestPrompt("kyoto", broken));
    assert.equal(digestPromptDismissed("kyoto", null), false);
  });

  it("U3 the card", () => {
    const off = render(<WeekendDigestCardView state={state()} city="kyoto" saving={false} savedDate={null} error={null} onToggle={noop} onCity={noop} />);
    assert.match(off, /data-state="off"/);
    assert.match(off, new RegExp(COPY.cardSwitch));
    assert.match(off, /aria-checked="false"/);
    assert.match(off, /Weekly before the weekend, Thursday evening in Kyoto time\./);
    assert.match(off, /l\*\*\*@example\.com/);
    assert.doesNotMatch(off, /weekend-digest-saved|weekend-digest-verify/);

    const on = render(<WeekendDigestCardView state={state({ enabled: true, marketKey: "porto", cityName: "Porto" })} city="porto" saving={false} savedDate="Thu, Dec 17" error={null} onToggle={noop} onCity={noop} />);
    assert.match(on, /aria-checked="true"/);
    assert.match(on, /Saved\. Your first digest goes out on Thu, Dec 17\./);
    assert.match(on, /Thursday evening in Porto time/);

    const unverified = render(<WeekendDigestCardView state={state({ emailVerified: false })} city="kyoto" saving={false} savedDate={null} error={null} onToggle={noop} onCity={noop} />);
    assert.match(unverified, new RegExp(COPY.verifyFirst));
    assert.match(unverified, /<button[^>]*role="switch"[^>]*\sdisabled=""/, "cannot be turned on without a verified address");
    // An unverified account that somehow has it on can still turn it off.
    const onUnverified = render(<WeekendDigestCardView state={state({ enabled: true, marketKey: "kyoto", emailVerified: false })} city="kyoto" saving={false} savedDate={null} error={null} onToggle={noop} onCity={noop} />);
    assert.doesNotMatch(onUnverified, /<button[^>]*role="switch"[^>]*\sdisabled=""/);
    // The saved line never shows while it is off, and an error is announced.
    const err = render(<WeekendDigestCardView state={state()} city="kyoto" saving={false} savedDate="Thu, Dec 17" error="That did not save. Try again." onToggle={noop} onCity={noop} />);
    assert.doesNotMatch(err, /weekend-digest-saved/);
    assert.match(err, /role="alert"[^>]*>That did not save\. Try again\./);

    assert.equal(digestCardCity(state(), null), "kyoto");
    assert.equal(digestCardCity(state({ marketKey: "porto" }), null), "porto");
    assert.equal(digestCardCity(state({ marketKey: "porto" }), "kyoto"), "kyoto");
    assert.equal(digestCardCity(state({ marketKey: "porto" }), "atlantis"), "porto");
    assert.equal(digestCardCity(state({ cities: [] }), null), null);
    assert.equal(digestSavedDate("2026-12-17"), "Thu, Dec 17");
    assert.equal(digestSavedDate(null), null);
    assert.equal(digestSavedDate("soon"), null);
  });

  it("U4 the save", async () => {
    const ok = stub(200, state({ enabled: true, marketKey: "kyoto", cityName: "Kyoto", nextSendDate: "2026-12-17" }));
    const saved = await saveWeekendDigest({ enabled: true, marketKey: "kyoto", source: "feed_prompt" }, ok.fetcher);
    assert.equal(saved.ok && saved.state.enabled, true);
    assert.equal(ok.calls.length, 1);
    assert.equal(ok.calls[0].url, WEEKEND_DIGEST_ROUTE);
    assert.equal(ok.calls[0].init?.method, "PATCH");
    assert.deepEqual(JSON.parse(String(ok.calls[0].init?.body)), { enabled: true, marketKey: "kyoto", source: "feed_prompt" });

    assert.deepEqual(await saveWeekendDigest({ enabled: true, marketKey: "kyoto" }, stub(409, { message: COPY.verifyFirst, reason: "unverified_email" }).fetcher), { ok: false, message: COPY.verifyFirst });
    assert.deepEqual(await saveWeekendDigest({ enabled: true }, stub(500, { message: "stack trace" }).fetcher), { ok: false, message: null }, "a server error's text is not shown");
    assert.deepEqual(await saveWeekendDigest({ enabled: false }, stub(200, undefined).fetcher), { ok: false, message: null });
    assert.deepEqual(await saveWeekendDigest({ enabled: false }, async () => { throw new Error("offline"); }), { ok: false, message: null });
  });

  it("U5 the unsubscribe read", async () => {
    const sub = stub(200, { status: "subscribed", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com" });
    assert.deepEqual(await loadDigestUnsubscribe("tok en", sub.fetcher), { kind: "confirm", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com", posting: false });
    assert.equal(sub.calls.length, 1);
    assert.equal(sub.calls[0].url, `${WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE}?token=tok%20en`);
    assert.equal(sub.calls[0].init?.method, "GET");
    assert.equal(sub.calls[0].init?.body, undefined);

    assert.deepEqual(await loadDigestUnsubscribe("t", stub(200, { status: "already", cityName: null, marketKey: null, maskedEmail: "l***@example.com" }).fetcher), { kind: "already", cityName: null, marketKey: null });
    assert.deepEqual(await loadDigestUnsubscribe("t", stub(400, { status: "invalid" }).fetcher), { kind: "invalid" });
    assert.deepEqual(await loadDigestUnsubscribe("t", stub(500, {}).fetcher), { kind: "error", step: "load" });
    assert.deepEqual(await loadDigestUnsubscribe("t", stub(200, { status: "something" }).fetcher), { kind: "error", step: "load" });
    // No token: a link that does not work, and no request at all.
    const none = stub(200, {});
    assert.deepEqual(await loadDigestUnsubscribe(null, none.fetcher), { kind: "invalid" });
    assert.equal(none.calls.length, 0);
    assert.equal(digestTokenFromSearch("?token=abc.def"), "abc.def");
    assert.equal(digestTokenFromSearch("?token=%20"), null);
    assert.equal(digestTokenFromSearch(""), null);
  });

  it("U6 the stop", async () => {
    const done = stub(200, { status: "done", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com" });
    assert.deepEqual(await stopDigestByToken("abc.def", done.fetcher), { kind: "done", cityName: "Kyoto", marketKey: "kyoto" });
    assert.equal(done.calls[0].url, WEEKEND_DIGEST_UNSUBSCRIBE_ROUTE, "the token is in the body, not the address");
    assert.equal(done.calls[0].init?.method, "POST");
    assert.deepEqual(JSON.parse(String(done.calls[0].init?.body)), { token: "abc.def" });
    assert.deepEqual(await stopDigestByToken("t", stub(200, { status: "already" }).fetcher), { kind: "already", cityName: null, marketKey: null });
    assert.deepEqual(await stopDigestByToken("t", stub(400, { status: "invalid" }).fetcher), { kind: "invalid" });
    assert.deepEqual(await stopDigestByToken("t", stub(429, {}).fetcher), { kind: "error", step: "stop" });
    assert.deepEqual(await stopDigestByToken("t", stub(200, { status: "subscribed" }).fetcher), { kind: "error", step: "stop" }, "a stop that did not stop is not shown as done");

    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const once = digestSingleFlight(async () => { runs += 1; await gate; return "x"; });
    const first = once();
    const second = once();
    release();
    assert.deepEqual([await first, await second], ["x", undefined]);
    assert.equal(runs, 1);
    assert.equal(await once(), "x", "free again after it settles");
  });

  it("U7 the page", () => {
    const page = (s: DigestUnsubscribeState) => render(<WeekendDigestUnsubscribeView state={s} onStop={noop} onRetry={noop} />);
    const confirm = page({ kind: "confirm", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com", posting: false });
    assert.match(confirm, /Stop the weekend digest\?/);
    assert.match(confirm, /You will get no more weekend digest emails for Kyoto at l\*\*\*@example\.com\./);
    assert.match(confirm, /data-testid="digest-unsubscribe-button"[^>]*>Unsubscribe</);
    assert.match(confirm, new RegExp(COPY.stopNote));
    assert.match(page({ kind: "confirm", cityName: "Kyoto", marketKey: "kyoto", maskedEmail: "l***@example.com", posting: true }), /<button[^>]*disabled[^>]*data-testid="digest-unsubscribe-button"/);
    // With no city or address on file the sentence is left out; the button stays.
    const bare = page({ kind: "confirm", cityName: null, marketKey: null, maskedEmail: "", posting: false });
    assert.doesNotMatch(bare, /digest-unsubscribe-body/);
    assert.match(bare, /digest-unsubscribe-button/);

    const done = page({ kind: "done", cityName: "Kyoto", marketKey: "kyoto" });
    assert.match(done, /You are unsubscribed/);
    assert.match(done, /href="\/settings"[^>]*>Turn it back on</);
    assert.match(done, /href="\/discover\/location\/kyoto"[^>]*>Go to Kyoto</);
    assert.doesNotMatch(done, /digest-unsubscribe-button/);

    const already = page({ kind: "already", cityName: null, marketKey: null });
    assert.match(already, /You are already unsubscribed/);
    assert.match(already, /Nothing more to do\./);
    assert.doesNotMatch(already, /Turn it back on|Go to /);

    const invalid = page({ kind: "invalid" });
    assert.match(invalid, /This link does not work/);
    assert.match(invalid, /href="\/settings"[^>]*>Sign in</);
    assert.doesNotMatch(invalid, /digest-unsubscribe-button/);

    const error = page({ kind: "error", step: "stop" });
    assert.match(error, new RegExp(DIGEST_UNSUBSCRIBE_ERROR));
    assert.match(error, /digest-unsubscribe-retry/);
    for (const html of [confirm, done, already, invalid, error]) {
      assert.doesNotMatch(html, /token|leon@|—/);
    }

    const prompt = render(<WeekendDigestPromptView cityName="Kyoto" phase="ask" error={null} onYes={noop} onNo={noop} />);
    assert.match(prompt, /Get Kyoto weekend events by email/);
    assert.match(prompt, />Send me the digest</);
    assert.match(prompt, />Not now</);
    const promptDone = render(<WeekendDigestPromptView cityName="Kyoto" phase="done" error={null} onYes={noop} onNo={noop} />);
    assert.match(promptDone, /You are in\. Change the city or stop the digest in settings\./);
    assert.doesNotMatch(promptDone, /weekend-digest-prompt-yes/);
  });

  it("U8 wiring", () => {
    const app = read("client/src/App.tsx");
    assert.match(app, /<Route path="\/email\/weekend-digest\/unsubscribe">\s*<Layout><WeekendDigestUnsubscribePage \/><\/Layout>/);
    // The address the email's link uses is the address the page is mounted at.
    assert.match(read("server/services/weekend-digest-token.ts"), /\/email\/weekend-digest\/unsubscribe\?token=/);
    assert.match(read("client/src/pages/r3-settings.tsx"), /<WeekendDigestCard \/>/);
    // The prompt rides the unfiltered feed; since the planning-board merge it also stands down while plain-search
    // results replace that feed, like the rows beside it.
    assert.match(read("client/src/pages/discover-location.tsx"), /spineFilter === "all" && (!plainShown && )?<WeekendDigestPrompt city=\{city\} \/>/);
    // The screens never name an account: no id is sent from the client.
    for (const file of ["client/src/lib/weekend-digest.ts", "client/src/components/weekend-digest/WeekendDigestCard.tsx", "client/src/components/weekend-digest/WeekendDigestPrompt.tsx"]) {
      assert.doesNotMatch(read(file), /userId/);
    }
  });
});
