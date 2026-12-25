// The dashboard's addresses: the pages of the navigation, their views, and every address an
// earlier version, a notification or a document may still open.

import assert from "node:assert/strict";
import { test } from "node:test";

import { NAV, routeFromHash, viewsOf } from "../web/src/routes.ts";

const place = (hash: string): string => {
  const { view, tab } = routeFromHash(hash);
  return tab ? `${view}/${tab}` : view;
};

test("Jobs is the first page, and an unknown address opens it", () => {
  for (const hash of ["", "#", "#jobs", "#jobs?text=python&page=2", "#nowhere", "#/jobs"]) assert.equal(place(hash), "jobs");
});

test("every page of the navigation and each of its views opens itself", () => {
  for (const { href, view } of NAV) assert.equal(routeFromHash(href).view, view);
  for (const view of ["applications", "cvs", "profile", "settings"] as const) {
    assert.ok(viewsOf(view).length > 1, view);
    for (const { id, href } of viewsOf(view)) assert.equal(place(href), `${view}/${id}`);
  }
  assert.deepEqual(viewsOf("jobs"), []);
});

test("earlier addresses open the page their content moved to", () => {
  const moved = {
    "#today": "autopilot",
    "#autopilot": "autopilot",
    "#needs-you": "applications/needs-you",
    "#job=job-12": "applications/all",
    "#applications/sent": "applications/sent",
    "#applications/answered": "applications/answered",
    "#base-cvs": "cvs/base",
    "#make-cv": "cvs/make",
    "#cvs/models": "cvs/models",
    "#settings/tailoring": "cvs/models",
    "#tailoring": "cvs/models",
    "#uploads": "profile/documents",
    "#answers": "profile/forms",
    "#documents": "profile/documents",
    "#settings/accounts": "profile/accounts",
    "#settings/mailbox": "profile/accounts",
    "#vault": "profile/accounts",
    "#settings/secrets": "settings/advanced",
    "#settings/boards": "settings/sources",
    "#limits": "settings/advanced",
    "#settings/nothing": "settings/search",
  };
  for (const [hash, to] of Object.entries(moved)) assert.equal(place(hash), to, hash);
});
