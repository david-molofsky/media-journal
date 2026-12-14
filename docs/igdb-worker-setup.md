# IGDB proxy setup

Media Journal's Video Games title search uses IGDB through a Cloudflare Worker.
The Twitch client ID and client secret must remain Worker secrets; never add
them to Vite environment variables, the frontend, or this repository.

## 1. Create IGDB/Twitch credentials

1. Create or use a Twitch developer application at https://dev.twitch.tv/console/apps.
2. Copy its Client ID and generate a Client Secret.
3. Use the client-credentials OAuth flow. IGDB access is provided through
   Twitch authentication.

## 2. Deploy the Worker

1. In Cloudflare, create a Worker named `media-journal-igdb-proxy`.
2. Use `workers/igdb-proxy.js` as its entry-point code.
3. Add these encrypted secrets in Worker Settings > Variables and Secrets:
   - `IGDB_CLIENT_ID`
   - `IGDB_CLIENT_SECRET`
4. Deploy the Worker.
5. Confirm its URL is
   `https://media-journal-igdb-proxy.david-molofsky.workers.dev`, or update
   `WORKER_BASE` in `src/services/metadata/igdbService.ts` if Cloudflare
   assigns a different subdomain.

The Worker allows the production GitHub Pages origin and local Vite development
origin. If the app is later served from a custom domain, add that exact origin
to `ALLOWED_ORIGINS` before deploying.

## 3. Test

After deployment, test a search from the Media Journal Video Games entry form
(e.g. `zelda`). A successful response contains a `results` array and a
`hasMore` flag. Requests from unapproved browser origins should be rejected.
The Worker URL is not intended to be used as a public browser-facing API.

IGDB attribution is displayed in Media Journal's Video Games search field.
