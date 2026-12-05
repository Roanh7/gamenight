import Link from "next/link";
import type { Game, Match, MatchResult, Profile } from "@/lib/types";
import { formatScore } from "@/lib/format";
import { Avatar } from "./Avatar";
import { GameIcon } from "./GameIcon";
import { RankBadge } from "./ui";
import { UnderdogBreakdown } from "./Underdog";

export function MatchResults({
  match,
  game,
  results,
  profiles,
  href,
  live,
  liveTeams,
  teams,
  collapsible = false,
}: {
  /** Afgeronde potjes als één regel met de winnaar; tik om de hele uitslag te zien */
  collapsible?: boolean;
  match: Match;
  game?: Game;
  results: MatchResult[];
  profiles: Map<string, Profile>;
  href?: string;
  live?: { user_id: string; total: number; rounds: number }[];
  teams?: Map<string, string | null>;
  liveTeams?: { team: string; total: number; members: string[] }[];
}) {
  const gameType = game?.game_type ?? (game?.is_team ? "roles" : "solo");
  const isTeamGame = gameType === "roles";
  // Spelleider (plek 0) onderaan
  const rankOf = (p: number) => (p === 0 ? Number.MAX_SAFE_INTEGER : p);
  const sorted = [...results].sort((a, b) => rankOf(a.placement) - rankOf(b.placement));
  const underdogRows = sorted
    .filter((r) => (r.underdog_bonus ?? 0) > 0)
    .map((r) => ({
      name: profiles.get(r.user_id)?.username ?? "Speler",
      base: r.league_points - (r.underdog_bonus ?? 0),
      bonus: r.underdog_bonus ?? 0,
    }));
  const header = (
    <div className="flex items-center gap-3 border-b-2 border-line bg-cream px-3 py-2.5">
      {game && <GameIcon icon={game.icon} color={game.color} size="sm" />}
      <p className="min-w-0 flex-1 truncate font-black">{game?.name ?? "Game"}</p>
      {match.status === "live" ? (
        <span className="chip bg-red text-white">
          <span className="blink">●</span> LIVE
        </span>
      ) : match.is_draw ? (
        <span className="chip bg-soft">🤝 Gelijkspel</span>
      ) : match.winning_team ? (
        <span className="chip bg-yellow">🏆 {match.winning_team}</span>
      ) : match.winner_id ? (
        <span className="chip bg-yellow">🏆 Winnaar</span>
      ) : (
        <span className="chip bg-yellow">🏆 Teamwinst</span>
      )}
    </div>
  );
  if (collapsible && match.status === "finished") {
    const winners = sorted.filter((r) => r.is_winner);
    const one = winners.length === 1 ? profiles.get(winners[0].user_id) : undefined;
    return (
      <details className="card match-fold overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5">
          {game && <GameIcon icon={game.icon} color={game.color} size="sm" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-black">{game?.name ?? "Game"}</span>
            <span className="block truncate text-xs font-bold text-muted">
              {match.is_draw ? "🤝 Gelijkspel" : match.winning_team ? `🏆 ${match.winning_team} wint` : one ? `🏆 ${one.username} wint` : "🏆 Afgerond"} · {sorted.length}{" "}
              spelers
            </span>
          </span>
          {one && !match.winning_team && (
            <Avatar name={one.username} color={one.avatar_color} url={one.avatar_url} emoji={one.avatar_emoji} pixel={one.avatar_pixel} frame={one.avatar_frame} size="xs" crown />
          )}
          {match.winning_team && (
            <span className="flex shrink-0 -space-x-1.5">
              {winners.slice(0, 4).map((w) => {
                const p = profiles.get(w.user_id);
                return p ? <Avatar key={w.user_id} name={p.username} color={p.avatar_color} url={p.avatar_url} emoji={p.avatar_emoji} pixel={p.avatar_pixel} frame={p.avatar_frame} size="xs" /> : null;
              })}
            </span>
          )}
          <span className="fold-chevron" aria-hidden>
            ▾
          </span>
        </summary>
        <div className="border-t-2 border-line">
          <ol className="divide-y-2 divide-soft">
            {sorted.map((r) => {
              const p = profiles.get(r.user_id);
              return (
                <li key={r.user_id} className={`flex items-center gap-3 px-3 py-2 ${r.is_winner ? "bg-yellow-soft" : ""}`}>
                  <RankBadge rank={r.placement} />
                  <Avatar name={p?.username ?? "?"} color={p?.avatar_color} url={p?.avatar_url} emoji={p?.avatar_emoji} pixel={p?.avatar_pixel} frame={p?.avatar_frame} size="xs" crown={r.is_winner} />
                  <span className="min-w-0 flex-1 truncate font-bold">{p?.username ?? "Speler"}</span>
                  {r.placement === 0 ? (
                    <span className="chip bg-purple-soft">Spelleider</span>
                  ) : (
                    gameType !== "solo" && teams?.get(r.user_id) && <span className={`chip ${r.is_winner ? "bg-yellow" : "bg-soft"}`}>{teams.get(r.user_id)}</span>
                  )}
                  {!isTeamGame && r.placement !== 0 && <span className="text-sm font-black">{formatScore(r.total)}</span>}
                  <span className="min-w-12 shrink-0 whitespace-nowrap text-right text-xs font-black text-green">+{r.league_points} pt</span>
                </li>
              );
            })}
          </ol>
          <UnderdogBreakdown rows={underdogRows} />
          {href && (
            <Link href={href} className="block border-t-2 border-line px-3 py-2 text-center text-xs font-black text-muted hover:underline">
              ✏️ Uitslag bekijken of aanpassen
            </Link>
          )}
        </div>
      </details>
    );
  }

  return (
    <div className="card overflow-hidden">
      {href ? <Link href={href}>{header}</Link> : header}
      {match.status === "finished" ? (
        <>
        <ol className="divide-y-2 divide-soft">
          {sorted.map((r) => {
            const p = profiles.get(r.user_id);
            return (
              <li key={r.user_id} className={`flex items-center gap-3 px-3 py-2 ${r.is_winner ? "bg-yellow-soft" : ""}`}>
                <RankBadge rank={r.placement} />
                <Avatar name={p?.username ?? "?"} color={p?.avatar_color} url={p?.avatar_url} emoji={p?.avatar_emoji} pixel={p?.avatar_pixel} frame={p?.avatar_frame} size="xs" crown={r.is_winner} />
                <span className="min-w-0 flex-1 truncate font-bold">{p?.username ?? "Speler"}</span>
                {r.placement === 0 ? (
                  <span className="chip bg-purple-soft">Spelleider</span>
                ) : (
                  gameType !== "solo" &&
                  teams?.get(r.user_id) && <span className={`chip ${r.is_winner ? "bg-yellow" : "bg-soft"}`}>{teams.get(r.user_id)}</span>
                )}
                {!isTeamGame && r.placement !== 0 && <span className="text-sm font-black">{formatScore(r.total)}</span>}
                <span className="min-w-12 shrink-0 whitespace-nowrap text-right text-xs font-black text-green">
                  +{r.league_points} pt
                  {(r.underdog_bonus ?? 0) > 0 && (
                    <span className="block text-[10px] text-muted" title="Underdog Bonus">
                      incl. 🐺+{r.underdog_bonus}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <UnderdogBreakdown rows={underdogRows} />
        </>
      ) : gameType === "teams" ? (
        liveTeams && liveTeams.length > 0 ? (
          <LiveTeams teams={liveTeams} profiles={profiles} lowestWins={game?.scoring_mode === "lowest_wins"} />
        ) : (
          <p className="px-3 py-3 text-sm font-bold text-muted">De host verdeelt de teams…</p>
        )
      ) : isTeamGame ? (
        <p className="px-3 py-3 text-sm font-bold text-muted">🤫 Rollen zijn geheim. De uitslag volgt na afloop.</p>
      ) : live && live.length > 0 ? (
        <LiveStanding
          live={live}
          profiles={profiles}
          lowestWins={game?.scoring_mode === "lowest_wins"}
          isTeam={game?.is_team ?? false}
        />
      ) : (
        <p className="px-3 py-3 text-sm font-bold text-muted">De host houdt de score bij…</p>
      )}
    </div>
  );
}

function LiveStanding({
  live,
  profiles,
  lowestWins,
  isTeam,
}: {
  live: { user_id: string; total: number; rounds: number }[];
  profiles: Map<string, Profile>;
  lowestWins: boolean;
  isTeam: boolean;
}) {
  const better = (a: number, b: number) => (lowestWins ? a < b : a > b);
  const sorted = [...live].sort((a, b) => (lowestWins ? a.total - b.total : b.total - a.total));
  const place = (t: number) => 1 + live.filter((x) => better(x.total, t)).length;
  const anyScore = live.some((l) => l.total !== 0);
  const leaders = live.filter((l) => place(l.total) === 1);
  const rounds = Math.max(0, ...live.map((l) => l.rounds));
  return (
    <div>
      <ol className="divide-y-2 divide-soft">
        {sorted.map((l) => {
          const p = profiles.get(l.user_id);
          const crown =
            anyScore &&
            leaders.some((x) => x.user_id === l.user_id) &&
            (leaders.length === 1 || (isTeam && leaders.length < live.length));
          return (
            <li key={l.user_id} className={`flex items-center gap-3 px-3 py-2 ${crown ? "bg-yellow-soft" : ""}`}>
              <span className="pixel w-5 text-[10px] text-muted">{anyScore ? place(l.total) : "–"}</span>
              <Avatar name={p?.username ?? "?"} color={p?.avatar_color} url={p?.avatar_url} emoji={p?.avatar_emoji} pixel={p?.avatar_pixel} frame={p?.avatar_frame} size="xs" crown={crown} />
              <span className="min-w-0 flex-1 truncate font-bold">{p?.username ?? "Speler"}</span>
              <span className="pixel text-xs">{formatScore(l.total)}</span>
            </li>
          );
        })}
      </ol>
      <p className="border-t-2 border-soft px-3 py-1.5 text-[11px] font-bold text-muted">
        {rounds > 0 ? `Na ronde ${rounds}` : "Nog geen punten"} · ververst automatisch
      </p>
    </div>
  );
}

function LiveTeams({
  teams,
  profiles,
  lowestWins,
}: {
  teams: { team: string; total: number; members: string[] }[];
  profiles: Map<string, Profile>;
  lowestWins: boolean;
}) {
  const better = (a: number, b: number) => (lowestWins ? a < b : a > b);
  const place = (t: number) => 1 + teams.filter((x) => better(x.total, t)).length;
  const anyScore = teams.some((t) => t.total !== 0);
  const leaders = teams.filter((t) => place(t.total) === 1);
  const sorted = [...teams].sort((a, b) => place(a.total) - place(b.total));
  return (
    <div>
      <ol className="divide-y-2 divide-soft">
        {sorted.map((t) => {
          const crown = anyScore && leaders.length === 1 && leaders[0].team === t.team;
          return (
            <li key={t.team} className={`flex items-center gap-3 px-3 py-2 ${crown ? "bg-yellow-soft" : ""}`}>
              <span className="pixel w-5 text-[10px] text-muted">{anyScore ? place(t.total) : "–"}</span>
              <span className="chip bg-paper">
                {crown ? "👑 " : ""}
                {t.team}
              </span>
              <span className="flex min-w-0 flex-1 -space-x-1.5">
                {t.members.map((m) => {
                  const p = profiles.get(m);
                  return p ? <Avatar key={m} name={p.username} color={p.avatar_color} url={p.avatar_url} emoji={p.avatar_emoji} pixel={p.avatar_pixel} frame={p.avatar_frame} size="xs" /> : null;
                })}
              </span>
              <span className="pixel text-xs">{formatScore(t.total)}</span>
            </li>
          );
        })}
      </ol>
      <p className="border-t-2 border-soft px-3 py-1.5 text-[11px] font-bold text-muted">Ververst automatisch</p>
    </div>
  );
}
