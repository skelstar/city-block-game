# City-Block

A cosy single-player browser game about developing one city block and staying on as its landlord. You build rooms around a courtyard, cope with whatever the neighbourhood throws at you, and try not to go broke.

- **Design:** [city-block-design-spec.md](city-block-design-spec.md)
- **Status, decisions and code layout:** [AGENTS.md](AGENTS.md)

## Running it

You need Node.js. Then:

```sh
npm install
npm run dev
```

Open http://localhost:5173.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the game with live reload |
| `npm test` | Runs the tests |
| `npm run build` | Type-checks and builds into `dist/` |

## Controls

| Input | Action |
| --- | --- |
| Click | Add a room (or remove one, with the Remove tool) |
| 1 and 2 | Switch between adding and removing rooms |
| ← and →, or Q and E | Turn the block a quarter |
| Right-drag | Turn freely and tilt |
| Left-drag, or ↑ and ↓ | Pan |
| Scroll | Zoom |

Built with TypeScript, Three.js and Vite.
