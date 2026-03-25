# Repository Guidelines

## Project Structure & Module Organization

This repo is a small Deno-served browser game.

- `index.html`: page shell and script entrypoint
- `styles.css`: all UI and HUD styling
- `game.js`: Three.js gameplay, rendering, traffic, and player logic
- `server.ts`: Deno dev server with static serving and live reload
- `vendor/`: vendored Three.js runtime files
- `flake.nix`, `flake.lock`, `.envrc`: Nix + direnv development environment

Keep the project flat unless files grow substantially. If `game.js` keeps expanding, split by concern, for example `src/render/`, `src/sim/`, and `src/ui/`.

## Build, Test, and Development Commands

- `nix develop`: enter the project dev shell with Deno available
- `deno task dev`: run the local dev server at `http://localhost:8000` with live reload
- `deno task start`: run the server without file watching
- `deno task check`: run `deno check` against `server.ts` and `game.js`

Typical flow:

```sh
nix develop
deno task dev
```

## Coding Style & Naming Conventions

Use modern plain JavaScript with ES modules. Follow existing style:

- 2-space indentation
- semicolons enabled
- `const` by default, `let` only when reassigned
- `camelCase` for variables/functions
- `PascalCase` for classes
- `UPPER_SNAKE_CASE` only for top-level config-style constants when clearly warranted

Prefer small helper functions over long inline blocks. Keep rendering, simulation, and input logic separated.

## Testing Guidelines

There is no formal test suite yet. Minimum gate:

- run `deno task check` before handoff
- manually verify gameplay in the browser for any tuning or visual change

If automated tests are added later, place them near the feature or under `tests/`, and name them by behavior, for example `traffic_generation_test.ts`.

## Commit Guidelines

Use Conventional Commits, e.g.:

- `feat: add lane-based traffic variation`
- `fix: correct player steering roll`
