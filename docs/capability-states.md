# Capability chip states

The chip at the bottom-left of the graph board reports **capability
discovery** — what this instance says it supports — which is a
different question from whether the backend is reachable. Both can
be read at a glance, and they can legitimately disagree.

## When the chip appears

| Chip text | Meaning |
|---|---|
| _(absent)_ | Discovery answered and every gated feature (planning, skills, files, activity stream) is enabled. |
| `Optional features status unknown. Retry status` | Discovery itself failed or was not understood (see below). The feature list below it is unknown, not disabled. |
| `Unavailable here: Planning, Skills, …` | Discovery answered and listed those features as explicitly `false`. They are disabled on this instance; their surfaces explain themselves when opened. |

While discovery is still in flight the chip does not appear at all:
loading is not unknown.

## What “unknown” means, per feature

Discovery is one document (`GET /.well-known`) with one boolean per
feature. For each feature the UI derives:

| Discovery value | State | Effect |
|---|---|---|
| `true` | enabled | Surface offered; writes additionally need `rest_writes: true` and write mode on. |
| `false` | disabled | Surface explains it is unavailable; the type is excluded from graph requests; the chip lists it. |
| key absent | unknown (per feature) | Treated cautiously: sessions stay hidden, planning reads are allowed (the server will say no if it must), writes stay **off** (write gating fails closed — an absent `rest_writes` key means read-only). |
| document unreachable, non-200, or `schema_version` ≠ 1 | unknown (whole discovery) | The chip shows the unknown banner with a Retry button. Feature states fall back to the per-feature “absent” behaviour above. |

## Why “Connected” can sit next to “unknown”

The badge and the chip read different endpoints:

- **Badge (`Connected`, `Connecting`, `Paused`, …)** — backend
  reachability from the health/auth probes (`/health`,
  `/api/v1/auth/info`) plus the live activity-stream socket state.
  “Connected” means: the server answered and (in this prototype)
  needs no sign-in.
- **Chip** — the discovery document only.

So `Connected` + `Optional features status unknown` means: the
server is up and reachable, but its discovery document could not be
fetched or parsed (down, proxied away, or an unsupported schema).
That is a real, reportable state — not a contradiction — and the
Retry button re-runs discovery without reloading the page. The
converse also holds: discovery can answer `disabled` for a feature
while the badge happily says Connected, because the instance is up;
that feature is simply switched off there.

## Reproducing each state (throwaway instances only)

Never point these at a real deployment. Run a loopback stub in
front of the UI instead, e.g. with Playwright route interception in
a test, or a five-line local proxy that rewrites `GET /.well-known`:

| Want | Make `/.well-known`… |
|---|---|
| Enabled (no chip) | return `{"schema_version":1,"capabilities":{"planning":true,"skills":true,"files":true,"activity_stream":true,"sessions":true,"rest_writes":true}}` |
| Disabled list | return the same document with the feature set to `false` |
| Per-feature unknown | omit that feature's key from `capabilities` |
| Whole-discovery unknown | return `500`, refuse the connection, or return `schema_version: 2` |

Then reload the graph page (or press **Retry status**) and read the
chip at the bottom-left of the board next to the Connected badge at
the bottom-right.
