/**
 * P0-10: an enabled deposit has to be one a checkout can read.
 *
 * Run with: npx tsx --test shared/__tests__/deposit-config.test.ts
 *
 * The first proof is the reported save: "Take a deposit" on, nothing else answered. That payload
 * saved, reported success, and then every checkout collected the full price.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEPOSIT_CONFIG_COPY,
  DEPOSIT_CONFIG_REFUSAL,
  depositConfigComplete,
  depositConfigProblem,
} from "../deposit-config";

test("P0-10: a deposit turned on with no type is refused, by name", () => {
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: null }), "type_missing");
  assert.equal(depositConfigComplete({ depositEnabled: true, depositType: null }), false);
});

test("P0-10: a deposit that is OFF is always coherent", () => {
  // The other three fields mean nothing then, so they are never asked for.
  for (const config of [
    { depositEnabled: false },
    { depositEnabled: false, depositType: null, depositPercentage: null, depositFlatAmount: null },
    { depositEnabled: null },
    {},
  ]) {
    assert.equal(depositConfigProblem(config), null, JSON.stringify(config));
  }
  assert.equal(depositConfigProblem(null), null);
  assert.equal(depositConfigProblem(undefined), null);
});

test("P0-10: a percentage deposit needs a percentage in range", () => {
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "percentage", depositPercentage: 25 }), null);
  for (const pct of [null, undefined, 0, -5, 101, 1000, "", "abc", 12.5]) {
    assert.equal(
      depositConfigProblem({ depositEnabled: true, depositType: "percentage", depositPercentage: pct as never }),
      "percentage_missing",
      String(pct),
    );
  }
});

test("P0-10: a flat deposit needs an amount above zero", () => {
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "flat", depositFlatAmount: "50.00" }), null);
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "flat", depositFlatAmount: 50 }), null);
  for (const flat of [null, undefined, 0, "0", "0.00", -1, "", "abc"]) {
    assert.equal(
      depositConfigProblem({ depositEnabled: true, depositType: "flat", depositFlatAmount: flat as never }),
      "flat_missing",
      String(flat),
    );
  }
});

test("P0-10: the amount for the OTHER type does not satisfy the chosen one", () => {
  // A provider who filled the percentage box, then switched the type to flat, has not answered.
  assert.equal(
    depositConfigProblem({ depositEnabled: true, depositType: "flat", depositPercentage: 25, depositFlatAmount: null }),
    "flat_missing",
  );
  assert.equal(
    depositConfigProblem({ depositEnabled: true, depositType: "percentage", depositFlatAmount: "50", depositPercentage: null }),
    "percentage_missing",
  );
});

test("P0-10: an unknown type is a missing type, not a readable one", () => {
  for (const type of ["", "PERCENTAGE", "half", "fixed"]) {
    assert.equal(depositConfigProblem({ depositEnabled: true, depositType: type }), "type_missing", type);
  }
});

test("P0-10: these bounds are the ones resolveDepositPlan applies", () => {
  // A config this accepts must be one the checkout can derive an amount from. The bounds are
  // restated here as a pin on the pair, not as a second authority: percentage 1..100 integer,
  // flat above zero (deposit.service.ts lines for `percentage` and `flat`).
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "percentage", depositPercentage: 1 }), null);
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "percentage", depositPercentage: 100 }), null);
  assert.equal(depositConfigProblem({ depositEnabled: true, depositType: "flat", depositFlatAmount: "0.01" }), null);
});

test("P0-10: every problem has a sentence that names the missing answer", () => {
  for (const problem of ["type_missing", "percentage_missing", "flat_missing"] as const) {
    const line = DEPOSIT_CONFIG_COPY[problem];
    assert.ok(line && line.length > 10, problem);
    assert.doesNotMatch(line, /—/, "no em dash in new copy");
  }
  assert.match(DEPOSIT_CONFIG_COPY.type_missing, /percentage or a flat amount/);
  assert.equal(DEPOSIT_CONFIG_REFUSAL, "deposit_config_incomplete");
});
