import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Home from "../src/app/page";
import SiteNav from "../src/components/site-nav";

test("landing page and navigation link to all three application areas", () => {
  const landing = renderToStaticMarkup(createElement(Home));
  const nav = renderToStaticMarkup(createElement(SiteNav));
  for (const href of ["/request-service", "/dashboard", "/test-tools"]) {
    assert.ok(landing.includes(`href=\"${href}\"`));
    assert.ok(nav.includes(`href=\"${href}\"`));
  }
  assert.match(landing, /Every enquiry/);
  assert.doesNotMatch(landing, /To get started, edit/);
});
