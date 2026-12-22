## 2026-12-22T13:49:42Z · agent: freebuff · device: freebuff-cloud · item: add-deploy-and-prove-script-for-honeycomb-relay- · branch: main

- did: Add relay-worker/scripts/deploy-and-prove.sh: deploy with pinned wrangler@4 then prove GET /errors live (401 no token, 401 wrong token, 200 right RELAY_TOKEN), read the three names from env only, refuse with exit 1 if any is missing, never print a secret; --dry-run skips the deploy. Add sh -n checks to gate.sh and CI.
- next: Add docs/DEPLOY.md with the one-line command, link it from docs/INDEX.md and README, record CHANGELOG, close the item and push.
- docs: relay-worker/scripts/deploy-and-prove.sh
- verify: dry-run against live Worker → 3 FAIL 404, exit 1; missing CLOUDFLARE_API_TOKEN → exit 1 names-only message; sh relay-worker/scripts/gate.sh → exit 0
- workspace: v? · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
