# Notes for AI assistants

Read this file first, then [city-block-design-spec.md](city-block-design-spec.md), which is the source of truth for the game's design. This file records what is built, the decisions behind it, and how to work on the code.

## Where things stand (2026-12-17)

- **Milestone 1 (Grid) is built**, in 3D, and pushed to `main`. It covers the block, courtyard, gateway, placing and removing rooms, choosing the block size, turning, tilting, the floor slider and the neighbourhood scenery.
- **Next is milestone 2 (Money):** monthly tick, rent, costs, mortgage and losing. Check with Sean before starting, since each milestone ends with his review.
- Neighbourhood **effects** on tenants come in milestone 3, and neighbourhood **changes over time** in milestone 5. Their numbers are already in `src/data/neighbourhood.json`, but no rule uses them yet.

## Decisions made so far

These were agreed with Sean and are reflected in the spec. Don't reverse them without asking.

- **Block size:** 5 × 5 by default, with 7 × 7 and 8 × 8 offered when starting a new game. On 5 × 5 the ring is one room deep around a 3 × 3 courtyard, and the gateway is one cell wide.
- **3D, not 2D:** rendering uses Three.js with an orthographic camera, chosen for building variety and free turning. The PixiJS 2D version and the Kenney sprites were tried and removed.
- **No transparency:** rooms never fade. Instead, buildings across the two streets nearest the camera are drawn cut down to their ground floor, and the cut swaps as the camera turns.
- **The neighbourhood is outside the player's control.** The player can't build on, buy or change anything beyond the block, and copes through placement, rent, advertising, upgrades, changes of use, the courtyard and advance warnings (see the spec's "The neighbourhood" section).
- **Traffic keeps left.** This was chosen arbitrarily, and cars are scenery only.
- **Controls:** left-drag or ↑/↓ pans, ← and → (or Q and E) turn a quarter with easing, right-drag turns freely and tilts, scroll zooms, 1 and 2 switch between adding and removing rooms.

## Running it

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # Vitest
npm run build   # type-check, then a production build in dist/
```

## Code layout

| Path | What it holds |
| --- | --- |
| `src/sim/` | Game rules in plain TypeScript, with no Three.js or DOM imports. `block.ts` (layouts, game state, new game), `commands.ts` (place and remove rooms), `neighbourhood.ts` (generating the surroundings), `random.ts` (seeded generator). |
| `src/render/` | Three.js drawing. `buildings.ts` generates each room's mesh from its cell, `world.ts` draws the ground, courtyard, lights and people, `neighbourhood.ts` draws the streets, the property across them, traffic and street signs, `materials.ts` shares materials and switches them for night. |
| `src/main.ts` | Wires it together: camera and controls, picking with a raycaster, hover text, the build and remove tools, and the panels. |
| `src/data/` | Tunable numbers and colours in JSON: `block.json` (sizes and floors), `look.json` (colours, camera, lighting), `neighbourhood.json` (streets, what's across them, effects). |
| `tests/` | Vitest tests for the rules, plus wall-face classification. |

## Rules for the code

From the spec, plus what has worked so far:

- Player actions are functions that take a state and return a new one. Never mutate `GameState`.
- All randomness comes from `src/sim/random.ts`, seeded from `GameState.seed`. The generator's position isn't saved yet; that's needed before milestone 7 (saving).
- Tunable numbers belong in `src/data/*.json`, not in code.
- Every simulation rule gets a test before moving on.
- A building's look is derived from its cell with `variant(x, y, salt)`, so it survives turning and rebuilding.
- Stop for Sean's review at the end of each milestone, and ask when the spec is unclear or two rules conflict.

## Checking it visually

Sean judges each step by how it looks, so share screenshots when changing anything visible.

In the dev server only, `window.cityBlock` offers three helpers for browser tests:

- `newGame(seed, size)`: starts a set game and returns its neighbourhood.
- `place([[x, y, floor], ...])`: places rooms.
- `screenOf(x, y, floor)`: gives a cell's position on screen.

Earlier screenshots came from headless Microsoft Edge driven by `playwright-core` (installed outside the repo), using SwiftShader for WebGL.

## Housekeeping

- Work on `main`. The repo is set to commit as Sean's personal address, and `origin` is `github.com/skelstar/city-block-game`.
- `.vscode/settings.json` holds Sean's editor colours and is deliberately left untracked.
- The bundle is about 157 KB compressed, mostly Three.js, so `vite.config.ts` raises the chunk-size warning limit.
- Every room is rebuilt whenever the state changes. That's fine at these sizes; revisit it if larger blocks get slow.
- The spec's money figures were set for an 8 × 8 block and need scaling to the block size in milestone 2.
