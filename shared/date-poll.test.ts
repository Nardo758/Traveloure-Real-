/**
 * Group date polls: the pure rules (migration 486; rulings Q1 to Q10). No DB, no network.
 *
 * Run: npx tsx --test shared/date-poll.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DATE_POLL_VOTER_CAP,
  createDatePollSchema,
  datePollAddOptionRefusal,
  datePollBlockedSentence,
  datePollDisplacedStops,
  datePollGuestView,
  datePollLeader,
  datePollOwnerView,
  datePollPickConsequence,
  datePollRemoveOptionRefusal,
  datePollState,
  datePollVoteSchema,
  normalizeDatePollVoter,
  normalizeDatePollVotes,
  tallyDatePoll,
  validateDatePollOptions,
  type DatePollRows,
} from "./date-poll";

const opt = (startDate: string, endDate: string, startTime?: string | null) => ({ startDate, endDate, startTime });

describe("options", () => {
  it("takes 2 to 6 options and refuses fewer or more", () => {
    assert.deepEqual(validateDatePollOptions([opt("2027-04-09", "2027-04-12")]), { ok: false, code: "too_few_options", index: null });
    const seven = Array.from({ length: 7 }, (_, i) => opt(`2027-04-0${i + 1}`, `2027-04-0${i + 1}`));
    assert.deepEqual(validateDatePollOptions(seven), { ok: false, code: "too_many_options", index: null });
    const ok = validateDatePollOptions([opt("2027-04-09", "2027-04-12"), opt("2027-04-16", "2027-04-19")]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.ok && ok.options[0], { startDate: "2027-04-09", endDate: "2027-04-12", startTime: null });
    assert.equal(validateDatePollOptions(seven.slice(0, 6)).ok, true);
  });

  it("refuses a day that does not exist, a reversed range, a bad time and a repeated option", () => {
    const good = opt("2027-04-09", "2027-04-12");
    const code = (bad: ReturnType<typeof opt>) => {
      const result = validateDatePollOptions([good, bad]);
      return result.ok ? null : [result.code, result.index];
    };
    assert.deepEqual(code(opt("2027-02-30", "2027-03-01")), ["bad_date", 1]);
    assert.deepEqual(code(opt("2027-04-12", "2027-04-09")), ["reversed_dates", 1]);
    assert.deepEqual(code(opt("2027-04-10", "2027-04-10", "25:00")), ["bad_time", 1]);
    assert.deepEqual(code(opt("2027-01-01", "2027-06-01")), ["too_long", 1]);
    assert.deepEqual(code(opt("2027-04-09", "2027-04-12")), ["duplicate_option", 1]);
    // The same day at two times is two options; a one-day occasion is a legal range.
    assert.equal(validateDatePollOptions([opt("2027-04-10", "2027-04-10", "18:30"), opt("2027-04-10", "2027-04-10", "19:00")]).ok, true);
  });

  it("any option length is allowed on a trip (Q8)", () => {
    assert.equal(validateDatePollOptions([opt("2027-04-09", "2027-04-12"), opt("2027-04-16", "2027-04-17")]).ok, true);
  });

  it("the request shapes are strict", () => {
    assert.equal(createDatePollSchema.safeParse({ options: [opt("2027-04-09", "2027-04-12")], extra: 1 }).success, false);
    assert.equal(createDatePollSchema.safeParse({ options: [{ startDate: "2027-04-09", endDate: "2027-04-12", price: 1 }] }).success, false);
    assert.equal(createDatePollSchema.safeParse({ options: [{ startDate: "9 Apr", endDate: "2027-04-12" }] }).success, false);
    assert.equal(datePollVoteSchema.safeParse({ name: "Ben", votes: [] }).success, false, "at least one answer");
    assert.equal(datePollVoteSchema.safeParse({ votes: [{ optionId: "a", answer: "yes" }] }).success, false, "a name is required");
    assert.equal(datePollVoteSchema.safeParse({ name: "Ben", votes: [{ optionId: "a", answer: "going" }] }).success, false);
    assert.equal(datePollVoteSchema.safeParse({ name: "Ben", votes: [{ optionId: "a", answer: "yes" }], voterId: "x" }).success, false);
    const parsed = datePollVoteSchema.parse({ name: " Ben ", email: "", votes: [{ optionId: "a", answer: "yes" }] });
    assert.equal(parsed.name, "Ben");
    assert.equal(parsed.email, undefined);
    assert.equal(parsed.marketingOptIn, false, "the opt-in starts unticked");
  });

  it("Q5: add up to 6, never a repeat; remove only with no votes and never below 2", () => {
    const two = [opt("2027-04-09", "2027-04-12"), opt("2027-04-16", "2027-04-19")];
    assert.equal(datePollAddOptionRefusal(two, opt("2027-04-23", "2027-04-26")), null);
    assert.equal(datePollAddOptionRefusal(two, opt("2027-04-09", "2027-04-12")), "duplicate_option");
    assert.equal(datePollAddOptionRefusal(two, opt("2027-04-26", "2027-04-23")), "reversed_dates");
    const six = Array.from({ length: 6 }, (_, i) => opt(`2027-04-0${i + 1}`, `2027-04-0${i + 1}`));
    assert.equal(datePollAddOptionRefusal(six, opt("2027-05-01", "2027-05-02")), "too_many_options");
    assert.equal(datePollRemoveOptionRefusal({ optionCount: 3, votesOnOption: 0 }), null);
    assert.equal(datePollRemoveOptionRefusal({ optionCount: 3, votesOnOption: 1 }), "option_has_votes");
    assert.equal(datePollRemoveOptionRefusal({ optionCount: 2, votesOnOption: 0 }), "too_few_options");
  });
});

describe("counting and the leading option", () => {
  const votes = (rows: Array<[string, string, string]>) => rows.map(([voterId, optionId, answer]) => ({ voterId, optionId, answer }));

  it("counts one answer per option and ignores an option the poll does not have", () => {
    const tallies = tallyDatePoll(["a", "b"], votes([["v1", "a", "yes"], ["v2", "a", "maybe"], ["v3", "a", "no"], ["v1", "b", "yes"], ["v9", "zz", "yes"]]));
    assert.deepEqual(tallies, [{ optionId: "a", yes: 1, maybe: 1, no: 1 }, { optionId: "b", yes: 1, maybe: 0, no: 0 }]);
  });

  it("most Yes leads; a tie on Yes goes to more Maybe; still tied is a tie", () => {
    assert.deepEqual(datePollLeader([{ optionId: "a", yes: 5, maybe: 0, no: 2 }, { optionId: "b", yes: 3, maybe: 4, no: 0 }]), { kind: "leader", optionId: "a" });
    assert.deepEqual(datePollLeader([{ optionId: "a", yes: 3, maybe: 1, no: 0 }, { optionId: "b", yes: 3, maybe: 2, no: 0 }]), { kind: "leader", optionId: "b" });
    assert.deepEqual(
      datePollLeader([{ optionId: "a", yes: 3, maybe: 1, no: 0 }, { optionId: "b", yes: 3, maybe: 1, no: 2 }, { optionId: "c", yes: 1, maybe: 6, no: 0 }]),
      { kind: "tied", optionIds: ["a", "b"] },
    );
  });

  it("no Yes vote anywhere is no leader, with or without votes", () => {
    assert.deepEqual(datePollLeader([{ optionId: "a", yes: 0, maybe: 0, no: 0 }, { optionId: "b", yes: 0, maybe: 0, no: 0 }]), { kind: "none" });
    assert.deepEqual(datePollLeader([{ optionId: "a", yes: 0, maybe: 3, no: 0 }, { optionId: "b", yes: 0, maybe: 1, no: 2 }]), { kind: "none" });
  });

  it("the poll's state: open, voting closed at the deadline, closed for good", () => {
    const now = new Date("2027-03-01T12:00:00Z");
    assert.equal(datePollState({}, now), "open");
    assert.equal(datePollState({ closesAt: "2027-03-02T00:00:00Z" }, now), "open");
    assert.equal(datePollState({ closesAt: "2027-03-01T12:00:00Z" }, now), "voting_closed");
    assert.equal(datePollState({ closesAt: "2027-03-02T00:00:00Z", closedAt: new Date("2027-02-28T00:00:00Z") }, now), "closed");
  });
});

describe("what a guest may see", () => {
  const rows: DatePollRows = {
    poll: { id: "p1", closesAt: null, closedAt: null, pickedOptionId: null },
    options: [
      { id: "b", position: 1, startDate: "2027-04-16", endDate: "2027-04-19", startTime: null },
      { id: "a", position: 0, startDate: "2027-04-09", endDate: "2027-04-12", startTime: "19:00:00" },
    ],
    voters: [
      { id: "v1", name: "Aiko Tanaka" },
      { id: "v2", name: "Ben Secretlastname" },
      { id: "v3", name: "chloe@example.com" },
      { id: "v4", name: "Dan Maybeperson" },
    ],
    votes: [
      { voterId: "v1", optionId: "a", answer: "yes" },
      { voterId: "v2", optionId: "a", answer: "yes" },
      { voterId: "v3", optionId: "a", answer: "yes" },
      { voterId: "v4", optionId: "a", answer: "maybe" },
      { voterId: "v2", optionId: "b", answer: "no" },
      { voterId: "v4", optionId: "b", answer: "yes" },
    ],
  };
  const now = new Date("2027-03-01T12:00:00Z");

  it("counts always, in the owner's order, and no name at all when the switch is off", () => {
    const view = datePollGuestView(rows, { showNames: false, now });
    assert.deepEqual(view.options.map((o) => [o.id, o.yes, o.maybe, o.no]), [["a", 3, 1, 0], ["b", 1, 0, 1]]);
    assert.equal(view.options[0].startTime, "19:00");
    assert.equal(view.voterCount, 4);
    assert.deepEqual(view.leader, { kind: "leader", optionId: "a" });
    assert.equal(view.state, "open");
    assert.equal(view.picked, null);
    for (const option of view.options) assert.equal("yesNames" in option, false);
    const text = JSON.stringify(view);
    for (const leak of ["Aiko", "Ben", "Dan", "Tanaka", "Secretlastname", "example.com", "v1", "v2", "maybeNames", "noNames", "email", "manage"]) {
      assert.equal(text.includes(leak), false, `${leak} must not reach a guest`);
    }
  });

  it("with the switch on: first names of Yes voters only, never a last name, an email, or a Maybe or Can't name", () => {
    const view = datePollGuestView(rows, { showNames: true, now });
    assert.deepEqual(view.options[0].yesNames, ["Aiko", "Ben"], "a name that is an email address is dropped");
    assert.deepEqual(view.options[1].yesNames, ["Dan"]);
    const text = JSON.stringify(view);
    for (const leak of ["Tanaka", "Secretlastname", "Maybeperson", "example.com", "maybeNames", "noNames", "email", "v1"]) {
      assert.equal(text.includes(leak), false, `${leak} must not reach a guest`);
    }
    // Dan answered Maybe on option a: he is not named there.
    assert.equal(view.options[0].yesNames!.includes("Dan"), false);
  });

  it("a closed poll carries the owner's pick; closed with no pick carries none", () => {
    const picked = datePollGuestView({ ...rows, poll: { id: "p1", closedAt: "2027-03-05T00:00:00Z", pickedOptionId: "b" } }, { showNames: false, now });
    assert.equal(picked.state, "closed");
    assert.deepEqual(picked.picked, { optionId: "b", startDate: "2027-04-16", endDate: "2027-04-19", startTime: null, yes: 1 });
    const none = datePollGuestView({ ...rows, poll: { id: "p1", closedAt: "2027-03-05T00:00:00Z", pickedOptionId: null } }, { showNames: false, now });
    assert.equal(none.picked, null);
  });

  it("the owner reads first names under every answer and still no email or last name", () => {
    const view = datePollOwnerView(rows, { now, consequenceFor: () => ({ movedStops: 2, blocked: null }) });
    assert.deepEqual(view.options[0].yesNames, ["Aiko", "Ben"]);
    assert.deepEqual(view.options[0].maybeNames, ["Dan"]);
    assert.deepEqual(view.options[1].noNames, ["Ben"]);
    assert.equal(view.options[0].movedStops, 2);
    const text = JSON.stringify(view);
    for (const leak of ["Tanaka", "Secretlastname", "example.com"]) assert.equal(text.includes(leak), false);
  });

  it("a voter: the opt-in is kept only with an email, and the last answer per option wins", () => {
    assert.deepEqual(normalizeDatePollVoter({ name: " Ben ", marketingOptIn: true }), { name: "Ben", email: null, marketingOptIn: false });
    assert.deepEqual(normalizeDatePollVoter({ name: "Ben", email: " b@example.com ", marketingOptIn: true }), { name: "Ben", email: "b@example.com", marketingOptIn: true });
    assert.deepEqual(normalizeDatePollVoter({ name: "Ben", email: "b@example.com" }).marketingOptIn, false);
    assert.deepEqual(normalizeDatePollVotes(["a", "b"], [{ optionId: "a", answer: "yes" }, { optionId: "a", answer: "no" }]), { ok: true, votes: [{ optionId: "a", answer: "no" }] });
    assert.deepEqual(normalizeDatePollVotes(["a"], [{ optionId: "zz", answer: "yes" }]), { ok: false, code: "unknown_option" });
    assert.equal(DATE_POLL_VOTER_CAP, 200);
  });
});

describe("picking and booked stops (Q7)", () => {
  const stops = [
    { id: "s1", title: "Tenryu-ji", dayNumber: 1, booked: false },
    { id: "s2", title: "Tea ceremony", dayNumber: 2, booked: true },
    { id: "s3", title: "Sake tour", dayNumber: 4, booked: false },
    { id: "s4", title: "An idea", dayNumber: null, booked: true },
  ];
  const plan = { oldStart: "2027-04-09", oldEnd: "2027-04-12", datesConfirmed: true, stops };

  it("the same dates move nothing", () => {
    const same = datePollPickConsequence({ ...plan, newStart: "2027-04-09", newEnd: "2027-04-12" });
    assert.deepEqual([same.movedStops.length, same.displaced.length], [0, 0]);
  });

  it("a shift of the plan's first day moves a booked stop off its date and is refused, naming the stop", () => {
    const shifted = datePollDisplacedStops({ ...plan, newStart: "2027-04-16", newEnd: "2027-04-19" });
    assert.deepEqual(shifted.map((d) => [d.stop.id, d.dateKey]), [["s2", "2027-04-10"]]);
    assert.equal(datePollBlockedSentence(shifted[0]), "Tea ceremony is booked for Sat \u00B7 10 Apr. Change the booking before you pick these dates.");
  });

  it("a longer window from the same first day keeps the booked stop; a shorter one drops unbooked stops to Ideas", () => {
    assert.equal(datePollDisplacedStops({ ...plan, newStart: "2027-04-09", newEnd: "2027-04-15" }).length, 0);
    const shorter = datePollPickConsequence({ ...plan, newStart: "2027-04-09", newEnd: "2027-04-10" });
    assert.deepEqual(shorter.movedStops.map((s) => s.id), ["s3"]);
    assert.equal(shorter.displaced.length, 0);
  });

  it("a window that drops the booked stop's day is refused", () => {
    const one = datePollDisplacedStops({ ...plan, newStart: "2027-04-09", newEnd: "2027-04-09" });
    assert.deepEqual(one.map((d) => d.stop.id), ["s2"]);
  });

  it("on a plan whose dates were never chosen, only a dropped day counts", () => {
    const placeholder = { ...plan, datesConfirmed: false };
    assert.equal(datePollDisplacedStops({ ...placeholder, newStart: "2027-06-01", newEnd: "2027-06-04" }).length, 0);
    assert.equal(datePollDisplacedStops({ ...placeholder, newStart: "2027-06-01", newEnd: "2027-06-01" }).length, 1);
  });

  it("an idea and an unbooked stop never refuse a pick", () => {
    const none = datePollDisplacedStops({ ...plan, stops: stops.filter((s) => s.id !== "s2"), newStart: "2027-05-01", newEnd: "2027-05-02" });
    assert.equal(none.length, 0);
  });
});
