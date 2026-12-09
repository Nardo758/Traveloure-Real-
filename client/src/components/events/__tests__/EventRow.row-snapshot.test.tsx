import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { EventRow } from "../EventRow";

test("layout=row output matches the stored snapshot", () => {
  const html = renderToStaticMarkup(
    <EventRow
      id="e1"
      testIdPrefix="snap"
      firstDate="2026-11-20"
      countdown="IN 11 DAYS"
      tag="FESTIVAL"
      title="Kyoto Jazz Weekend"
      lines={[
        { text: "Kyoto \u00B7 Gion", tone: "muted" },
        { text: "Nov 20-22 \u00B7 Hall 1" },
      ]}
      photo={{ src: "https://upload.wikimedia.org/a.jpg", credit: "A, CC0" }}
      actions={<button type="button">Details</button>}
    />,
  );
  const hash = crypto.createHash("sha256").update(html).digest("hex");
  assert.equal(hash, "7b61c914d0d6e551c50af68c90a99d2777a4a39ff0d90eedc299bbbad25f3ba1");
});
