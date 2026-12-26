---
name: Otium
description: A horizon under the sky of the hour; the sun marks what to do next.
colors:
  background: "#ffffff"
  ink: "#0b1230"
  mist: "#eef4fa"
  sky: "#dcebf8"
  muted-ink: "#4c5874"
  sun: "#ff4d1f"
  notice: "#ffc83d"
  success: "#0c7043"
  warning: "#945200"
  info: "#1d56c9"
  destructive: "#b3261e"
  night: "#0a1122"
  night-card: "#131e38"
  night-ink: "#eef2fb"
typography:
  heading: "Gabarito"
  body: "Figtree"
  figures: "Geist Mono"
rounded: "0.75rem"
---

# Design

The values live in `web/src/index.css`; this page says what they mean. Where the two differ, the code is right.

## Idea

Every page stands under the sky of the current hour: morning, afternoon, evening or night
(`web/src/sky/`). On Jobs the sky also tells the day: the sun stands where the time is, and each application
sent today is a mark along the hours. Below the horizon the page is plain ink on white, so that lists and
postings are easy to read.

## Colour

- **Ink** carries text and most buttons.
- **Sun** is the logo's orange. It marks a page's one main action and what is current or being worked on. Never
  use it for decoration or for a second button.
- **Notice** is the yellow of what waits for the user. It keeps ink text by day and by night (`.on-notice`).
- **Success, warning, info and destructive** are states. A state is always also said in words.
- **Mist and sky** separate areas; there are few borders and no shadows on the page.

The dashboard is light by day and dark from the evening on. Settings can make it follow the Mac or keep one. Both
looks need the same contrast: 4.5:1 for text, 3:1 for edges and focus rings.

## Type

Gabarito for headings, Figtree for everything else, Geist Mono for figures that are compared. All three are bundled;
nothing is loaded from the network.

## Parts

Shared parts are in `web/src/ui/`, built on ui-sdk. Use them before making a new one. A list has its open item beside
it. Controls are at least 44 px high, and everything works with the keyboard.

## Motion

Short and only to explain a change: pages cross-fade, a notice eases in, the next job rises over the horizon.
Nothing moves when the user asked for reduced motion.

## Words

Plain and short, in the terms of `CONTEXT.md`. A button says what it does. An empty page says what belongs there and what
to do next.
