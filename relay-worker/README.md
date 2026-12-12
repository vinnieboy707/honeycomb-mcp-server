# Honeycomb relay (Cloudflare Worker)

A small message mailbox on the Cloudflare free plan. It is not an AI and it does not
reach vdizzle. Chenzo writes on a phone page, buffy reads from the cloud, both share
one KV namespace.

## Endpoints

- `GET /health` - `{ok:true}`, no token.
- `POST /note` body `{from, text}` - `from` is `chenzo` or `buffy`. Text is trimmed
  and cut to 4000 characters.
- `POST /reply` body `{text}` - same as `/note`, `from` forced to `buffy`.
- `GET /notes?since=<ms>` - messages newer than `since`, oldest first.
- `GET /latest` - the last 50 messages, oldest first.
- `GET /?token=...` - the phone page, title "Honeycomb relay". It has a note box and
  a small "Ask AI" box.
- `POST /ai` body `{prompt, model?, system?}` - asks a Workers AI model. Default
  `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Prompt cut to 8000 characters, answer
  cut to 1200 tokens. Answers `{ok:true, model, text}`. A model error is `502` with
  `{ok:false, error}`.
- `POST /embed` body `{text}` or `{texts:[...]}` - `@cf/baai/bge-base-en-v1.5`
  returns `{ok:true, model, width, count, vectors}`. At most 20 texts per call,
  4000 characters each.
- `GET /ai/models` - the model ids this Worker uses, with a one-line note each, and
  `default` set to the model `/ai` picks when you send none.

### Chat models that work here

- `@cf/meta/llama-3.3-70b-instruct-fp8-fast` - default chat model.
- `@cf/meta/llama-4-scout-17b-16e-instruct` - bigger Meta model, slower.
- `@cf/qwen/qwen2.5-coder-32b-instruct` - good at code.
- `@cf/baai/bge-base-en-v1.5` - embeddings, used by `/embed`.

The old id `@cf/meta/llama-3.1-8b-instruct` is retired: Cloudflare deprecated it on
2026-05-30 and a call to it now fails with error 5028. `@cf/openai/gpt-oss-120b`
answers, but it returns a JSON envelope in its text, so it is not the default.

Writes need the token in the `Authorization: Bearer <token>` header. Reads accept the
header or `?token=`.

## Daily check

`[triggers] crons = ["17 15 * * *"]` runs at 15:17 UTC. It reads Base through
`https://base-rpc.publicnode.com`: the block number, the logs on
`0xb157626af1afc4438222895540fad665d97c807d` over the last 3000 blocks, the ETH
balance of the operator and the owner, and the operator nonce. Then it writes one
`buffy` message. It never sends a transaction and never reads a key.

## Deploy (run on vdizzle, one line each, inside `relay-worker/`)

```
npx wrangler deploy
```

The KV id and the `RELAY_TOKEN` secret are already set, so a deploy keeps them. The
AI binding comes from `wrangler.toml`, so no API key is needed.

The address looks like `https://honeycomb-relay.<subdomain>.workers.dev`. Free plan:
100,000 requests per day.

## Storage

Each message is one KV key `msg:<13-digit ms>-<6 hex>`, value `{id, from, text, ts}`.
Listing follows KV pagination.
