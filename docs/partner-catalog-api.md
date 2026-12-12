# PlayThox Partner Catalog API v1

The Partner Catalog API lets approved PlayThox developers show the public game catalog on their own websites and services. It is read-only: it does not expose game source files, private builds, player identities, saves, credentials, or developer contact details.

## Endpoint

```text
GET https://gamez-psi.vercel.app/api/v1/games
```

The response includes metadata for games that are published, covered by a signed publishing agreement, and not archived. Every record has a `playUrl` that opens the game on PlayThox. Catalog data may be cached for up to five minutes.

## Credentials

Create integrations in the approved developer workspace at [`/developers/integrations`](https://gamez-psi.vercel.app/developers/integrations). Each integration has up to 10 exact website origins, a publishable key, and a server-only secret. Leave the origin list empty for a backend-only integration; its publishable key will remain unusable until an origin is added. Full key values are shown once, at creation or rotation; PlayThox stores only SHA-256 hashes.

Send a key using the `Authorization` header. Do not put keys in a URL or query string.

### Browser website

Use the publishable key in browser code only on an origin registered for that integration:

```js
const response = await fetch("https://gamez-psi.vercel.app/api/v1/games", {
  headers: { Authorization: "Bearer ptx_pub_YOUR_PUBLISHABLE_KEY" },
});
const { data, meta } = await response.json();
```

The browser key is visible to site visitors by design. It identifies the integration; it is not a secret and grants access only to this public catalog. Origins must be exact HTTPS origins with no path or wildcard. `http://localhost` is accepted for local development. An unregistered browser origin is denied, but non-browser clients can spoof an `Origin` header; this check is not strong client identity and must not guard private data.

### Partner backend

Keep the server-only secret in the partner's backend environment, never in browser JavaScript, a mobile app, or a public repository:

```bash
curl "https://gamez-psi.vercel.app/api/v1/games" \
  -H "Authorization: Bearer ptx_sec_YOUR_SERVER_SECRET"
```

Server-secret requests must not include an `Origin` header. A mobile client should call its own backend, which then uses the server secret.

## Response

```json
{
  "data": [
    {
      "slug": "example-game",
      "title": "Example Game",
      "genre": "Puzzle",
      "description": "A short public description.",
      "longDescription": "A longer public description.",
      "coverUrl": "https://gamez-psi.vercel.app/games/example-cover.webp",
      "accent": "#8fb887",
      "badge": "PARTNER GAME",
      "playTime": "Quick play",
      "controls": "Use the controls shown in the game.",
      "difficulty": "Varies by game",
      "emoji": "🎮",
      "playUrl": "https://gamez-psi.vercel.app/games/example-game"
    }
  ],
  "meta": { "apiVersion": "1", "count": 1, "generatedAt": "2026-12-09T00:00:00.000Z" }
}
```

The response also carries rate-limit headers. The current limit is 120 requests per minute per integration; excess requests receive `429` and `Retry-After`.

## Key and access management

- Only email-confirmed, admin-approved developer accounts can register integrations.
- Each developer can create up to 10 active integrations and register up to 10 origins per integration.
- Rotating a key immediately invalidates the previous key of that type. Revoke an individual key or the whole integration at any time.
- If the developer account is no longer approved, its integrations are denied.
- The API does not authorize access to private games or player data. It does not currently report earnings or pay revenue share; those are a separate future program requiring provider and written-term approval.
