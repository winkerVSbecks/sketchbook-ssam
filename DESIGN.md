---
name: Sketchbook Companion
description: Black, white and one hairline — the chrome of a working archive, where the sketches supply all the colour
colors:
  ink-black: '#000000'
  gallery-white: '#ffffff'
  tube-black: '#030712'
  tube-rule: '#ffffff33'
typography:
  numeral:
    fontFamily: "'MEK Sans', monospace"
    fontSize: 'clamp(4.5rem, 11vw, 10rem)'
    fontWeight: 400
    lineHeight: 0.9
  identity:
    fontFamily: "'MEK Sans', monospace"
    fontSize: '1.875rem'
    fontWeight: 400
    lineHeight: '2.8125rem'
  title:
    fontFamily: "'Recursive', monospace"
    fontSize: '1.75rem'
    fontWeight: 400
    lineHeight: '2.375rem'
  subtitle:
    fontFamily: "'Recursive', monospace"
    fontSize: '1.375rem'
    fontWeight: 400
    lineHeight: '2rem'
  lead:
    fontFamily: "'Recursive', monospace"
    fontSize: '1.125rem'
    fontWeight: 400
    lineHeight: '1.75rem'
  body:
    fontFamily: "'Recursive', monospace"
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: '1.625rem'
    fontVariation: "'MONO' 0.5, 'CASL' 0"
  label:
    fontFamily: "'Departure Mono', monospace"
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: '1.25rem'
    letterSpacing: '0.1em'
  code:
    fontFamily: "'Departure Mono', monospace"
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: '1rem'
rounded:
  none: '0px'
spacing:
  axis: '0.5rem'
  gutter: '1.5rem'
  rail: '2rem'
  section: '9rem'
components:
  masthead:
    backgroundColor: '{colors.tube-black}'
    textColor: '{colors.gallery-white}'
  placard:
    backgroundColor: '{colors.ink-black}'
    textColor: '{colors.gallery-white}'
    typography: '{typography.label}'
    padding: '0.25rem 0.5rem'
  button:
    backgroundColor: '{colors.gallery-white}'
    textColor: '{colors.ink-black}'
    typography: '{typography.label}'
    rounded: '{rounded.none}'
    padding: '0.5rem 1rem'
  button-hover:
    backgroundColor: '{colors.ink-black}'
    textColor: '{colors.gallery-white}'
---

# Design System: Sketchbook Companion

The Companion (`npm run companion`) is the one local app over the work. This file says how it looks and why. The values live in `archive-app/src/system/tokens.css`, the parts in `primitives.tsx` and `primitives.css` beside it, and every part is on show at `/styleguide`. If this file and the code disagree, the code is right: fix this file.

The look comes from the colophon of Varun's own site, varun.ca. Where the two differ, the site's code wins, except for the differences noted below.

## 1. Overview

**Creative North Star: "The Specimen Drawer"**

A drawer of numbered specimens: each work in a ruled frame, with a catalogue number and a printed label. Black ink on white paper, one line weight, everything lined up on one edge. The chrome is plain and firm so that it never has to be soft: it holds its place by being exact, not by fading into grey.

**Key characteristics:**

- Three inks: black, white, and the near-black of the masthead band. No grey.
- Solid 1px hairlines. No shadows, gradients or rounded corners.
- Three typefaces, each with one job, at one weight.
- Hover and focus invert to white on black, at once.
- Every sketch has a plate number and every series a catalogue number.
- All colour and motion comes from the work.

## 2. Colors

- **Ink Black** (#000000): all text, all rules, every fill.
- **Gallery White** (#FFFFFF): the ground of every place. Never tinted.
- **Tube Black** (#030712): the masthead band, and the current place's fill in navigation on paper. On the band the inks swap, and rules are white at 20%.

### Named Rules

**The Borrowed Color Rule.** The interface owns no hue. Every drop of colour on a page arrives inside a sketch or a render.

**The No Grey Rule.** Nothing is dimmed to show that it matters less. Rank is size and placement. An unavailable control is struck through. A placeholder is set in full ink.

**The Pair Rule.** Colour a component with `--sys-fg`, `--sys-bg` and `--sys-hairline`, never with a hex value. A surface (`sys-on-paper`, `sys-on-tube`) sets the pair, and inverting swaps it, so whatever is nested inside flips too.

## 3. Typography

Three voices, served from `archive-app/src/system/fonts/` so the app makes no request for type:

- **Recursive** speaks: titles, prose, rows, commands. Proportions are half-mono (`MONO 0.5`) for prose and fully mono (`MONO 1`) for code.
- **Departure Mono** labels: placards, buttons, navigation, captions, table headers, counts and catalogue numbers.
- **MEK Sans** announces: the wordmark, and the one large numeral that heads a place.

### Hierarchy

| Step     | Face           | Size / line     | Used for                              |
| -------- | -------------- | --------------- | ------------------------------------- |
| Numeral  | MEK Sans       | 4.5–10rem / 0.9 | the count that heads a place          |
| Identity | MEK Sans       | 30 / 45px       | the wordmark                          |
| Title    | Recursive      | 28 / 38px       | the name of what is on screen         |
| Subtitle | Recursive      | 22 / 32px       | a heading inside it                   |
| Lead     | Recursive      | 18 / 28px       | a section's opening sentence          |
| Text     | Recursive      | 16 / 26px       | prose; rows are 16 / 24px             |
| Label    | Departure Mono | 14 / 20px       | placards, buttons, navigation, counts |
| Code     | Departure Mono | 12 / 16px       | plate and catalogue numbers           |

Use the `--sys-type-*` tokens, which are whole `font` values.

### Named Rules

**The One Weight Rule.** Everything is weight 400. The shipped Recursive has no bold or italic, and none is faked.

**The Label Rule.** Placards, buttons, table headers and field names are upper case and tracked 0.1em. Navigation and captions are upper case and not tracked. Prose and sketch names in rows keep their own case.

**The Catalogue Rule.** A sketch is `P0446` and a series is `S012`, always in Departure Mono, so numbers line up in columns. They are counted by first commit date and can shift, so show them but never store them.

## 4. Elevation and layout

Flat. Nothing casts a shadow, and nothing is blurred or see-through. A dialog lies over the page with its own border and no scrim, so the page behind keeps its black and white.

**The Grid Edge Rule.** Boxes (frames, placards, lists, tables) sit on the page's grid edge. Bare text sits one axis (0.5rem) in, which lines it up with the text inside the boxes.

**The Hairline Rule.** A boundary is one solid 1px line. Neighbours share a line rather than each drawing one.

**The Rail Rule.** A section opens with a rail: its placard, with the hairline running on to the right edge.

These are desktop screens. They must hold at 1440 and 900px wide. Below 1120px the masthead closes up to stay on one line. Works puts its drawer over the set below 1240px.

## 5. Components

Import from `archive-app/src/system/index.ts` and put `className="sys"` on the root of the screen. If a part is missing, add it to the system and the style guide, not to one place.

- **Masthead, Nav:** the Tube Black band: wordmark, places, live counts (new renders, queued days), search and `?`. The app draws it. A place does not.
- **Placard, Rail:** a filled black label, alone or opening a section.
- **Frame:** one work in a window: a 17px title bar with a double rule and two boxes, the work fitted and never cropped, an optional footer.
- **ContactSheet, Specimen:** many works in shared frames, each square, with a caption of code and title. A path in a caption wraps after a slash (`Path`), never inside a name.
- **List, Row:** ruled rows with an optional code cell on the left and a count or action on the right.
- **Table:** a full grid of hairlines. A row with a link is one target and inverts whole.
- **CountBar:** label, outlined bar, count. The filled part is the share that belongs to the current pick.
- **Button, ToggleGroup, Field, Setting, TextInput, TextArea:** ruled boxes. The name of a field fills while you type in it. A text area grows with its text.
- **Panel, Dialog:** a titled window of settings, in the page or over it. A dialog taller than the window shows its own black scrollbar.
- **Numeral, PlateNumber, KeyHint, Code, EmptyState:** the large count, a catalogue number, keys, a command to copy, and what a place says when it has nothing to show.
- **LinkThrough, Wipe:** the way through to more (`See all from the first →`).

### States

- **Hover and keyboard focus** swap ink and ground at once, with no ring and no fade.
- **Current** in navigation and option groups holds the fill. Keyboard focus there adds an underline, so "chosen" and "here" stay distinct.
- **Current** in rows and count bars is a 6px filled square, because those invert whole under the pointer.
- **A focused work** has its frame or mat filled. The picture itself is never tinted, faded or inverted.
- **Selected** renders on the Renders contact sheet step back into a white mat inside their frame, with a tick bottom left. The picture gets smaller and is otherwise untouched.
- **The other signs on that sheet** each keep their own corner, so one render can carry them all: current is a 2px outline and the filled square top left, starred is a star top right, a video has a play sign bottom right. Its cells do not change on hover or focus; the keyboard moves the current render instead.
- In Windows high contrast, where fills are dropped, focus gets an outline.

### Motion

Two things move: a link-through label fills from the left, and a count bar changes width, both over 350ms with `cubic-bezier(0.25, 1, 0.5, 1)` (`--sys-motion`). The mat closing round a focused specimen uses the same timing. `prefers-reduced-motion` turns all of it off.

### Where it differs from varun.ca on purpose

- Command chips move to the next line whole, because a break inside `--dry-run` misreads.
- Works in a contact sheet are fitted, not cropped to a square.
- Focused navigation adds the underline; on the site, focus and current look the same.

## 6. Other surfaces

- **Sketch chrome (`src/ui`)** keeps the older "Flat File" look: near-black ink, pencil grey, the system font, set in the `theme` of `src/ui/types.ts`. It is drawn on a canvas over the art, and the rules above do not apply to it.
- **Terminal desktop (`src/tui`)** takes its theme from a sketch's own palette.
- **`gallery.html`** runs dark (#111 page, black cells, 12px gaps) because live sketches are shown against black. It is a utility and borrows nothing else.

## 7. Do's and Don'ts

### Do:

- **Do** use the tokens and primitives, and look at `/styleguide` first.
- **Do** say what is there and what to run. Commands are shown to copy, never run from a button.
- **Do** keep every control reachable by keyboard and list a place's keys in the shared `?` sheet.
- **Do** check a change at 1440 and 900px wide, with the keyboard as well as the pointer.

### Don't:

- **Don't** add a hue, a grey or an opacity to the chrome.
- **Don't** add shadows, gradients, blur or rounded corners.
- **Don't** add a fourth typeface, a second weight, or fake bold.
- **Don't** crop, fade or filter a sketch to show a state.
- **Don't** reach for **creative-coder maximalism**: dark neon, glitch or CRT effects, cursor trails. The pixel faces are labels, not a retro theme.
- **Don't** build **template-portfolio** grammar: heroes, badges, floating cards.
- **Don't** add **social-feed dynamics**: masonry, view counts, engagement chrome.
- **Don't** indulge **art-world pretension**: splash screens, fade-ins, scroll-jacking.
