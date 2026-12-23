## 2026-12-22T13:49:43Z · agent: freebuff · device: freebuff-cloud · item: add-deploy-and-prove-script-for-honeycomb-relay- · branch: main

- did: Add docs/DEPLOY.md with the one-line deploy-and-prove command and --dry-run mode, link it from docs/INDEX.md and relay-worker/README.md, and record the m287 proof in CHANGELOG.
- next: none
- docs: docs/DEPLOY.md, docs/INDEX.md, relay-worker/README.md, CHANGELOG.md
- verify: dry-run --dry-run exit 1 (404 x3); unset CLOUDFLARE_API_TOKEN exit 1; sh relay-worker/scripts/gate.sh exit 0, 19 checks incl lint; npm ci exit 0
- done: deploy-and-prove.sh added with env-only inputs, --dry-run and secret-safe output; dry-run against live reported HTTP 404 on all three checks and exited 1; missing CLOUDFLARE_API_TOKEN exited 1 with names-only message; gate exit 0
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
