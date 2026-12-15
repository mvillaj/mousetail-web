---
version: 1
slug: "client-src-pages-coffeedetail-tsx"
primary_target: "client/src/pages/CoffeeDetail.tsx"
related_targets: ["client/src/styles/app/pages/_coffee.scss","client/src/components/FreshnessDial.tsx"]
---

## Scope

`/coffees/:id`, a coffee's own page. Mode: Operate. Owner at the bench (phone), on the counter (tablet), or reviewing at a desk. Also seen by other brewers via Explore (read-only, no bag state).

## Job

Two jobs held equally: know this bag (what it is, how fresh, its history of bags) and dial it in (where the shots stand, the one next change, log a shot). Finishing a bag is a first-class action: start a new bag (new roast date, shots kept) or mark it finished.

## Constraints

Keep the bag photo prominent. No filler stat tiles, no tag jumble, no spreadsheet shot table. One primary press per viewport (Log a shot). Coach card stays the only body-filled surface: this page does not use it.

## Direction contract

THESIS: The bag is the page's object, sitting on the counter with a freshness dial stamped on its corner, and the dial-in happens beside it. Refuses the category default of a header, a tag row, four stat tiles and a table.

OWN-WORLD: Mousetail as written in DESIGN.md: counter ground, soft surface cards, Fraunces heads, Figtree UI, Red Hat Mono figures, Shot Cups, fixed status hues for freshness zones (resting faint, in its window good, past its best bad).

STORY: The visitor sees which bag this is and how many days off roast it is, reads the roaster's label as a spec sheet, sees this bag's cups and the one next change, logs a shot, and when the bag runs out says so, starting the next bag in one step.

FIRST VIEWPORT: Desktop two columns, 5fr/7fr. Left, sticky: the bag photo large (4:5, 20px radius; bag photos are portrait and the user asked to keep the photo prominent), a 124px freshness dial overlapping its lower-right corner (zone segments, ink marker at today, mono day count), the roast date and zone in words below it, bag actions under that (Finished the bag / Start a new bag), earlier bags noted quietly. Right: h1, roaster line, a ruled spec label (origin, producer, process, varietal, altitude, roast), tasting notes as one sentence, a quiet summary line, then the Dialing-in card holding the next-pull line, the cup strip of this bag and the primary Log a shot. Shots grouped by bag below, full width. At 1020px and below: one column, title, then the bag and dial, then the Dialing-in card (the phone and tablet are the bench devices), then the label and bag actions. Title leads on phones so you know which coffee you're on before the photo. Visitors see no bag state (no dial, roast line, or actions).

FORM: Option 6 of my ranked list ("bag as object with freshness gauge"), dealt lead. Seed key 47ec9714.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
