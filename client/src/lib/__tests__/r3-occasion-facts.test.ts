/**
 * PR B's one-fact adapters (ledger `2026-12-03-r3-occasion-layouts-pr-b`). Every assertion is over
 * a wire shape an existing endpoint really sends — the roster's server totals, participants'
 * `status`, contracts' `contractStatus`, and anchors' `proposal_moment` row.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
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
  assert.deepEqual(r3RosterFacts(roster), { total: 3, coming: 1, replied: 2 });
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
