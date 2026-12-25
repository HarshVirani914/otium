// The picture beside a job: a place Otium has a drawing of gets it, in any spelling, and every
// other place a general one, never another city's. The same job always looks the same.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CITIES, GENERAL, pictureOf, sceneOf, viewColoursOf } from "../web/src/sky/scenes.ts";

const scene = (place: string, workMode: string | null = null) => sceneOf({ place, workMode, company: "Hafenblick Logistik" });

test("a city is recognised in German and English, and inside a longer place", () => {
  assert.equal(scene("München"), "alps");
  assert.equal(scene("Munich, Bavaria, Germany"), "alps");
  assert.equal(scene("20457 Hamburg"), "harbour");
  assert.equal(scene("Köln"), scene("Cologne"));
  assert.equal(scene("BERLIN (Mitte)"), "tower");
});

test("of several places the first decides", () => {
  assert.equal(scene("Hamburg, Berlin"), "harbour");
  assert.equal(scene("Berlin or Hamburg"), "tower");
});

test("a place without a drawing gets a general one, not another city's", () => {
  for (const place of ["Stuttgart", "Lisbon", "", "Berlingen", "Frankfurt (Oder)", "Hamburgo Velho"]) {
    assert.ok(GENERAL.includes(scene(place)), place);
    assert.ok(!Object.values(CITIES).includes(scene(place)), place);
  }
});

test("a remote job without a place of its own is at sea, one with a place is there", () => {
  assert.equal(scene("Remote", "remote"), "sea");
  assert.equal(scene("Germany", "remote"), "sea");
  assert.equal(scene("", "remote"), "sea");
  assert.equal(scene("Berlin", "remote"), "tower");
});

test("a job keeps its picture, and companies differ", () => {
  const job = (company: string) => ({ place: "Berlin", workMode: null, company });
  assert.deepEqual(pictureOf(job("Kiesel Health")), pictureOf(job("Kiesel Health")));
  const skies = new Set(["Kiesel Health", "Tagwerk Software", "Almwerk Mobility", "Rheinton Media", "Windfeld Energie", "Lindenhof Optik"].map((c) => pictureOf(job(c)).colours.sky));
  assert.ok(skies.size >= 3, `${skies.size}`);
});

test("filling the page, a job's words read on its sky and its buttons on its ground, by day and in the dark", () => {
  const light = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const skies = new Set<string>();
  for (let i = 0; i < 60; i++) {
    for (const dark of [false, true]) {
      const { sky, near, ink } = viewColoursOf({ place: "Berlin", workMode: null, company: `Company ${i}` }, dark);
      skies.add(sky);
      assert.ok(contrast(ink, sky) >= 4.5, `${ink} on ${sky}`);
      assert.ok(contrast("#ffffff", near) >= 4.5, `white on ${near}`);
    }
  }
  assert.equal(skies.size, 12);
});
