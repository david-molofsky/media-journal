/**
 * IGDB metadata lookup for Video Games.
 *
 * The Twitch client credentials are held by the Cloudflare Worker, never
 * in this public frontend. See docs/igdb-worker-setup.md.
 */
import type { SearchResult } from './openLibraryService';

const WORKER_BASE = 'https://media-journal-igdb-proxy.david-molofsky.workers.dev';
interface IgdbCompany {
  developer?: boolean;
  publisher?: boolean;
  company?: { name?: string };
}

interface IgdbGame {
  id: number;
  name: string;
  first_release_date?: number;
  cover?: { image_id?: string };
  platforms?: Array<{ name: string }>;
  genres?: Array<{ name: string }>;
  franchise?: { name: string };
  game_modes?: Array<{ name: string }>;
  involved_companies?: IgdbCompany[];
}

interface IgdbSearchResponse {
  results: IgdbGame[];
  hasMore: boolean;
}

function mapGame(game: IgdbGame): SearchResult {
  const fields: Record<string, string> = {
    igdbId: String(game.id),
  };

  const developers = new Set<string>();
  const publishers = new Set<string>();
  for (const involvement of game.involved_companies ?? []) {
    const name = involvement.company?.name;
    if (!name) continue;
    if (involvement.developer) developers.add(name);
    if (involvement.publisher) publishers.add(name);
  }

  if (developers.size) fields.developer = Array.from(developers).join(', ');
  if (publishers.size) fields.publisher = Array.from(publishers).join(', ');
  if (game.platforms?.length) {
    fields.platform = game.platforms.map((platform) => platform.name).join(', ');
  }
  if (game.franchise?.name) fields.series = game.franchise.name;
  if (game.game_modes?.length) {
    fields.gameMode = game.game_modes.map((mode) => mode.name).join(', ');
  }
  if (game.first_release_date) {
    const releaseDate = new Date(game.first_release_date * 1000);
    fields.releaseYear = String(releaseDate.getUTCFullYear());
    fields.releaseDate = releaseDate.toISOString().slice(0, 10);
  }
  if (game.cover?.image_id) {
    fields.coverImagePath = `https://images.igdb.com/igdb/image/upload/t_cover_big/${game.cover.image_id}.jpg`;
  }

  const year = game.first_release_date
    ? new Date(game.first_release_date * 1000).getUTCFullYear()
    : undefined;
  const platforms = game.platforms
    ?.map((platform) => platform.name)
    .slice(0, 3)
    .join(', ');
  const subtitle = [year, platforms].filter(Boolean).join(' · ');

  return {
    id: String(game.id),
    title: game.name,
    subtitle,
    fields,
    genres: game.genres?.map((genre) => genre.name).filter(Boolean),
  };
}

async function searchGamesPage(
  query: string,
  offset: number,
): Promise<{ results: SearchResult[]; hasMore: boolean }> {
  if (!query.trim()) return { results: [], hasMore: false };

  const params = new URLSearchParams({
    q: query.trim(),
    offset: String(offset),
  });
  const response = await fetch(`${WORKER_BASE}/search?${params.toString()}`);
  if (!response.ok) throw new Error(`IGDB proxy error ${response.status}`);

  const data = (await response.json()) as IgdbSearchResponse;
  return {
    results: (data.results ?? []).map(mapGame),
    hasMore: Boolean(data.hasMore),
  };
}

export async function searchGames(query: string): Promise<SearchResult[]> {
  const page = await searchGamesPage(query, 0);
  return page.results;
}

export { searchGamesPage };
