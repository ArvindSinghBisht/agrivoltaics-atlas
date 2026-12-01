# WP1 field-atlas layout

Current interface: a location sheet beside an interactive national map, organised around practical questions. See docs/FIELD_ATLAS_LAYOUT.md. This replaces the earlier premium/guided visual editions while retaining the data and API workflow.

# Premium map workspace

See docs/PREMIUM_UI.md for the new visual edition and the longitude-wrapping fix. Run instructions and the PostgreSQL-backed source-data workflow below remain applicable.

# Guided WP1 interface update

This edition adds location-first navigation, five main tasks, on-demand filters, a persistent map, a layout illustration, and expandable learning questions. See docs/GUIDED_UI_UPDATE.md. All seven uploaded datasets and their PostgreSQL-backed APIs are retained.

# IAA WP1 full-stack application — 0.5

WP1 now renders database-backed source records through Next.js APIs. The browser contains no embedded project, facility, livestock or production datasets. The supplied CSV files are private server-side import inputs; HTTP reads use PostgreSQL, not CSV fallbacks.

```powershell
npm ci
npm run setup
npm run dev
```

Use your working `.env` database settings. Setup applies internal application updates, initializes administrator sign-in, and imports all seven supplied CSVs automatically. No manual SQL execution is required.

Open **http://localhost:3000/portal/index.html** (or the site root) for WP1. Public browsing requires no login. Administration is at **http://localhost:3000/backend/**. The portal uses Motion tap feedback and Anime.js for list, dialog, and state-switch motion.

The national map follows [Tighten’s large-dataset map practices](https://tighten.com/insights/improving-google-maps-performance-on-large-datasets/) adapted to Leaflet: raster PNG pins, Supercluster clustering with a capped max zoom, and viewport-only marker drawing so pans stay responsive on thousands of records.

See [START_HERE.md](START_HERE.md) for Windows setup, [docs/WP1_FULLSTACK.md](docs/WP1_FULLSTACK.md) for data flow and endpoints, and [docs/DEPLOYMENT_WP1.md](docs/DEPLOYMENT_WP1.md) for Render/Vercel deployment.

## Cursor MCP: CodeRabbit + Mobbin

This repo includes `.cursor/mcp.json` for:

| Server | URL | Use |
| --- | --- | --- |
| `coderabbit` | `https://mcp.coderabbit.ai/` | Pull-request reviews, review status, CodeRabbit tasks |
| `coderabbit-docs` | `https://docs.coderabbit.ai/mcp` | CodeRabbit docs search |
| `mobbin` | `https://api.mobbin.com/mcp` | Real-world UI screen references |

In Cursor: open **Customize → MCP**, enable the servers, then **Authenticate** each one in the browser. Mobbin requires a Pro/Team/Enterprise plan. For CodeRabbit PR tools, connect a GitHub Cloud organization and approve the review scopes on the consent screen.

## Source collections

| Collection | Source rows |
| --- | ---: |
| Agrivoltaic sites | 39 |
| Cold-chain projects | 394 |
| Food-grain production | 495 |
| FPO hubs | 903 |
| Egg production | 5,099 |
| Irrigation typology (source label; fields describe road lengths) | 37 |
| Mandis | 85 |
| **Total** | **7,052** |

Counts in the dashboard are calculated by the backend; this table documents the uploaded release. All original nonempty records and source columns are retained. Coordinates, historical geography names, units and quality notes remain visible. Missing coordinates are not geocoded or fabricated. No feeder/substation/weather/policy sources were supplied.

## Data changes

Update a CSV in `data/wp1-source/`, preserving its header, then run `npm run data:import` using the migration-owner connection. Imports are atomic, checksum-aware and repeatable; unchanged files are skipped. Refresh the dashboard to see new database values. The canonical project-review APIs and uploaded source-record APIs are separate: creating a project draft in the older administration console does not automatically add it to this uploaded source release.

## Verification

`npm run verify` runs TypeScript, SQL-backed automated tests, production build, HTTP smoke checks and frontend DOM integration against a disposable PostgreSQL/PostGIS database. Native browser checks are also provided as `npm run test:browser` and require Chrome/Chromium (`CHROMIUM_PATH` on your machine). See VERIFICATION.json for checks actually executed here.

Existing authentication, administration, planning and monitoring API modules remain in the source for compatibility. This release's public frontend is WP1. Your live Neon instance was not changed during package preparation.
