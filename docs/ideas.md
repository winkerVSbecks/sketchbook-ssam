- terminal-charts with audio. Each "machine" should have a sound, and the sound should change based on the machine's state.
- anni-weaving was interesting and well received. See what else is possible and eventually add it to my portfolio.
- conformal-mapping/nalee was also well received. Maybe print some.
- Combine rubber-banding with stipling-noise to create a "rubber-stipple" effect. This could be used to create interesting textures or patterns.
- boids, especially with gradient tails, was super cool. Needs to be elevated to a full project.
- xor: I've basically created an aesthetic. But it lacks any concept. Not sure what "art" style is a good fit for it.
- development-of-concrete-art, quantum-equivalence, gravura, red-and-black are all related to the idea of rectangular grid compositions.
- curve-particles is very basic but was also popular.
- domain-polygon needs to be developed further. There is something interesting there, but it's not fully realized yet.
- Never really found a good application for clixo
- https://x.com/FigsFromPlums/status/2040534876584128631
- Nalee construction: https://x.com/caleb_ogg/status/1896021613231087754/photo/1 and https://x.com/caleb_ogg/status/1895893007515472126/photo/1

## New techniques to learn

For the prompt "A new tool in the toolbox. Take advantage of this day to learn a new technique." None of these are in the sketchbook yet, as of 2026-12-24.

- Circle inversion, repeated (top pick): place 4–6 uneven circles that touch or nearly touch, some running off the canvas. Invert each pixel through whichever circle it's in until it lands outside all of them (cap ~50 steps), then colour by the gap it lands in or by odd/even steps. Works as a fragment shader; drift the circles for motion. Only done so far as the one-off `1/z` warp in conformal-mapping. Crop in tightly so it doesn't become the textbook Apollonian gasket.
- Straight skeleton: move every edge of a polygon inward at the same speed; the corners trace ridges that split it into one facet per edge, like a hip roof. Cut the full square into irregular convex polygons and colour facets by edge direction. Could develop domain-polygon further. Concave polygons are the hard part. Avoid the low-poly look with large, uneven polygons and a small flat palette.
- Random domino tilings: grow an Aztec diamond by domino shuffling (delete colliding pairs, slide, fill the 2×2 holes by coin flip). The corners freeze into brickwork around a disordered circle. Four slide directions give four colours. Rotate 45° to fill the canvas; bias the coin to squash the circle into an ellipse.
- Hankin's method: send two rays from the midpoint of every tile edge and stop them where they meet, which makes Islamic star patterns. Follows on from the jali work.
- De Bruijn multigrids: overlay five sets of parallel lines and turn each crossing into a rhombus, which gives Penrose tilings. Very recognisable result.
- Quasicrystals: sum plane waves at 5 or 7 evenly spaced angles, then threshold. Order that never repeats. Close to the moiré and op-art work.
- Optimal transport: move one image's pixels or colours into another's arrangement at the least total cost. The most open-ended, and hard to finish in a day.
