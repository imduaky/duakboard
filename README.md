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

The production dashboard is available at [sdash.u1.pw](https://sdash.u1.pw). Open the instance picker, add an endpoint, and choose either `Clash API` or `sing-box API`. Clash API instances are classified from `/version`: a version containing `sing-box` uses the sing-box compatibility capabilities; all other versions use the Mihomo (standard Clash API) capabilities. The backend must allow requests from `https://sdash.u1.pw` (including WebSocket connections) when it is hosted on another origin. Keep API tokens private; they are stored in this browser's local storage for the configured instances.

## Offline bundle

Every version tag publishes a self-contained static archive. Download the latest [duakboard.zip](https://github.com/duakc/duakboard/releases/latest/download/duakboard.zip), extract it, and serve the extracted directory with any static web server, for example:

```bash
unzip duakboard.zip -d duakboard
cd duakboard
python3 -m http.server 8080
```

Then open `http://localhost:8080`. Serving the files over HTTP is recommended because browser security rules can block API and WebSocket requests from a `file://` page.

## Deploy

For a personal hosted copy, deploy the static app directly from GitHub:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/duakc/duakboard)

## API coverage

The client follows the API surface used by zashboard and keeps all requests scoped to the selected instance. The Settings page derives its visible capability list from the configured backend, API surface, and the version returned by `/version`; unsupported or too-old capabilities are omitted from the UI.

- Version, configs, config reload/update, Geo data, DNS queries, fake-IP and DNS cache flush
- Proxies, proxy selection/deletion, node/group/provider latency tests and provider updates
- Rules, rule providers, rule enable/disable actions, and reFind UUID rule actions are available from Settings when the selected backend exposes them
- Connections, close-all, close-by-id, smart connection blocking, and raw Clash connection snapshots
- `traffic`, `memory`, `connections`, and `logs` WebSocket streams
- Core/UI maintenance, zashboard storage sync, and optional smart/honk extension helpers
- Native sing-box service status, network quality, STUN, Tailscale, Taildrop, USB/IP, VPN auth, notifications, and duplex stream operations

The Clash REST actions that have a user-facing operation are grouped in Settings and Proxies: common runtime config patches, config file apply/reload, DNS query, cache flushing, rule switches, rule-provider refresh, Geo/core/UI maintenance, storage sync, provider health checks, fixed proxy removal, connection closing, and proxy selection/testing.

Version gates currently recorded from the checked-in source history are:

- Mihomo baseline REST APIs: `0.1.0`; group URL tests: `1.11.2`; DNS query: `1.14.2`; restart/upgrade: `1.14.3`; memory stream: `1.14.4`; rule disabling: `1.19.19`; keyed storage: `1.19.24`.
- sing-box Clash API baseline: `1.0.0`; single-proxy URL tests are in that baseline, while the `/group` and `/memory` Meta additions are gated at `1.3.0` and DNS query at `1.2.0`.
- Native sing-box gRPC API: `1.14.0`, including native mode, groups, connections, network quality, STUN, and Tailscale service methods.

The native sing-box API is a separate gRPC/gRPC-Web surface. Native instances are routed through the gRPC-Web client and provide version, mode, groups, proxy selection/testing, runtime status, connections, close actions, logs, network quality, STUN, Tailscale, Taildrop, USB/IP status, VPN authentication forms, notifications, and duplex stream transports for Tailscale SSH, Taildrop sending, and USB device forwarding. Tailscale is listed only for this native sing-box surface. sing-box's Clash API source registers `/script` and `/profile/tracing`, but the checked-in handlers are not implemented, so they are intentionally absent from the capability list.

The sing-box Clash API was first committed before the `v1.0` tag (2022-07-19), and the `v1.0` release contains the basic surface. Therefore `since: 1.0.0` means the earliest stable release line used for version gating; it does not claim that every endpoint was first written in that exact version. Each later endpoint has its own gate. The current `foreign/mihomo` checkout is the correct MetaCubeX Mihomo `Meta` branch and is used directly for the audit.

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
