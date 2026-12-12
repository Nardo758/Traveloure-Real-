/**
 * PR B's one-fact adapters (ledger `2026-12-03-r3-occasion-layouts-pr-b`). Every assertion is over
 * a wire shape an existing endpoint really sends — the roster's server totals, participants'
 * `status`, contracts' `contractStatus`, and anchors' `proposal_moment` row.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  r3ChecklistDate,
  r3ChecklistDue,
  r3ChecklistModel,
  r3MomentFromAnchors,
  r3OwnerFactGate,
  r3PartyFacts,
  r3RosterFacts,
  r3SignedContracts,
} from "../r3-occasion-facts";

test("roster: replied counts anyone who answered at least one event; zero invited → null", () => {
  const roster = {
    totals: { invited: 3, attending: 1 },
    guests: [
      { rsvp: { e1: "attending", e2: "pending" } },
      { rsvp: { e1: "declined" } },
      { rsvp: { e1: "pending", e2: "not_invited" } },
    ],
  };
  // plan-share B2: the share link's own replies ride along, and an unstated count is 0, never a guess.
  assert.deepEqual(r3RosterFacts(roster), { total: 3, coming: 1, replied: 2, linkReplies: 0, linkGoingHeadcount: 0 });
  assert.deepEqual(
    r3RosterFacts({ ...roster, totals: { ...roster.totals, linkReplies: 2, linkGoingHeadcount: 3 } } as any),
    { total: 3, coming: 1, replied: 2, linkReplies: 2, linkGoingHeadcount: 3 },
  );
  assert.equal(r3RosterFacts({ ...roster, totals: { invited: 0, attending: 0 }, guests: [] }), null);
  assert.equal(r3RosterFacts(null), null);
  assert.equal(r3RosterFacts(undefined), null);
});

test("party: D3 buckets, cancelled excluded from the total, empty → null", () => {
  const rows = [
    { status: "confirmed" },
    { status: "confirmed" },
    { status: "invited" },
    { status: "pending" },
    { status: "declined" },
    { status: "maybe" },
    { status: "cancelled" },
  ];
  assert.deepEqual(r3PartyFacts(rows), { coming: 2, total: 6, notReplied: 2 });
  assert.deepEqual(r3PartyFacts([{ status: "invited" }]), { coming: 0, total: 1, notReplied: 1 });
  assert.equal(r3PartyFacts([]), null);
  assert.equal(r3PartyFacts([{ status: "cancelled" }]), null);
});

test("contracts: only signed/active/completed count; empty → null", () => {
  const statuses = ["draft", "sent", "negotiating", "signed", "active", "completed", "cancelled", "disputed"];
  assert.equal(r3SignedContracts(statuses.map((contractStatus) => ({ contractStatus }))), 3);
  assert.equal(r3SignedContracts([{ contractStatus: "draft" }]), 0);
  assert.equal(r3SignedContracts([]), null);
});

test("moment: only proposal_moment, earliest wins, blank place → null, clock via anchorWallClockParts", () => {
  assert.equal(r3MomentFromAnchors([]), null);
  assert.equal(r3MomentFromAnchors([{ anchorType: "dinner", anchorDatetime: "2027-04-10T18:00:00", location: "X" }]), null);
  assert.equal(
    r3MomentFromAnchors([{ anchorType: "proposal_moment", anchorDatetime: "2027-04-10T18:00:00", location: "  " }]),
    null,
  );
  const moments = [
    { anchorType: "proposal_moment", anchorDatetime: "2027-04-10T19:00:00", location: "Later", isImmovable: false },
    { anchorType: "proposal_moment", anchorDatetime: "2027-04-10T17:15:00", location: "Earlier", isImmovable: true },
  ];
  assert.deepEqual(r3MomentFromAnchors(moments), { place: "Earlier", time: "17:15", pinned: true });
  // The wall clock is read in UTC by the shared helper, so the host zone cannot move it.
  assert.deepEqual(
    r3MomentFromAnchors([{ anchorType: "proposal_moment", anchorDatetime: "2027-04-10T17:15:00.000Z", location: "Yasaka Pagoda viewpoint", isImmovable: false }]),
    { place: "Yasaka Pagoda viewpoint", time: "17:15", pinned: false },
  );
});

test("moment: an earlier DAY wins over a later day's earlier clock (RULING 1 on #2175)", () => {
  const moments = [
    { anchorType: "proposal_moment", anchorDatetime: "2027-04-11T10:00:00", location: "Day two", isImmovable: false },
    { anchorType: "proposal_moment", anchorDatetime: "2027-04-10T17:00:00", location: "Day one", isImmovable: false },
  ];
  assert.deepEqual(r3MomentFromAnchors(moments), { place: "Day one", time: "17:00", pinned: false });
});

test("owner fact gate: ownership alone; waitlist is not an input (RULING 1 on #2175)", () => {
  assert.equal(r3OwnerFactGate("owner"), true);
  assert.equal(r3OwnerFactGate("expert"), false);
  assert.equal(r3OwnerFactGate("viewer"), false);
  assert.equal(r3OwnerFactGate(null), false);
});

test("checklist due: open items only; no list, empty or all done → null", () => {
  assert.equal(r3ChecklistDue(null), null);
  assert.equal(r3ChecklistDue([]), null);
  assert.equal(r3ChecklistDue([{ completedAt: "2026-11-02T10:00:00.000Z" }]), null);
  assert.equal(
    r3ChecklistDue([
      { completedAt: null },
      { completedAt: null },
      { completedAt: null },
      { completedAt: "2026-11-02T10:00:00.000Z" },
      { completedAt: "2026-11-03T10:00:00.000Z" },
    ]),
    3,
  );
});

test("checklist date: D5 forms, no weekday/year/leading zero", () => {
  assert.equal(r3ChecklistDate("2026-11-02"), "2 Nov");
  assert.equal(r3ChecklistDate("2027-01-09"), "9 Jan");
  assert.equal(r3ChecklistDate("2026-11-21T10:00:00.000Z"), "21 Nov");
  assert.equal(r3ChecklistDate(null), "");
});

test("checklist countdown: D3/D6 to the earliest OPEN due, hidden today/past", () => {
  const today = "2026-11-01";
  assert.equal(r3ChecklistModel([], today).countdown, null);
  assert.equal(
    r3ChecklistModel([{ title: "No due", completedAt: null }], today).countdown,
    null,
  );
  assert.equal(
    r3ChecklistModel([
      { title: "Done earlier", dueAt: "2026-11-02", completedAt: "2026-11-01T10:00:00.000Z" },
      { title: "Still open", dueAt: "2026-11-26", completedAt: null },
    ], today).countdown,
    "25 days to go",
  );
  assert.equal(r3ChecklistModel([{ title: "Today", dueAt: "2026-11-01" }], today).countdown, null);
  assert.equal(r3ChecklistModel([{ title: "Past", dueAt: "2026-10-31" }], today).countdown, null);
  assert.equal(r3ChecklistModel([{ title: "D", dueAt: "2026-11-02" }], today).countdown, "1 day to go");
  // D6: weeks start at 28 days, so 7 days is still printed in days.
  assert.equal(r3ChecklistModel([{ title: "W", dueAt: "2026-11-08" }], today).countdown, "7 days to go");
  assert.equal(r3ChecklistModel([{ title: "W", dueAt: "2026-11-29" }], today).countdown, "4 weeks to go");
  assert.equal(r3ChecklistModel([{ title: "W", dueAt: "2027-03-21" }], today).countdown, "20 weeks to go");
});

test("checklist model: server order, done/due suffixes, title only when open and undated", () => {
  const model = r3ChecklistModel([
    { id: "a", title: " Book the venue ", dueAt: "2026-11-21", completedAt: null },
    { id: "b", title: "Choose a caterer", dueAt: null, completedAt: null },
    { id: "c", title: "Send invitations", dueAt: "2026-11-02", completedAt: "2026-11-02T09:00:00.000Z" },
  ], "2026-11-01");
  assert.deepEqual(model.items.map((i) => [i.id, i.done, i.dueText, i.doneText]), [
    ["a", false, "due 21 Nov", null],
    ["b", false, null, null],
    ["c", true, null, "done 2 Nov"],
  ]);
  assert.deepEqual(model.items.map((i) => i.title), ["Book the venue", "Choose a caterer", "Send invitations"]);
});
