import { createClient } from "@supabase/supabase-js";
import { normalizeStyle, renderPixel, GRID } from "@/lib/pixelAvatar";
import { currentSeason, daysLeftInSeason, filterSeason, standings, type ResultRow } from "@/lib/stats";
import { computeXp, presentAttendance } from "@/lib/xp";

/**
 * 📱 Speler-kaart voor de iPhone-widget: /api/widget/speler?naam=Roan
 * Geeft alleen wat ook op de kaart in de app staat: bijnaam, pixel-avatar, level/XP,
 * plek en punten dit seizoen en de laatste zege. Geen adressen of andere privégegevens.
 */
type Raw = {
  results: ResultRow[];
  nights: { id: string; host_id: string; starts_at: string }[];
  marks: { night_id: string; user_id: string; present: boolean }[];
  profiles: { id: string; username: string; avatar_pixel: unknown; avatar_color: string | null }[];
  games: { id: string; name: string }[];
};

/** De pixel-avatar als 24x24 kleurenraster (rij voor rij), zodat de widget hem kan tekenen. */
function avatarGrid(raw: unknown): string[] | null {
  const style = normalizeStyle(raw);
  if (!style) return null;
  const { bg, paths } = renderPixel(style);
  const grid: string[] = Array(GRID * GRID).fill(bg);
  for (const { c, d } of paths) {
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
      for (let i = 0; i < w; i++) grid[y * GRID + x + i] = c;
    }
  }
  return grid;
}

export async function GET(request: Request) {
  const naam = (new URL(request.url).searchParams.get("naam") ?? "").trim().toLowerCase();
  const secret = process.env.PUSH_SECRET;
  if (!naam || !secret) return Response.json({ error: "Geen speler" }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("widget_data", { p_secret: secret });
  if (error || !data) return Response.json({ error: "Niet beschikbaar" }, { status: 502 });
  const raw = data as Raw;

  const me = raw.profiles.find((p) => p.username.toLowerCase() === naam);
  if (!me) return Response.json({ error: "Speler niet gevonden" }, { status: 404 });

  const results = raw.results.map((r) => ({ ...r, total: Number(r.total), league_points: Number(r.league_points) }));
  const attendance = presentAttendance(
    raw.nights,
    results.map((r) => ({ night_id: r.night_id, user_id: r.user_id })),
    raw.marks,
  );
  const xp = computeXp(results, attendance)(me.id);

  const season = currentSeason();
  const table = standings(filterSeason(results, season));
  const mine = table.find((s) => s.user_id === me.id);

  const gameName = new Map(raw.games.map((g) => [g.id, g.name]));
  const myResults = results.filter((r) => r.user_id === me.id && r.placement !== 0);
  const lastWin = myResults.filter((r) => r.is_winner).sort((a, b) => b.finished_at.localeCompare(a.finished_at))[0];
  const nightsHere = attendance.filter((a) => a.user_id === me.id).length;

  return Response.json(
    {
      name: me.username,
      color: me.avatar_color,
      avatar: avatarGrid(me.avatar_pixel),
      level: xp.level,
      title: xp.title,
      xp: xp.xp,
      into: xp.into,
      span: xp.span,
      toNext: xp.toNext,
      season,
      daysLeft: daysLeftInSeason(season),
      rank: mine?.rank ?? null,
      players: table.length,
      points: mine?.points ?? 0,
      wins: mine?.wins ?? 0,
      played: mine?.played ?? 0,
      allWins: myResults.filter((r) => r.is_winner).length,
      allPlayed: myResults.length,
      nights: nightsHere,
      lastWin: lastWin ? { game: gameName.get(lastWin.game_id) ?? "Game", at: lastWin.finished_at } : null,
      url: `https://gamenight-theta.vercel.app/spelers/${encodeURIComponent(me.username)}`,
    },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
}
