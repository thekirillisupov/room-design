# RoomDesign — Floor Plan → 3D Interior Editor

A browser-based tool for interior designers: upload a floor plan image,
trace the walls, and instantly get an editable 3D model of the apartment
where you can place and restyle furniture.

## Features

**2D Plan editor**
- Upload any floor plan image (drag & drop or the **Plan** button)
- **Scale** tool — click two points over a known dimension and enter the real
  distance in meters; everything else becomes real-world sized
- **Wall** tool — click-to-click wall tracing with endpoint and angle
  snapping (hold `Shift` for free angles)
- **Door** / **Window** tools — click on a wall to place an opening;
  drag it along the wall, edit its width in the side panel
- **Detect** — experimental automatic wall detection from the image
  (works best on clean plans with dark walls; review the result and clean
  up with Select/Delete)
- Adjustable wall height, wall thickness and plan image opacity

**3D view**
- Walls are extruded to real height with door and window openings,
  glass panes, door slabs and a textured floor
- Furniture catalog (19 items): beds, sofa, armchair, tables, chairs,
  wardrobe, desk, bookshelf, TV stand, kitchen run, fridge, bathroom set,
  washer, rug, plant, floor lamp — all procedural, no assets to download
- Click a catalog item, then click in the room to place it
- Drag furniture to move — items snap back-to-wall when near a wall
  (hold `Alt` for free placement), `R` to rotate, `Del` to remove,
  Duplicate button and a size slider in the panel
- Click any furniture to recolor it; click walls or floor to change
  wall color and floor material (wood / tile / dark tile / concrete / carpet)
- Furniture footprints are drawn on the 2D plan, so both views stay in sync
- View controls: orbit camera, **Low walls** mode to look inside, **Top** view
- **📷 PNG** — export a snapshot of the current 3D view for presentations

**Projects**
- Undo/redo for every edit (`Ctrl+Z` / `Ctrl+Shift+Z`)
- Autosaves to the browser (localStorage)
- **Save** / **Open** — export and import the whole project as a JSON file
  (includes the plan image)
- **Demo** — loads a sample two-room apartment to explore

## Run it

```bash
npm install
npm run dev      # development server, opens on http://localhost:5173
npm run build    # production build into dist/
npm run preview  # serve the production build
```

No backend required — everything runs in the browser, so `dist/` can be
hosted on any static hosting (GitHub Pages, Netlify, …).

## Typical workflow

1. Press **Plan** (or drop an image) and upload your floor plan.
2. Press **Scale**, click the two ends of a known dimension on the plan
   (e.g. a dimension line or a wall you know the length of), type the
   distance in meters.
3. Trace the walls with the **Wall** tool (or try **Detect** first).
4. Add **Door**s and **Window**s by clicking on walls.
5. Switch to **3D View** and furnish: pick items from the catalog, drag
   them into place, rotate with `R`, recolor via the right panel.
6. **Save** the project to a file to continue later or share with a client.

## Tech

- [Three.js](https://threejs.org/) for the 3D scene (walls are generated
  from the traced plan, furniture is built from primitives at runtime)
- Plain Canvas 2D for the plan editor
- [Vite](https://vitejs.dev/) for dev server and bundling
- No framework, no backend, no external 3D assets
