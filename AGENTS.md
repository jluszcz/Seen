# AGENTS.md

This file provides guidance to AI coding agents when working with code in this repository.

## Project Overview

**Seen** is a personal tracker for things you've seen across user-defined categories. It is a Cloudflare Worker
with a D1 database and a Preact + htm frontend. Sign-in is Cloudflare Access, configured in the dashboard;
token verification in `src/access.js` is what protects the API on hostnames Access doesn't cover.
Locally `DEV_USER_EMAIL` stands in for a token.

## Build & Checks

The frontend source is `frontend/`; esbuild bundles it into `public/`. **Never edit `public/script.js` or
`public/styles.css`** — they are gitignored build output.

**Before committing any change, run `npm run format:check`, `npm run lint`, `npm run build`, and `npm test` locally
and confirm they all pass.** These are exactly the checks CI runs. The CI check is named **"Build, Test & Lint"**,
which is the name branch-protection rulesets must reference.

## Local Database

```bash
npx wrangler d1 migrations apply seen --local
npx wrangler d1 execute seen --local --file=seed.sql      # representative seed data
npx wrangler d1 export seen --output=prod.sql             # then execute it --local to sync prod data down
```

## Testing

- `test/frontend/` tests logic only, with no DOM. This is a deliberate constraint: any decision worth testing gets
  extracted into a pure helper in `frontend/utils.js` rather than tested through rendered output. The wiring inside
  `App` is therefore uncovered — be correspondingly careful editing it.
- Worker tests apply the repository's own migrations. Do not hand-roll schema in tests — it drifts.

## Data Model

`items.category` holds the category's `name` slug, a foreign key by convention only — nothing enforces it, which is
why deleting a category that still has items returns 409. IDs are UUIDs generated client-side.

## Frontend Invariants

- **Batch state resets from a single `useEffect` keyed on `category`.** Per-handler resets let selections from one
  category survive into another, where Apply silently updates rows the user can no longer see. Any new path that
  changes the category is covered automatically; do not add per-handler resets.
- **Deleting a category only clears the item view when it is the current one** (`categoryDeletionEffects`). The
  fetch effect keys off `category`, so clearing items without changing the category blanks a table whose rows are
  still there.
- **Every path that changes the category writes it to the URL too**, through `writeCategoryUrl`, or reload and
  back/forward return to the wrong one.
- **Row order is held after an inline save** so an edited row doesn't jump away mid-edit. Editing another row
  deliberately does not release the hold, since that re-sort would shift rows under the pointer. Every release goes
  through `releaseHold`, which bumps an epoch so a save already in flight (blur fires on the mousedown of the
  releasing click) cannot restore the hold.
- **Selections deliberately survive filtering**, so the batch panel labels how many are hidden.
- **Escape cancels an inline edit** via a `cancelledRef` flag, so the synthetic `onBlur` that follows is a no-op.
- **A failed action never unmounts the table; only a failed load does.** Unmounting it discards text being typed and
  the batch selection kept for a retry. A failed inline save keeps its text in `failedSaves` for the same reason, and
  batch editing is refused while any is waiting, because the two could overwrite each other.
- **A new entry is a `draft`, not an item, until its description is saved.** Anything that treats rows as stored (filters,
  sorting, selection, CSV) must keep using `items`. The draft's id is fixed when it opens, which is what makes a
  create that got no answer safe to retry, and its row keeps that key so focus and open cells survive the save.
- **A request can outlive the category it was sent from.** After an `await`, anything that adds rows or
  sets selection, batch or failed-save state compares `viewEpochRef` first; updates matched by row id are harmless.
- **The frontend reads any 403 as signed out** (`isSignedOut`), because the Worker sends one only for a missing or
  invalid Access token. A 403 with another meaning needs a different status or a change there.
- **`localStorage` access is always guarded**: it throws outright in some browsers.

## Configuration Notes

- `.env` is a symlink to `~/.config/envrc/seen`, not part of the repo; Wrangler and the Vitest pool load it as
  Worker secrets, which is why `npm test` prints "Using secrets defined in .env". There is deliberately no
  `.env.example`; the README covers the variables.
- The `database_id` in `wrangler.toml` is committed intentionally. A D1 database ID is a routing identifier, not a
  credential.
