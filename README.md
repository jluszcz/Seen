# Seen

A personal tracker for things you've seen — friends, family, shows, concerts, or any custom category. Built on Cloudflare Workers with a D1 SQLite database and protected by Cloudflare Access.

## Features

- Track items across user-defined categories
- Inline cell editing — click to edit, Enter/blur to save, Escape to cancel; a new entry isn't saved until it has a description
- Notes column auto-hides when all values in a category are empty
- Sortable columns and per-column filters; infinite scroll loads 25 rows at a time
- Categories are fully dynamic — add or remove them from the UI
- The current category is in the URL, so reload, bookmarks and back/forward keep it
- Batch edit mode — select rows and set a date or notes on all of them at once
- CSV export of the current category
- Light/dark theme toggle that follows the OS preference until you override it
- Authentication via Cloudflare Access

## Stack

| Layer    | Technology                           |
| -------- | ------------------------------------ |
| Backend  | Cloudflare Workers + Hono + Zod      |
| Database | Cloudflare D1 (SQLite)               |
| Frontend | Preact + htm, bundled with esbuild   |
| Auth     | Cloudflare Access                    |
| Testing  | Vitest + `@cloudflare/vitest-plugin` |

## Getting Started

### Prerequisites

- Node.js and npm
- A Cloudflare account with Workers and D1 access

### Setup

```bash
npm install

# Create the D1 database (first time only)
npx wrangler d1 create seen
# Paste the database_id output into wrangler.toml

# Apply schema locally
npx wrangler d1 migrations apply seen --local

# Apply schema to production
npx wrangler d1 migrations apply seen

# (Optional) Seed local dev data
npx wrangler d1 execute seen --local --file=seed.sql

# Start dev server
npm run dev
```

### Syncing production data to local

```bash
npx wrangler d1 export seen --output=prod.sql
npx wrangler d1 execute seen --local --file=prod.sql
```

### Running tests

```bash
npm test
```

### Formatting & linting

```bash
npm run format        # format all files with Prettier
npm run format:check  # verify formatting (run in CI)
npm run lint          # ESLint
```

### Build

The frontend is bundled from `frontend/` to `public/script.js` by `build.js` (esbuild). The bundle is gitignored. `npm run dev` runs the bundler in watch mode alongside `wrangler dev`; `npm run deploy` builds before deploying.

```bash
npm run build    # one-shot production bundle
```

### Deploy

```bash
npm run deploy
```

## API

| Method   | Path                    | Description                       |
| -------- | ----------------------- | --------------------------------- |
| `GET`    | `/api/categories`       | List all categories               |
| `POST`   | `/api/categories`       | Create a category                 |
| `DELETE` | `/api/categories/:id`   | Delete a category (must be empty) |
| `GET`    | `/api/items?category=X` | List items for a category         |
| `POST`   | `/api/items`            | Create an item                    |
| `PUT`    | `/api/items/:id`        | Update an item                    |
| `DELETE` | `/api/items/:id`        | Delete an item                    |

## Database Schema

**`categories`** — user-defined tabs

| Column       | Type        | Notes                            |
| ------------ | ----------- | -------------------------------- |
| `id`         | TEXT PK     | UUID, client-generated           |
| `name`       | TEXT UNIQUE | URL-safe slug derived from label |
| `label`      | TEXT        | Display name                     |
| `sort_order` | INTEGER     | Tab order                        |

**`items`** — tracked entries

| Column        | Type    | Notes                                  |
| ------------- | ------- | -------------------------------------- |
| `id`          | TEXT PK | UUID, client-generated                 |
| `category`    | TEXT    | References a category `name`           |
| `description` | TEXT    | Required                               |
| `date`        | TEXT    | ISO date (`YYYY-MM-DD`)                |
| `notes`       | TEXT    | Optional; empty string treated as NULL |
| `created_at`  | TEXT    | ISO timestamp                          |
| `updated_at`  | TEXT    | ISO timestamp                          |

## Authentication

Sign-in is handled by Cloudflare Access at the edge. Configure a self-hosted application in the Cloudflare dashboard and point it at your Worker's domain.

The Worker verifies the signed token Access adds to each request, so the API refuses anyone who reaches it on a
hostname Access doesn't cover. It needs two secrets, and every API request fails until both are set:

```bash
npx wrangler secret put ACCESS_TEAM_DOMAIN   # https://<team>.cloudflareaccess.com
npx wrangler secret put ACCESS_AUD           # the application's AUD tag, under Additional settings
```

`wrangler dev` has no Access in front of it: set `DEV_USER_EMAIL` to any address in `.env` to use the API locally.

## Cost

Designed to run within Cloudflare's free tier for personal use:

- **Workers**: 100,000 requests/day
- **D1**: 5M reads/day, 100K writes/day, 5 GB storage
- **Access**: up to 50 users

## License

MIT
