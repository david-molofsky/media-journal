/**
 * Cloudflare Worker: Media Journal -> IGDB proxy.
 *
 * Required Worker secrets:
 *   IGDB_CLIENT_ID
 *   IGDB_CLIENT_SECRET
 *
 * Deploy this file as the Worker entry point. Never put Twitch credentials
 * in the Media Journal frontend or in GitHub.
 */
const ALLOWED_ORIGINS = new Set([
  'https://david-molofsky.github.io',
  'http://localhost:5173',
]);

const IGDB_URL = 'https://api.igdb.com/v4/games';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const PAGE_SIZE = 15;

let cachedToken = null;
let tokenExpiresAt = 0;

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}

async function getAccessToken(env) {
  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;

  const body = new URLSearchParams({
    client_id: env.IGDB_CLIENT_ID,
    client_secret: env.IGDB_CLIENT_SECRET,
    grant_type: 'client_credentials',
  });

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) throw new Error('Twitch authentication failed');

  const data = await response.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return cachedToken;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';

    if (!ALLOWED_ORIGINS.has(origin)) {
      return new Response('Origin not allowed', { status: 403 });
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'GET' || url.pathname !== '/search') {
      return json({ error: 'Not found' }, 404, origin);
    }

    const query = (url.searchParams.get('q') || '').trim();
    const offset = Number.parseInt(url.searchParams.get('offset') || '0', 10);
    if (query.length < 2 || query.length > 100) {
      return json(
        { error: 'Search query must be between 2 and 100 characters.' },
        400,
        origin,
      );
    }
    if (!Number.isInteger(offset) || offset < 0 || offset > 500) {
      return json({ error: 'Invalid search offset.' }, 400, origin);
    }
    if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) {
      return json({ error: 'IGDB proxy is not configured.' }, 503, origin);
    }

    try {
      const token = await getAccessToken(env);
      const safeQuery = query.replace(/[\\"]/g, '\\$&');
      const body = [
        `search "${safeQuery}";`,
        'fields id,name,first_release_date,cover.image_id,platforms.name,genres.name,franchise.name,game_modes.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name;',
        'where version_parent = null;',
        `limit ${PAGE_SIZE};`,
        `offset ${offset};`,
      ].join(' ');

      const response = await fetch(IGDB_URL, {
        method: 'POST',
        headers: {
          'Client-ID': env.IGDB_CLIENT_ID,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'text/plain',
          Accept: 'application/json',
        },
        body,
      });
      if (!response.ok) {
        return json({ error: 'IGDB search failed.' }, 502, origin);
      }

      const results = await response.json();
      return json({ results, hasMore: results.length === PAGE_SIZE }, 200, origin);
    } catch {
      return json({ error: 'Unable to reach IGDB right now.' }, 502, origin);
    }
  },
};
