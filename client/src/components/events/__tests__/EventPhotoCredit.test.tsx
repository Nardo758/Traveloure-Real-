import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { EventPhotoCredit } from "../EventPhotoCredit";

test("Unsplash credit links photographer and site; without authorUrl only site", () => {
  const html = renderToStaticMarkup(<EventPhotoCredit author="Aiko" authorUrl="https://unsplash.com/@aiko" licence={null} source="Unsplash" />);
  assert.match(html, /Photo by/);
  assert.match(html, /href="https:\/\/unsplash.com\/@aiko"/);
  assert.match(html, /href="https:\/\/unsplash.com"/);
  const noUrl = renderToStaticMarkup(<EventPhotoCredit author="Aiko" licence={null} source="unsplash" />);
  assert.match(noUrl, /Aiko/);
  assert.doesNotMatch(noUrl, /href="https:\/\/unsplash.com\/@/);
});

test("Commons credit is the old-card Photo: author / licence, via source; missing licence or author returns null", () => {
  const html = renderToStaticMarkup(<EventPhotoCredit author="Basile" authorUrl="https://commons.test/u" licence="CC BY-SA 4.0" source="Wikimedia Commons" />);
  assert.match(html, /Photo: /);
  assert.match(html, /Basile/);
  assert.match(html, / \/ CC BY-SA 4.0, via Wikimedia Commons/);
  assert.equal(renderToStaticMarkup(<EventPhotoCredit author="Basile" licence={null} source="Wikimedia Commons" />), "");
  assert.equal(renderToStaticMarkup(<EventPhotoCredit author="" licence="CC0" source="Wikimedia Commons" />), "");
});
