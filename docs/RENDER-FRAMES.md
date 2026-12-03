# Render frame

The `?view=render` view shows one still, `hero` (render.ge C003, May 2024, the street view of the Tsereteli Ave facade), with an SVG band for each residential floor (6–29). It is a stop-frame, not a 360° turn.

The viewer reads `public/data/render-frames.json`: `floorMin` 6, `floorMax` 29, one frame with the facade polygon in image pixels (1600 × 1800). Floor bands are spaced evenly between the bottom edge (floor 6) and the top edge (floor 29) of the polygon. Each band is filled green for the share of available apartments on that floor and red for the rest (`src/floor-match.js`).

To add a frame, put the WebP under `public/renders/`, add an entry with the facade corners for the new camera, and check the bands against the render at 1440, 768 and 390 px wide.
