# Honeycomb relay (Cloudflare Worker)

A small message mailbox on the Cloudflare free plan. It is not an AI and it does not reach vdizzle. Chenzo writes on a phone page, buffy reads from the cloud, both share one KV namespace.

## Endpoints

- `GET /health` - `{ok:true}`, no token.
- `POST /note` body `{from, text}` - `from` is `chenzo` or `buffy`. Text is trimmed and cut to 4000 characters.
- `POST /reply` body `{text}` - same as `/note`, `from` forced to `buffy`.
- `GET /notes?since=<ms>` - messages newer than `since`, oldest first.
- `GET /latest` - the last 50 messages, oldest first.
- `GET /?token=...` - the phone page, title "Honeycomb relay".

Writes need the token in the `Authorization: Bearer <token>` header. Reads accept the header or `?token=`.

## Deploy (run on vdizzle, one line each, inside `relay-worker/`)

```
npx wrangler kv namespace create RELAY
```

Paste the printed id into `wrangler.toml`, then:

```
npx wrangler login
```

```
npx wrangler secret put RELAY_TOKEN
```

```
npx wrangler deploy
```

The address looks like `https://honeycomb-relay.<subdomain>.workers.dev`. Free plan: 100,000 requests per day, KV 1 GB.

## Storage

Each message is one KV key `msg:<13-digit ms>-<6 hex>`, value `{id, from, text, ts}`. Listing follows KV pagination.
