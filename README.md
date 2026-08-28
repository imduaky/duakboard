# Duakboard

React dashboard for Clash-compatible panel APIs, including sing-box deployments that expose the Clash API surface.

## Stack

- React
- Vite
- TypeScript
- pnpm
- Radix Dialog for accessible modal behavior

## What is here

- Multi-instance management from the sidebar picker
- Active instance switching
- Overview, connections, proxies, logs, and settings pages
- Responsive single-column page layout
- Business-style light UI with sharp edges

## Use the hosted dashboard

The production dashboard is available at [sdash.u1.pw](https://sdash.u1.pw). Open the instance picker, add the Clash-compatible or sing-box API endpoint, and then select that instance. The backend must allow requests from `https://sdash.u1.pw` (including WebSocket connections) when it is hosted on another origin. Keep API tokens private; they are stored in this browser's local storage for the configured instances.

## Offline bundle

Every version tag publishes a self-contained static archive. Download the latest [duakboard.zip](https://github.com/duakc/duakboard/releases/latest/download/duakboard.zip), extract it, and serve the extracted directory with any static web server, for example:

```bash
unzip duakboard.zip -d duakboard
cd duakboard
python3 -m http.server 8080
```

Then open `http://localhost:8080`. Serving the files over HTTP is recommended because browser security rules can block API and WebSocket requests from a `file://` page.

## API coverage

The client follows the API surface used by zashboard and keeps all requests scoped to the selected instance:

- Version, configs, config reload/update, Geo data, DNS queries, fake-IP and DNS cache flush
- Proxies, proxy selection/deletion, node/group/provider latency tests and provider updates
- Rules, rule providers, rule enable/disable actions, and reFind UUID rule actions are available through the API client for later UI use
- Connections, close-all, close-by-id, smart connection blocking, and raw Clash connection snapshots
- `traffic`, `memory`, `connections`, and `logs` WebSocket streams
- Core/UI maintenance, zashboard storage sync, smart group weights, and honk runtime stats

sing-box instances use the same client when their experimental Clash API is enabled. Endpoints that are specific to mihomo/zashboard extensions are exposed by the client but may correctly return an unsupported response from sing-box.

## Notes

- This project was started with heavy AI assistance and is expected to keep evolving that way.
- The current API layer follows the Clash-style panel contract used by zashboard as a reference.
- The build is self-contained: no CDN fonts, no remote UI assets, and hash routing for offline use.

## Development

```bash
pnpm install
pnpm dev
```

## Build

```bash
pnpm build
```

```bash
pnpm build:serverless
```

## Bundle

```bash
pnpm bundle
```

`pnpm build` emits a self-contained static app, and `pnpm bundle` packs it into a zip for offline use.

The generated `dist/` directory is serverless-ready as a static site.

## Cloudflare Workers deployment

The repository includes [`wrangler.toml`](wrangler.toml) for the custom domain `sdash.u1.pw`. It uses Workers Static Assets, disables both `workers.dev` and deployment preview URLs, and serves the SPA fallback from `dist/`.

The GitHub Actions workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs type checking and the production build for pull requests. A push to `main` deploys the static assets; a tag matching `v*` deploys the same build and publishes a GitHub Release containing `duakboard.zip`.

Before the first deployment, create a GitHub Environment named `production` and add these secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token allowed to deploy Workers and manage the configured custom domain.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns `sdash.u1.pw`.

Push a version tag to publish a release:

```bash
git tag v0.1.0
git push origin v0.1.0
```
