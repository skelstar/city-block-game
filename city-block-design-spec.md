# City-Block design spec

2026-12-17 · Sean

## Overview

City-Block is a single-player, isometric browser game in which you develop one city block and stay on as its landlord. You repair a run-down building, stack new rooms around a central courtyard and later run a night market there. You can go broke.

- **Modes:** Career (money, loans, losing) and Sandbox (unlimited money, everything unlocked, no bank).
- **Platform:** desktop browser first, mouse and keyboard.
- **Art:** looks matter from the start. Buildings are low-poly 3D models generated in code with flat shading, so every angle comes free and each building can vary.
- **Career goal:** repay the mortgage and reach reputation 80.
- **Not in version 1:** multiplayer, building or changing anything outside the block (traffic is only scenery), more than one block, eras of history.

## Game design

### The block

The block is small and cosy: by default a 5 × 5 grid with a 3 × 3 courtyard in the middle. Rooms ring the courtyard on the other 16 cells, one room deep, and each fills one cell on one floor. There are four floors, counting the ground floor, and a room needs another room or the ground under it. The one exception is the bridge over the gateway: its first upstairs rooms need nothing under them. A room with a room above it cannot be removed.

The player picks the block size when starting a game:

| Block | Courtyard | Ring | Gateway |
| --- | --- | --- | --- |
| 5 × 5 (default) | 3 × 3 | One room deep, 16 cells | 1 cell |
| 7 × 7 | 3 × 3 | Two rooms deep, 40 cells | 1 cell |
| 8 × 8 | 4 × 4 | Two rooms deep, 48 cells | 2 cells |

A gateway, fixed in the middle of one side and cutting through the whole depth of the ring, lets the public into the courtyard. It runs through the ground floor, and rooms above may bridge over it. Courtyard-facing rooms get a pleasant outlook and the market noise. Street-facing rooms get foot traffic and road noise. In a ring one room deep, most rooms face both, and only the corners face the street alone.

You start with an old two-storey row of rooms, one room deep, on the street edge opposite the gateway, partly let and earthquake-prone. Strengthening a stack costs money and is required before you build higher on it. A quake can damage unstrengthened rooms.

### The neighbourhood

The block sits among streets and other people's property. **The player cannot build on, buy or change anything outside the block.** Part of the game is coping with whatever the neighbourhood is, and whatever it becomes.

Each side of the block has a street, and something across it. At the start of a game, both are picked from the random seed, and each street gets a name. The gateway side is never a quiet lane. One street may also have a bus stop on the block's side.

| Street | Foot traffic | Noise |
| --- | --- | --- |
| Main road | High | High |
| Local street | Medium | Low |
| Quiet lane | Low | None |

| Across the street | Foot traffic | Noise | Outlook | Liked by | Disliked by |
| --- | --- | --- | --- | --- | --- |
| Park | Low | None | Good | Family, retiree, professional | |
| Terraced houses | None | None | Fair | | |
| Shops | Medium | Low | Plain | Student | |
| Offices | Medium | None | Plain | Café, takeaway | |
| Pub | Medium | High at night | Plain | Student, bar | Family, retiree |
| School | Medium | Medium by day | Fair | Family, bakery | Retiree, professional |
| Building site | None | High | Poor | | All residents |
| Bus stop | High | Low | | Student, retiree, café, bakery, takeaway | |

All of these are starting guesses, kept in a settings file and tuned by playing. A room feels the street on every side it faces, so a corner room feels two streets. Rooms facing only the courtyard are sheltered from the streets, but not from the night market.

**Changes.** The neighbourhood changes over time through random events: a bus route opens or closes, a building site appears and later becomes offices or houses, road works make a street noisy for a few months, a pub closes. Most changes are announced in the news three to six months ahead, so the player has time to prepare.

**Coping.** The player can never stop a change, only work around it:

- **Placement:** choose which rooms become shops or flats, and which tenant goes where, to suit each street.
- **Rent:** discount a noisy room to keep its tenant, or charge more for a park view.
- **Advertising:** aim campaigns at tenants who like what's across the road, such as students next to a pub.
- **Upgrades:** soundproofing and double glazing cut street noise, and window boxes soften a poor outlook. They improve a room, not the street.
- **Changing use:** when a lease ends, re-let a shop to a trade that suits the new street, such as a café when offices open opposite.
- **The courtyard:** courtyard rooms and the night market depend only on the block itself, so they are a refuge when the streets turn against you.
- **Warnings:** use the notice period to soundproof, adjust rents or renew leases before a change arrives.

### Tenants

Each tenant has a happiness score from 0 to 100. Neighbours are rooms that share a wall, floor or ceiling.

| Tenant | Where | Likes | Dislikes |
| --- | --- | --- | --- |
| Student | Any floor | Low rent, takeaway, bar | High rent |
| Family | Floor 2 and up | Roof garden, bakery | Bar nearby |
| Professional | Floor 2 and up | Café, high floor | Noise, poor repair |
| Retiree | Any floor, lift needed above 2 | Quiet, café | Bar, night market |
| Bakery | Ground | Residents nearby | Another bakery |
| Café | Ground | Offices, foot traffic | Another café |
| Bar | Ground | Students, night market | Retirees nearby |
| Takeaway | Ground | Bar, students | Another takeaway |
| Office | Floor 1 and up | Café | Noise |

A tenant who stays below 35 happiness for two months gives notice.

### Filling rooms

Empty rooms get a few applicants each month. Advertising changes who applies: flyers draw students, online listings draw a mix, and a glossy campaign draws professionals. You choose who gets the lease and set the rent.

### Night market

Once unlocked, you place stalls, lights and seating in the courtyard and pick how many nights a month it runs. It earns stall fees and raises reputation. It also adds noise to rooms facing the courtyard. A crowded layout creates queues and lowers takings.

## Economy and progression

One turn is one month. All figures are starting guesses in game dollars, to be tuned by playing. They were first set for an 8 × 8 block, so the mortgage and loans must be scaled to the chosen block size.

| Item | Starting value |
| --- | --- |
| Cash | $100,000 |
| Mortgage | $600,000 at 7% a year ($3,500 interest a month) |
| Overdraft limit | $20,000 |
| Residential rent | $1,000–2,200 a month |
| Shop rent | $2,000–3,500 a month |
| Rates, insurance, upkeep | $250 per room a month |
| New room | $40,000 |
| Strengthen one stack | $25,000 |

### Monthly tick

1. Collect rent and stall fees.
2. Pay interest and running costs.
3. Age the building, lowering repair scores.
4. Recalculate happiness and process notices.
5. Update the wider economy (boom, steady or slump) and reputation.
6. Generate applicants and random events, including neighbourhood changes and their warnings.
7. Check for a win or loss.

You lose if cash is below the overdraft limit at the end of a month. You may repay the mortgage early, and the bank lends more only against higher rental income.

**Reputation** (0–100) moves toward average tenant happiness, with a boost from the night market. It affects how many people apply and what rent they accept.

### Levels

| Level | Reached at | Unlocks |
| --- | --- | --- |
| 1 | Start | Flats, basic shops, flyers, window boxes |
| 2 | Reputation 40 | Soundproofing, double glazing, online listings, office |
| 3 | Reputation 55 | Night market, roof garden |
| 4 | Reputation 70 | Lift, solar panels, glossy campaign, floors 5 and 6 |

## Screen and rendering

The block sits in the centre, with its streets and the property across them around it. Cash, month, reputation and level run along the top. A build menu is on the left, details of the selected room are on the right, and an **End month** button is at the bottom right.

- **Camera:** an orthographic 3D camera, so the view keeps the flat isometric look. It starts looking down at 30° from a corner and can tilt between 15° and 80°.
- **Units:** one cell is one unit; one floor is 0.8 units high. Grid x runs along the 3D x axis and grid y along z.
- **Picking:** a ray from the pointer finds the nearest visible room, or else the ground cell under it.
- **Controls:** pan (drag, or ↑ and ↓), zoom (scroll), turn freely (right-drag) or a quarter at a time (← and →, Q and E, or buttons, easing in and out), tilt (right-drag or a slider) and a floor slider that hides upper levels.
- **Light:** sun and shadows by day. At night, windows, shopfronts, street lamps and string lights over the courtyard glow.
- **Feedback:** tint rooms by happiness, and show why a tenant is unhappy on hover.
- **Charm:** a small colour palette, varied rooflines, awnings, lit windows at night and little people in the courtyard.

## Architecture and data

The game runs entirely in the browser, and a small backend only stores saved games. That keeps play instant and the server simple.

| Part | Choice | Job |
| --- | --- | --- |
| Simulation | TypeScript, no UI dependencies | Rules, economy, monthly tick |
| Rendering | Three.js | 3D view, lighting and picking |
| Panels | HTML and CSS | Menus and details |
| Backend | ASP.NET Core minimal API | Save and load |
| Database | SQL Server (SQLite locally) | One row per save |
| Tests and build | Vitest, Vite, xUnit | Unit tests and bundling |

**API:** `POST /saves` returns an unguessable save ID. `GET /saves/{id}` loads it and `PUT /saves/{id}` overwrites it. Version 1 has no accounts. Limit request size and rate. The browser also autosaves to local storage.

**Saved state:** schema version, random seed and generator position, mode, block size, neighbourhood (each side's street, its name, what's across it and any bus stop) and announced changes, month, cash, mortgage, reputation, level, economy phase, rooms (position, type, repair, strengthened, upgrades), tenants (type, room, rent, happiness) and market items.

**Rules for the code:**

- Player actions are commands that take a state and return a new one.
- Randomness comes from the seeded generator, so a game can be replayed.
- Prices, tenant types, neighbour and neighbourhood effects, and unlocks live in JSON files.

A leaderboard would need the server to check results, so it is left out.

## Build plan

Each milestone ends with something you can play or test.

1. **Grid:** draw the block, courtyard, gateway and neighbourhood, place and remove rooms, choose the block size, turn, tilt and use the floor slider. Agree the look before moving on.
2. **Money:** monthly tick, rent, costs, mortgage and losing.
3. **Tenants:** applicants, leases, happiness, neighbour effects and neighbourhood effects.
4. **Old block:** repair, strengthening and quakes.
5. **Progression:** advertising, reputation, levels, neighbourhood changes, winning and Sandbox mode.
6. **Night market:** stalls, visitors and noise.
7. **Saving:** backend, database and autosave.

### Instructions for the AI

- Read this whole spec first, then build one milestone at a time and stop for review.
- Write tests for every simulation rule before moving on.
- Keep the simulation free of Three.js and DOM imports.
- Put tunable numbers in JSON, never in code.
- Ask when the spec is unclear or two rules conflict.
- After milestone 3, add a script that simulates 100 games and reports how often and how fast players go broke.
