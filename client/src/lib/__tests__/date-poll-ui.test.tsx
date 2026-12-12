/**
 * Group date polls, part 2: the client (board-group-date-polls).
 *
 * Pure renders with react-dom/server and the guest load and send flow driven by a fake fetch and a fake
 * storage. No network, no database, no browser.
 *
 * Run: npx tsx --test client/src/lib/__tests__/date-poll-ui.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { datePollGuestView, datePollOwnerView, type DatePollRows } from "@shared/date-poll";
import { DatePollClosedView, DatePollVoteView } from "@/components/plan/DatePollCard";
import { DatePollPickedView, DatePollResultsView, DatePollStartView } from "@/components/r3/DatePollSheet";
import {
  DATE_POLL_COPY as COPY,
  loadGuestPoll,
  pollDraftProblem,
  pollManageStorageKey,
  pollOptionLabel,
  pollOptionRemovable,
  pollPickState,
  pollVoteBody,
  pollVoteProblem,
  pollVotedYesToPick,
  sendGuestVotes,
  POLL_MANAGE_HEADER,
  type PollKeyStore,
} from "@/lib/date-poll";

// tsconfig keeps JSX in "preserve"; the tsx transform's classic runtime reads the global React.
(globalThis as any).React = React;

const DOT = String.fromCharCode(0xb7);
const NOW = new Date("2027-03-01T12:00:00Z");

const ROWS: DatePollRows = {
  poll: { id: "poll-1", closesAt: "2027-03-20T23:59:59Z", closedAt: null, pickedOptionId: null },
  options: [
    { id: "opt-a", position: 0, startDate: "2027-04-09", endDate: "2027-04-12", startTime: null },
    { id: "opt-b", position: 1, startDate: "2027-04-16", endDate: "2027-04-19", startTime: null },
    { id: "opt-c", position: 2, startDate: "2027-04-30", endDate: "2027-05-03", startTime: null },
  ],
  voters: [
    { id: "v1", name: "Priya Shah" },
    { id: "v2", name: "Tom Okafor" },
    { id: "v3", name: "Lena Brandt" },
    { id: "v4", name: "Marcus Webb" },
  ],
  votes: [
    { voterId: "v1", optionId: "opt-a", answer: "yes" },
    { voterId: "v2", optionId: "opt-a", answer: "yes" },
    { voterId: "v3", optionId: "opt-a", answer: "maybe" },
    { voterId: "v4", optionId: "opt-a", answer: "no" },
    { voterId: "v1", optionId: "opt-b", answer: "yes" },
    { voterId: "v3", optionId: "opt-b", answer: "no" },
  ],
};

function text(html: string): string {
  return html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

function ownerView(blockedOptionId: string | null = null) {
  return datePollOwnerView(ROWS, {
    now: NOW,
    consequenceFor: (option) =>
      blockedOptionId && option.startDate === "2027-04-16"
        ? {
            movedStops: 0,
            blocked: {
              stopId: "stop-9",
              title: "Kaiseki dinner",
              dateKey: "2027-04-10",
              message: "Kaiseki dinner is booked for Sat 10 Apr. Change the booking before you pick these dates.",
            },
          }
        : { movedStops: option.startDate === "2027-04-30" ? 2 : 0, blocked: null },
  });
}

function memoryStore(): PollKeyStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

/** A stand-in for the two guest rails. It knows one edit key and answers the way the server does. */
function fakeServer(opts: { closed?: boolean; status?: number; error?: string } = {}) {
  const calls: Call[] = [];
  const KEY = "edit-key-123";
  let mine: any = null;
  const poll = () => datePollGuestView(ROWS, { showNames: false, now: NOW });
  const fetch = async (url: string, init: any = {}) => {
    const call: Call = { url, method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const respond = (status: number, json: any) => ({ ok: status >= 200 && status < 300, status, json: async () => json });
    if (call.method === "GET") {
      const known = call.headers[POLL_MANAGE_HEADER] === KEY && mine;
      return respond(200, known ? { poll: poll(), mine } : { poll: poll() });
    }
    if (opts.closed) return respond(409, { error: "voting_closed", message: "Voting is closed." });
    if (opts.status) return respond(opts.status, { error: opts.error ?? "x" });
    if (call.method === "PUT" && call.headers[POLL_MANAGE_HEADER] !== KEY) return respond(404, { error: "Not found" });
    mine = { name: call.body.name, email: call.body.email ?? null, marketingOptIn: call.body.marketingOptIn === true, votes: call.body.votes };
    return respond(call.method === "POST" ? 201 : 200, call.method === "POST" ? { poll: poll(), mine, manageKey: KEY } : { poll: poll(), mine });
  };
  return { calls, fetch, KEY };
}

describe("date poll labels", () => {
  it("writes a range, a range across months, one day and a day with a time", () => {
    assert.equal(pollOptionLabel({ startDate: "2027-04-09", endDate: "2027-04-12" }), "Fri 9 to Mon 12 Apr");
    assert.equal(pollOptionLabel({ startDate: "2027-04-30", endDate: "2027-05-03" }), "Fri 30 Apr to Mon 3 May");
    assert.equal(pollOptionLabel({ startDate: "2027-06-12", endDate: "2027-06-12" }), "Sat 12 Jun");
    assert.equal(pollOptionLabel({ startDate: "2027-06-12", endDate: "2027-06-12", startTime: "19:00" }), `Sat 12 Jun ${DOT} 19:00`);
  });
});

describe("guest voting", () => {
  const poll = datePollGuestView(ROWS, { showNames: false, now: NOW });

  it("draws Yes, Maybe and Can't on every option and marks the answer the guest picked", () => {
    const html = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="Autumn in Kyoto" name="Jo" draft={{ "opt-a": "yes", "opt-b": "no" }} />);
    assert.equal(count(html, 'data-testid="date-poll-option"'), 3);
    for (const answer of ["yes", "maybe", "no"]) assert.equal(count(html, `data-testid="date-poll-vote-${answer}"`), 3);
    const labels = text(html);
    assert.equal(count(labels, " Yes Maybe Can't "), 3);
    assert.equal(count(html, 'aria-pressed="true"'), 2);
    assert.match(html, /aria-pressed="true"[^>]*data-testid="date-poll-vote-yes"/);
    assert.match(html, /aria-pressed="true"[^>]*data-testid="date-poll-vote-no"/);
    assert.match(labels, /Maya is picking dates for Autumn in Kyoto\. Vote on each option\./);
    assert.match(labels, /Voting closes /);
    assert.match(labels, new RegExp(`2 yes ${DOT} 1 maybe ${DOT} 1 can't`));
    assert.match(labels, /Send my votes/);
  });

  it("uses the email line that promises no email, and offers the news tick only with an email, unticked", () => {
    const empty = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="P" />);
    assert.match(text(empty), /Optional\. We only use it to reach you about this plan\./);
    assert.doesNotMatch(empty, /date-poll-marketing/);
    const withEmail = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="P" email="jo@example.com" />);
    assert.match(withEmail, /data-testid="date-poll-marketing"/);
    assert.doesNotMatch(withEmail, /<input[^>]*checked[^>]*data-testid="date-poll-marketing"/);
  });

  it("needs a name and one answer before the votes can be sent", () => {
    const ids = ["opt-a", "opt-b", "opt-c"];
    assert.equal(pollVoteProblem({ name: "", draft: { "opt-a": "yes" }, optionIds: ids }), COPY.needNameAndVote);
    assert.equal(pollVoteProblem({ name: "Jo", draft: {}, optionIds: ids }), COPY.needNameAndVote);
    assert.equal(pollVoteProblem({ name: "Jo", draft: { "opt-a": "maybe" }, optionIds: ids }), null);
    const blocked = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="P" />);
    assert.match(blocked, /<button[^>]* disabled=""[^>]*data-testid="date-poll-submit"/);
  });

  it("sends only the name, the answers for live options, and an email with its opt-in when one is given", () => {
    const ids = ["opt-a", "opt-b"];
    assert.deepEqual(pollVoteBody({ name: " Jo ", email: "", marketing: true, draft: { "opt-a": "yes", gone: "no" }, optionIds: ids }), {
      name: "Jo",
      votes: [{ optionId: "opt-a", answer: "yes" }],
    });
    assert.deepEqual(pollVoteBody({ name: "Jo", email: " jo@example.com ", marketing: false, draft: { "opt-b": "no" }, optionIds: ids }), {
      name: "Jo",
      email: "jo@example.com",
      marketingOptIn: false,
      votes: [{ optionId: "opt-b", answer: "no" }],
    });
  });

  it("shows counts and no buttons once voting is closed", () => {
    const closed = datePollGuestView({ ...ROWS, poll: { ...ROWS.poll, closesAt: "2027-02-01T00:00:00Z" } }, { showNames: false, now: NOW });
    assert.equal(closed.state, "voting_closed");
    const html = renderToString(<DatePollVoteView poll={closed} ownerName="Maya" planTitle="P" />);
    assert.match(text(html), /Voting is closed\. Maya is picking the dates\./);
    assert.doesNotMatch(html, /date-poll-vote-/);
    assert.doesNotMatch(html, /date-poll-form/);
    assert.match(html, /date-poll-counts/);
  });
});

describe("the edit key", () => {
  it("keeps the key from the first send in a bucket named by the poll, then updates with it", async () => {
    const server = fakeServer();
    const store = memoryStore();

    const first = await loadGuestPoll({ token: "tok", fetch: server.fetch, store });
    assert.equal(first?.key, null);
    assert.equal(first?.state.mine, undefined);
    assert.equal(server.calls.length, 1);

    const body = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "yes" }, optionIds: ["opt-a", "opt-b", "opt-c"] });
    const sent = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: server.fetch, store });
    assert.equal(sent.kind, "saved");
    assert.equal(server.calls[1].method, "POST");
    assert.equal(server.calls[1].headers[POLL_MANAGE_HEADER], undefined);
    assert.equal(store.data.get(pollManageStorageKey("poll-1")), server.KEY);
    assert.equal(store.data.size, 1);

    // A later visit in the same browser gets its own votes back.
    const again = await loadGuestPoll({ token: "tok", fetch: server.fetch, store });
    assert.equal(again?.key, server.KEY);
    assert.deepEqual(again?.state.mine?.votes, [{ optionId: "opt-a", answer: "yes" }]);
    assert.equal(server.calls[3].headers[POLL_MANAGE_HEADER], server.KEY);

    const changed = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "no", "opt-b": "yes" }, optionIds: ["opt-a", "opt-b", "opt-c"] });
    const updated = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: again!.key, body: changed, fetch: server.fetch, store });
    assert.equal(updated.kind, "saved");
    const put = server.calls[server.calls.length - 1];
    assert.equal(put.method, "PUT");
    assert.equal(put.headers[POLL_MANAGE_HEADER], server.KEY);
    assert.equal(put.url, "/api/plan-share/tok/date-poll/votes");
    assert.deepEqual(updated.kind === "saved" ? updated.state.mine?.votes : null, changed.votes);
    assert.equal(updated.kind === "saved" ? updated.key : null, server.KEY);
  });

  it("the key never rides in a URL or a body", async () => {
    const server = fakeServer();
    const store = memoryStore();
    const body = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "yes" }, optionIds: ["opt-a"] });
    await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: server.fetch, store });
    await loadGuestPoll({ token: "tok", fetch: server.fetch, store });
    await sendGuestVotes({ token: "tok", pollId: "poll-1", key: server.KEY, body, fetch: server.fetch, store });
    for (const call of server.calls) {
      assert.ok(!call.url.includes(server.KEY));
      assert.ok(!JSON.stringify(call.body ?? {}).includes(server.KEY));
    }
  });

  it("drops a key that no longer names a vote on this poll", async () => {
    const server = fakeServer();
    const store = memoryStore();
    store.setItem(pollManageStorageKey("poll-1"), "stale-key");
    const loaded = await loadGuestPoll({ token: "tok", fetch: server.fetch, store });
    assert.equal(loaded?.key, null);
    assert.equal(store.data.size, 0);
  });

  it("shows the closed state, not an error, when voting ended while the form was open", async () => {
    const server = fakeServer({ closed: true });
    const body = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "yes" }, optionIds: ["opt-a"] });
    const result = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: server.fetch, store: memoryStore() });
    assert.equal(result.kind, "closed");
  });

  it("says to wait on a rate limit and says the poll is full at the vote limit", async () => {
    const body = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "yes" }, optionIds: ["opt-a"] });
    const limited = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: fakeServer({ status: 429 }).fetch, store: null });
    assert.deepEqual(limited, { kind: "error", message: "Too many tries. Wait a few minutes and try again." });
    const full = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: fakeServer({ status: 409, error: "voter_cap" }).fetch, store: null });
    assert.deepEqual(full, { kind: "error", message: "This poll has reached its vote limit." });
  });

  it("still votes in a browser with no storage", async () => {
    const server = fakeServer();
    const body = pollVoteBody({ name: "Jo", email: "", marketing: false, draft: { "opt-a": "yes" }, optionIds: ["opt-a"] });
    const sent = await sendGuestVotes({ token: "tok", pollId: "poll-1", key: null, body, fetch: server.fetch, store: null });
    assert.equal(sent.kind, "saved");
  });
});

describe("guest privacy", () => {
  const VOTERS = ROWS.voters.map((voter, i) => ({ ...voter, email: `guest${i}@example.com`, manageTokenSha256: `hash-${i}` }));
  const rows: DatePollRows = { ...ROWS, voters: VOTERS };

  it("with the switch off a guest sees counts and no name at all", () => {
    const poll = datePollGuestView(rows, { showNames: false, now: NOW });
    const html = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="P" />);
    const all = text(html);
    for (const word of ["Priya", "Tom", "Lena", "Marcus", "Shah", "Okafor", "Brandt", "Webb", "@example.com", "hash-"]) {
      assert.ok(!html.includes(word), `${word} must not be on the guest page`);
    }
    assert.doesNotMatch(html, /date-poll-yes-names/);
    assert.match(all, /Other guests see vote counts only\. Your name is shown to the plan owner\./);
    assert.match(all, new RegExp(`2 yes ${DOT} 1 maybe ${DOT} 1 can't`));
  });

  it("with the switch on a guest sees Yes first names only, never a Maybe or Can't name, a last name or an email", () => {
    const poll = datePollGuestView(rows, { showNames: true, now: NOW });
    const html = renderToString(<DatePollVoteView poll={poll} ownerName="Maya" planTitle="P" />);
    const all = text(html);
    assert.match(all, /Yes: Priya, Tom/);
    assert.match(all, /Other guests see your first name next to the options you said yes to\./);
    // Lena answered Maybe and Can't; Marcus answered Can't. Neither is named.
    for (const word of ["Lena", "Marcus", "Shah", "Okafor", "Brandt", "Webb", "@example.com", "hash-", "Maybe:", "Can't:"]) {
      assert.ok(!html.includes(word) && !all.includes(word), `${word} must not be on the guest page`);
    }
    assert.ok(!JSON.stringify(poll).includes("@example.com"));
  });

  it("a guest is never shown the tie line; that is the owner's", () => {
    const tied = datePollGuestView(
      { ...ROWS, votes: [{ voterId: "v1", optionId: "opt-a", answer: "yes" }, { voterId: "v2", optionId: "opt-b", answer: "yes" }] },
      { showNames: false, now: NOW },
    );
    assert.equal(tied.leader.kind, "tied");
    const html = renderToString(<DatePollVoteView poll={tied} ownerName="Maya" planTitle="P" />);
    assert.ok(!text(html).includes("Tied"));
    assert.doesNotMatch(html, /date-poll-leading/);
  });
});

describe("owner start form", () => {
  const TWO = [
    { startDate: "2027-04-09", endDate: "2027-04-12", startTime: "" },
    { startDate: "2027-04-16", endDate: "2027-04-19", startTime: "" },
  ];

  it("asks for date ranges on a trip, a date and a time on a one-day occasion", () => {
    const trip = text(renderToString(<DatePollStartView rows={TWO} oneDay={false} deadline="" hasBookedStop={false} />));
    assert.match(trip, /First day/);
    assert.match(trip, /Last day/);
    assert.match(trip, /4 days/);
    assert.match(trip, /No deadline/);
    assert.match(trip, /Voting closes \(optional\)/);
    const occasion = text(renderToString(<DatePollStartView rows={TWO} oneDay deadline="" hasBookedStop={false} />));
    assert.match(occasion, /Date /);
    assert.match(occasion, /Time \(optional\)/);
    assert.ok(!occasion.includes("Last day"));
  });

  it("needs 2 different options, offers up to 6, and removes a row only above 2", () => {
    const one = [TWO[0], { startDate: "", endDate: "", startTime: "" }];
    assert.equal(pollDraftProblem(one, false), COPY.needTwo);
    assert.equal(pollDraftProblem([TWO[0], TWO[0]], false), COPY.sameOptions);
    assert.equal(pollDraftProblem(TWO, false), null);
    const blocked = renderToString(<DatePollStartView rows={one} oneDay={false} deadline="" hasBookedStop={false} />);
    assert.match(blocked, /<button[^>]* disabled=""[^>]*data-testid="poll-start-submit"/);
    assert.doesNotMatch(blocked, /poll-option-remove/);
    const six = Array.from({ length: 6 }, (_, i) => ({ startDate: `2027-04-0${i + 1}`, endDate: `2027-04-0${i + 2}`, startTime: "" }));
    const full = renderToString(<DatePollStartView rows={six} oneDay={false} deadline="" hasBookedStop={false} />);
    assert.doesNotMatch(full, /poll-add-row/);
    assert.equal(count(full, 'data-testid="poll-option-remove"'), 6);
    assert.match(renderToString(<DatePollStartView rows={TWO} oneDay={false} deadline="" hasBookedStop={false} />), /poll-add-row/);
  });

  it("warns about a booked stop only when the plan has one", () => {
    const warned = renderToString(<DatePollStartView rows={TWO} oneDay={false} deadline="" hasBookedStop />);
    assert.match(text(warned), /This plan has a booked stop\. Dates that move it can't be picked until you change the booking\./);
    assert.doesNotMatch(renderToString(<DatePollStartView rows={TWO} oneDay={false} deadline="" hasBookedStop={false} />), /poll-booked-warning/);
  });
});

describe("owner results", () => {
  it("marks the leading option and shows counts with first names under each answer", () => {
    const poll = ownerView();
    const html = renderToString(<DatePollResultsView poll={poll} oneDay={false} />);
    const all = text(html);
    assert.equal(count(html, 'data-testid="poll-leading-tag"'), 1);
    assert.match(html, /data-option-id="opt-a" data-leading="true"/);
    assert.match(all, /Most yes votes/);
    assert.match(all, /4 people voted/);
    assert.match(all, /Yes: Priya, Tom/);
    assert.match(all, /Maybe: Lena/);
    assert.match(all, /Can't: Marcus/);
    assert.ok(!all.includes("Shah"));
    assert.match(all, /2 stops on days outside these dates move to Ideas\./);
    assert.ok(!all.includes("Tied"));
  });

  it("says \"Tied. Pick one.\" on a tie and marks no option", () => {
    const tied = datePollOwnerView(
      { ...ROWS, votes: [{ voterId: "v1", optionId: "opt-a", answer: "yes" }, { voterId: "v2", optionId: "opt-b", answer: "yes" }] },
      { now: NOW, consequenceFor: () => ({ movedStops: 0, blocked: null }) },
    );
    const html = renderToString(<DatePollResultsView poll={tied} oneDay={false} />);
    assert.match(text(html), /Tied\. Pick one\./);
    assert.doesNotMatch(html, /poll-leading-tag/);
  });

  it("turns off \"Use these dates\" on an option that moves a booked stop, and names the stop", () => {
    const poll = ownerView("opt-b");
    const blocked = poll.options.find((o) => o.id === "opt-b")!;
    assert.deepEqual(pollPickState(poll, blocked), {
      disabled: true,
      reason: "Kaiseki dinner is booked for Sat 10 Apr. Change the booking before you pick these dates.",
    });
    assert.deepEqual(pollPickState(poll, poll.options[0]), { disabled: false, reason: null });
    const html = renderToString(<DatePollResultsView poll={poll} oneDay={false} />);
    const cards = html.split('data-testid="poll-result-option"').slice(1);
    assert.equal(cards.length, 3);
    assert.match(cards[1], /data-blocked="true"/);
    assert.match(cards[1], /<button[^>]* disabled=""[^>]*data-testid="poll-use-dates"/);
    assert.match(text(cards[1]), /Kaiseki dinner is booked for Sat 10 Apr\. Change the booking before you pick these dates\./);
    for (const i of [0, 2]) assert.doesNotMatch(cards[i], /<button[^>]* disabled=""[^>]*data-testid="poll-use-dates"/);
  });

  it("asks before it sets the dates, and says what moves", () => {
    const html = renderToString(<DatePollResultsView poll={ownerView()} oneDay={false} confirmId="opt-c" />);
    const all = text(html);
    assert.match(all, /Set the plan to Fri 30 Apr to Mon 3 May and close the poll\?/);
    assert.match(all, /2 stops on days outside these dates move to Ideas\./);
    assert.match(html, /data-testid="poll-confirm-use"/);
    assert.match(html, /data-testid="poll-confirm-cancel"/);
    assert.doesNotMatch(html, /poll-result-option/);
  });

  it("lets the owner remove an option only while nobody has voted on it", () => {
    const poll = ownerView();
    assert.equal(pollOptionRemovable(poll, poll.options[0]), false);
    assert.equal(pollOptionRemovable(poll, poll.options[2]), true);
    const html = renderToString(<DatePollResultsView poll={poll} oneDay={false} />);
    const cards = html.split('data-testid="poll-result-option"').slice(1);
    assert.doesNotMatch(cards[0], /poll-result-remove/);
    assert.doesNotMatch(cards[1], /poll-result-remove/);
    assert.match(cards[2], /poll-result-remove/);
    assert.match(html, /data-testid="poll-add-option"/);
    // With only 2 options left, even an option with no votes stays.
    const two = { ...poll, options: poll.options.slice(1) };
    assert.equal(pollOptionRemovable(two, two.options[1]), false);
  });

  it("says there are no votes yet before anyone votes", () => {
    const empty = datePollOwnerView({ ...ROWS, voters: [], votes: [] }, { now: NOW, consequenceFor: () => ({ movedStops: 0, blocked: null }) });
    const all = text(renderToString(<DatePollResultsView poll={empty} oneDay={false} />));
    assert.match(all, /No votes yet\. Share the link to get replies\./);
    assert.match(all, /0 people voted/);
  });

  it("after the pick, offers the picked time for the event in one press", () => {
    const offered = renderToString(<DatePollPickedView range={`Sat 12 Jun ${DOT} 19:00`} offer={{ experienceId: "exp-1", startTime: "19:00" }} />);
    assert.match(text(offered), new RegExp(`Dates set from the poll: Sat 12 Jun ${DOT} 19:00\\.`));
    assert.match(offered, /data-testid="poll-time-apply"/);
    const done = renderToString(<DatePollPickedView range="Sat 12 Jun" offer={{ experienceId: "exp-1", startTime: "19:00" }} applied />);
    assert.doesNotMatch(done, /poll-time-apply/);
    assert.match(text(done), /Start time set to 19:00\./);
    assert.doesNotMatch(renderToString(<DatePollPickedView range="Fri 9 to Mon 12 Apr" offer={null} />), /poll-time-offer/);
  });
});

describe("the closed poll", () => {
  const closedRows = (pickedOptionId: string | null, startTime: string | null = null): DatePollRows => ({
    ...ROWS,
    poll: { ...ROWS.poll, closedAt: "2027-03-02T10:00:00Z", pickedOptionId },
    options: ROWS.options.map((o) => (o.id === "opt-a" && startTime ? { ...o, endDate: o.startDate, startTime } : o)),
  });

  it("shows the picked dates, who picked them and how many said yes, with no way to vote", () => {
    const poll = datePollGuestView(closedRows("opt-a"), { showNames: true, now: NOW });
    const html = renderToString(<DatePollClosedView poll={poll} ownerName="Maya" />);
    const all = text(html);
    assert.match(html, /data-poll-picked="true"/);
    assert.match(all, /Dates picked/);
    assert.match(all, /Fri 9 to Mon 12 Apr/);
    assert.match(all, /The group voted and Maya picked these dates\./);
    assert.match(all, /2 of 4 said yes to these dates\./);
    assert.doesNotMatch(html, /date-poll-vote-|date-poll-form|<button|<input/);
    for (const word of ["Priya", "Tom", "Lena", "Marcus"]) assert.ok(!html.includes(word));
    assert.doesNotMatch(html, /date-poll-you-voted-yes/);
  });

  it("shows the picked time on an occasion", () => {
    const poll = datePollGuestView(closedRows("opt-a", "19:00"), { showNames: false, now: NOW });
    const all = text(renderToString(<DatePollClosedView poll={poll} ownerName="Maya" />));
    assert.ok(all.includes(`Fri 9 Apr ${DOT} 19:00`));
  });

  it("tells a guest who said yes to the picked dates that they did", () => {
    const poll = datePollGuestView(closedRows("opt-a"), { showNames: false, now: NOW });
    assert.equal(pollVotedYesToPick(poll, { votes: [{ optionId: "opt-a", answer: "yes" }] }), true);
    assert.equal(pollVotedYesToPick(poll, { votes: [{ optionId: "opt-a", answer: "maybe" }, { optionId: "opt-b", answer: "yes" }] }), false);
    assert.equal(pollVotedYesToPick(poll, undefined), false);
    const html = renderToString(<DatePollClosedView poll={poll} ownerName="Maya" votedYes />);
    assert.match(text(html), /You voted yes to these dates\./);
  });

  it("says no dates were picked when the poll closed without a pick", () => {
    const poll = datePollGuestView(closedRows(null), { showNames: false, now: NOW });
    const html = renderToString(<DatePollClosedView poll={poll} ownerName="Maya" />);
    assert.match(html, /data-poll-picked="false"/);
    assert.match(text(html), /Poll closed\. No dates were picked\./);
    assert.doesNotMatch(html, /date-poll-picked-when/);
  });
});

describe("where the poll sits", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), "utf8");

  it("the share page draws the poll above the reply card and keeps the reply card", () => {
    const page = read("client/src/pages/plan-share.tsx");
    const poll = page.indexOf("<PlanShareDatePoll ");
    const reply = page.indexOf("<PlanShareRsvpForm ");
    assert.ok(poll > 0 && reply > poll);
  });

  it("the owner opens the poll from the Share popover and from the dates sheet, on the planning surface", () => {
    assert.match(read("client/src/components/r3/SharePopover.tsx"), /data-testid="share-start-date-poll"/);
    assert.match(read("client/src/components/r3/AddDatesSheet.tsx"), /data-testid="r3-dates-start-poll"/);
    const surface = read("client/src/pages/r3/PlanningSurface.tsx");
    assert.match(surface, /<DatePollSheet/);
    assert.equal(count(surface, "onStartDatePoll={() => setPollOpen(true)}"), 4);
  });
});
