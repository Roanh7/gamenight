import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Check, Clock, Gamepad2, Hourglass, MapPin, Plus, Shield } from "lucide-react";
import { createClient, getMe } from "@/lib/supabase/server";
import { getGames, getNight, getProfiles, tallyVotes } from "@/lib/data";
import { formatDateLong, formatTime } from "@/lib/format";
import { computeRecap } from "@/lib/recap";
import { castVote, declineNight, joinNight, leaveNight, pickDate, takeOverHost, toggleDateVote } from "../actions";
import { Avatar } from "@/components/Avatar";
import { GameIcon } from "@/components/GameIcon";
import { MatchResults } from "@/components/MatchResults";
import { SubmitButton } from "@/components/SubmitButton";
import { Flash } from "@/components/Flash";
import { NightActions } from "@/components/NightActions";
import { LiveRefresh } from "@/components/LiveRefresh";
import { NightRecap } from "@/components/NightRecap";
import { Celebrate } from "@/components/Celebrate";
import { EmptyState, PageHeader, SectionTitle, StatusChip } from "@/components/ui";
import { SmashCupNight } from "@/components/SmashCupNight";
import { SmashCupChip } from "@/components/SmashCup";
import { cupStats, isSmashGame, todayNl } from "@/lib/smashCup";
import { getSmashCups } from "@/lib/smashCupData";
import { nowMs } from "@/lib/format";

export const metadata: Metadata = { title: "Gamenight" };

export default async function NightPage(props: PageProps<"/agenda/[id]">) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const me = await getMe();
  const supabase = await createClient();
  const [data, profiles, games, cupRows] = await Promise.all([
    getNight(supabase, id),
    getProfiles(supabase),
    getGames(supabase),
    getSmashCups(supabase),
  ]);
  if (!data || !me) notFound();
  const { night, participants, votes, matches, results, live, liveTeams, teams, dateOptions, declined } = data;
  const iDeclined = !!me && declined.includes(me.user.id);
  const recap = night.status === "finished" ? computeRecap(matches, results) : null;
  const isPoll = night.date_poll && night.status === "planned";
  const isPlanner = isPollPlanner(night, me.user.id);
  const bestDate = Math.max(0, ...dateOptions.map((o) => o.voters.length));
  const hasLive = matches.some((m) => m.status === "live");
  const finished = night.status === "finished";

  const host = profiles.byId.get(night.host_id);
  const cohost = night.cohost_id ? profiles.byId.get(night.cohost_id) : undefined;
  const isHost = night.host_id === me.user.id || night.cohost_id === me.user.id;
  const mine = participants.find((p) => p.user_id === me.user.id);
  const myVotes = new Set(votes.filter((v) => v.user_id === me.user.id).map((v) => v.game_id));
  const tally = tallyVotes(votes);
  const isFixed = night.vote_mode === "fixed";
  const canVote = night.status === "planned" && !isFixed;
  const playedIds = new Set(matches.filter((m) => m.status === "finished").map((m) => m.game_id));
  const liveIds = new Set(matches.filter((m) => m.status === "live").map((m) => m.game_id));
  const program = (night.game_ids ?? []).map((g) => games.byId.get(g)).filter(Boolean) as typeof games.list;
  const canJoin = night.status === "planned" || night.status === "live";
  const confirmed = participants.filter((p) => p.status === "confirmed");
  const pending = participants.filter((p) => p.status === "pending");

  const extraIds = new Set(night.game_ids ?? []);
  const sortedGames = [...games.list].sort(
    (a, b) =>
      (tally.counts.get(b.id) ?? 0) - (tally.counts.get(a.id) ?? 0) ||
      Number(extraIds.has(b.id)) - Number(extraIds.has(a.id)) ||
      a.name.localeCompare(b.name),
  );
  // Vaste selectie: wat nu live is eerst, dan wat nog moet, dan wat al gespeeld is
  const rank = (g: string) => (liveIds.has(g) ? 0 : playedIds.has(g) ? 2 : 1);
  const programSorted = [...program].sort((a, b) => rank(a.id) - rank(b.id));
  // 🏆 Smash Bros Championship Cup
  const today = todayNl(nowMs());
  const cup = night.smash_cup && !night.is_practice ? cupStats(cupRows, today) : null;
  const smashMatches = matches.filter((m) => isSmashGame(games.byId.get(m.game_id)?.name));

  const matchesSection = matches.length > 0 && (
        <>
          {hasLive && <LiveRefresh />}
          <SectionTitle>{hasLive ? "Nu live" : finished ? `Potjes (${matches.length})` : "Potjes van vanavond"}</SectionTitle>
          <div className={`grid ${finished ? "gap-2" : "gap-3"}`}>
            {matches.map((m) => (
              <MatchResults
                key={m.id}
                match={m}
                game={games.byId.get(m.game_id)}
                results={results.filter((r) => r.match_id === m.id)}
                profiles={profiles.byId}
                href={isHost ? `/agenda/${night.id}/host/potje/${m.id}` : undefined}
                live={live.get(m.id)}
                teams={teams.get(m.id)}
                liveTeams={liveTeams.get(m.id)}
                collapsible={finished}
              />
            ))}
          </div>
        </>
  );

  return (
    <div>
      <PageHeader back="/agenda" kicker={night.is_practice ? "OEFENAVOND" : "GAMENIGHT"} title={night.title} />
      {night.is_practice && (
        <p className="mb-4 rounded-2xl border-2 border-line bg-purple-soft px-4 py-3 text-sm font-bold">
          🧪 <b>Oefenavond.</b> Hier kun je alles uitproberen: niks telt mee voor de ranking, XP, records of het nieuws, en
          niemand krijgt een melding.
        </p>
      )}
      <Flash sp={sp} />
      {cup && <SmashCupChip className="mb-3" />}

      {/* Info */}
      <section className="card p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 text-sm font-bold">
            <p className="flex items-center gap-2">
              <Clock size={15} />{" "}
              {isPoll ? "📅 Datum nog kiezen" : `${formatDateLong(night.starts_at)} · ${formatTime(night.starts_at)}`}
            </p>
            {night.location && (
              <p className="flex items-center gap-2">
                <MapPin size={15} /> {night.location}
              </p>
            )}
            {host && (
              <p className="flex items-center gap-2">
                <Shield size={15} /> Host: {host.username}
                {cohost ? ` · co-host: ${cohost.username}` : ""}
              </p>
            )}
          </div>
          <StatusChip status={night.status} />
        </div>
        {night.notes && (
          <p className="mt-3 whitespace-pre-line rounded-xl bg-cream px-3 py-2 text-sm">{night.notes}</p>
        )}
        {(night.status === "planned" || night.status === "live") && (
          <NightActions
            nightId={night.id}
            poll={isPoll}
            shareText={[
              `🎮 ${night.title}`,
              isPoll
                ? "📅 Datumprikker: geef aan wanneer je kunt!"
                : `📅 ${formatDateLong(night.starts_at)} om ${formatTime(night.starts_at)}`,
              night.location ? `📍 ${night.location}` : null,
              host ? `🛡️ Host: ${host.username}` : null,
            ]
              .filter(Boolean)
              .join("\n")}
          />
        )}
        {isPlanner && (night.status === "planned" || night.status === "live") && (
          <Link href={`/agenda/${night.id}/bewerken`} className="btn btn-secondary btn-sm mt-3 w-full">
            ✏️ Avond bewerken
          </Link>
        )}
        {isHost ? (
          <Link href={`/agenda/${night.id}/host`} className="btn btn-yellow mt-3 w-full">
            🎮 {night.host_id === me.user.id ? "Host dashboard" : "Host dashboard (co-host)"}
          </Link>
        ) : (
          mine?.status === "confirmed" &&
          (night.status === "planned" || night.status === "live") && (
            <form action={takeOverHost} className="mt-3">
              <input type="hidden" name="night_id" value={night.id} />
              <SubmitButton
                className="btn btn-secondary btn-sm w-full"
                pendingText="Overnemen…"
                confirm={`Host overnemen van ${host?.username ?? "de host"}? Jij gaat dan de scores bijhouden.${cohost ? "" : ` ${host?.username ?? "De host"} wordt co-host.`}`}
              >
                🎮 Host overnemen
              </SubmitButton>
            </form>
          )
        )}
      </section>

      {cup && (
        <SmashCupNight
          night={night}
          stats={cup}
          profiles={profiles.byId}
          isHost={isHost}
          smashMatches={smashMatches}
          results={results}
          participants={participants}
          today={today}
        />
      )}

      {sp.klaar && recap && <Celebrate kind="win" />}
      {recap && <NightRecap recap={recap} profiles={profiles.byId} nightId={night.id} title={night.title} />}

      {/* Datumprikker */}
      {isPoll && (
        <>
          <SectionTitle>📅 Wanneer kan je?</SectionTitle>
          <section className="card overflow-hidden">
            <p className="border-b-2 border-line bg-cream px-4 py-2 text-xs font-bold text-muted">
              Tik alle momenten aan waarop je kunt.
              {isPlanner && " Jij kiest daarna de datum."}
            </p>
            <ul className="divide-y-2 divide-soft">
              {dateOptions.map((o) => {
                const mineDate = o.voters.includes(me.user.id);
                const best = o.voters.length > 0 && o.voters.length === bestDate;
                return (
                  <li key={o.id} className={`px-4 py-3 ${best ? "bg-yellow-soft" : ""}`}>
                    <form action={toggleDateVote}>
                      <input type="hidden" name="night_id" value={night.id} />
                      <input type="hidden" name="option_id" value={o.id} />
                      <input type="hidden" name="voted" value={mineDate ? "1" : ""} />
                      <button type="submit" aria-pressed={mineDate} className="flex w-full items-center gap-3 text-left">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-line text-xs font-black ${mineDate ? "bg-green text-white" : "bg-paper"}`}
                          aria-hidden
                        >
                          {mineDate ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-black capitalize">
                            {formatDateLong(o.starts_at)} {best && "👑"}
                          </span>
                          <span className="block text-xs font-bold text-muted">{formatTime(o.starts_at)}</span>
                        </span>
                        <span className="pixel text-xs">{o.voters.length}</span>
                      </button>
                    </form>
                    {(o.voters.length > 0 || isPlanner) && (
                      <div className="mt-2 flex items-center gap-2 pl-9">
                        <div className="flex min-w-0 flex-1 -space-x-1">
                          {o.voters.map((uid) => {
                            const pr = profiles.byId.get(uid);
                            return pr ? (
                              <Avatar key={uid} name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" />
                            ) : null;
                          })}
                        </div>
                        {isPlanner && (
                          <form action={pickDate}>
                            <input type="hidden" name="night_id" value={night.id} />
                            <input type="hidden" name="option_id" value={o.id} />
                            <SubmitButton
                              className="btn btn-secondary btn-sm"
                              pendingText="…"
                              confirm={`${formatDateLong(o.starts_at)} om ${formatTime(o.starts_at)} kiezen als datum?`}
                            >
                              Kies deze
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {hasLive && matchesSection}

      {/* Deelnemers (na afloop ingeklapt: alleen de avatars) */}
      <SectionTitle>{finished ? `Wie waren er? (${confirmed.length})` : `Wie komen er? (${participants.length})`}</SectionTitle>
      {finished ? (
        <details className="card people-fold overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
            <span className="flex min-w-0 flex-1 -space-x-1.5 overflow-hidden">
              {confirmed.slice(0, 9).map((p) => {
                const pr = profiles.byId.get(p.user_id);
                return pr ? <Avatar key={p.user_id} name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" /> : null;
              })}
              {confirmed.length > 9 && <span className="pixel self-center pl-2.5 text-[10px] text-muted">+{confirmed.length - 9}</span>}
            </span>
            <span className="shrink-0 text-xs font-bold text-muted">Toon namen</span>
            <span className="fold-chevron" aria-hidden>
              ▾
            </span>
          </summary>
          <ul className="flex flex-wrap gap-2 border-t-2 border-line p-4">
            {confirmed.map((p) => {
              const pr = profiles.byId.get(p.user_id);
              return pr ? (
                <li key={p.user_id} className="chip bg-green-soft py-1 pl-1 text-sm">
                  <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" />
                  {pr.username}
                </li>
              ) : null;
            })}
          </ul>
        </details>
      ) : (
      <section className="card p-4">
        <ul className="flex flex-wrap gap-2">
          {confirmed.map((p) => {
            const pr = profiles.byId.get(p.user_id);
            return pr ? (
              <li key={p.user_id} className="chip bg-green-soft py-1 pl-1 text-sm">
                <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" />
                {pr.username}
                <Check size={13} strokeWidth={3} />
              </li>
            ) : null;
          })}
          {pending.map((p) => {
            const pr = profiles.byId.get(p.user_id);
            return pr ? (
              <li key={p.user_id} className="chip bg-paper py-1 pl-1 text-sm text-muted">
                <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" />
                {pr.username}
                <Hourglass size={13} strokeWidth={3} />
              </li>
            ) : null;
          })}
        </ul>
        {pending.length > 0 && (
          <p className="mt-2 text-xs text-muted">⏳ = wacht op bevestiging van de host</p>
        )}
        {declined.length > 0 && (
          <p className="mt-3 text-xs font-bold text-muted">
            🙅 Afgemeld: {declined.map((u) => profiles.byId.get(u)?.username ?? "?").join(", ")}
          </p>
        )}
        {canJoin && (
          <form action={mine ? leaveNight : joinNight} className="mt-4">
            <input type="hidden" name="night_id" value={night.id} />
            {mine ? (
              isHost ? null : (
                <SubmitButton className="btn btn-secondary btn-sm w-full" confirm="Weet je zeker dat je je afmeldt?">
                  Afmelden
                </SubmitButton>
              )
            ) : (
              <>
                {iDeclined && <p className="mb-2 text-center text-xs font-bold text-muted">🙅 Je hebt je afgemeld. Kun je toch?</p>}
                <SubmitButton className="btn btn-green w-full" pendingText="Aanmelden…">
                  ✋ Ik doe mee!
                </SubmitButton>
              </>
            )}
          </form>
        )}
        {canJoin && !mine && !iDeclined && !night.is_practice && (
          <form action={declineNight} className="mt-2">
            <input type="hidden" name="night_id" value={night.id} />
            <SubmitButton className="btn btn-secondary btn-sm w-full" pendingText="…">
              🙅 Ik kan niet
            </SubmitButton>
          </form>
        )}
      </section>
      )}

      {/* Games van de avond (na afloop staan ze al bij de potjes) */}
      {finished ? null : isFixed ? (
        <>
          <SectionTitle>Games van vanavond</SectionTitle>
          <ul className="card divide-y-2 divide-soft overflow-hidden">
            {programSorted.map((g) => (
              <li key={g.id} className={`flex items-center gap-3 px-4 py-3 ${playedIds.has(g.id) ? "bg-cream" : ""}`}>
                <GameIcon icon={g.icon} color={g.color} size="sm" />
                <Link href={`/games/${g.id}`} className="min-w-0 flex-1 truncate font-black">
                  {g.name}
                </Link>
                {liveIds.has(g.id) ? (
                  <span className="chip bg-red text-white">● Live</span>
                ) : playedIds.has(g.id) ? (
                  <span className="chip bg-green-soft">✓ Gespeeld</span>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-muted">
            De host heeft deze games gekozen; jullie spelen ze in de volgorde die je wilt.
          </p>
          {isHost && (night.status === "planned" || night.status === "live") && (
            <Link href={`/agenda/${night.id}/host#potje`} className="btn btn-secondary btn-sm mt-2 w-full">
              ➕ Nog een game toevoegen
            </Link>
          )}
        </>
      ) : (
        <>
          <SectionTitle>{canVote ? "Op welke games heb je zin?" : "Uitslag stemming"}</SectionTitle>
          {games.list.length === 0 ? (
            <EmptyState
              icon={<Gamepad2 size={32} />}
              title="Nog geen games"
              text="Voeg eerst games toe, dan kan er gestemd worden."
              action={
                <Link href="/games/nieuw" className="btn btn-primary btn-sm">
                  <Plus size={16} strokeWidth={3} /> Game toevoegen
                </Link>
              }
            />
          ) : (
            <section className="card overflow-hidden">
              <p className="border-b-2 border-line bg-cream px-4 py-2 text-xs font-bold text-muted">
                {tally.voters
                  ? `${tally.voters} ${tally.voters === 1 ? "persoon heeft" : "mensen hebben"} gestemd`
                  : "Nog niemand gestemd"}
                {canVote && " · stem op zoveel games als je wilt, tik nog eens om je stem in te trekken"}
              </p>
              <ul className="divide-y-2 divide-soft">
                {sortedGames.map((g) => {
                  const count = tally.counts.get(g.id) ?? 0;
                  const pct = tally.voters ? Math.round((count / tally.voters) * 100) : 0;
                  const voters = votes.filter((v) => v.game_id === g.id);
                  const isMine = myVotes.has(g.id);
                  const leading = tally.leaders.includes(g.id);
                  const inner = (
                    <div className="relative flex items-center gap-3 px-4 py-3">
                      <div
                        className={`absolute inset-y-0 left-0 ${leading ? "bg-yellow-soft" : "bg-soft/60"}`}
                        style={{ width: `${pct}%` }}
                        aria-hidden
                      />
                      <span
                        className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-line text-xs font-black ${isMine ? "bg-red text-white" : "bg-paper"}`}
                        aria-hidden
                      >
                        {isMine ? "✓" : ""}
                      </span>
                      <span className="relative">
                        <GameIcon icon={g.icon} color={g.color} size="sm" />
                      </span>
                      <div className="relative min-w-0 flex-1 text-left">
                        <p className="truncate font-black">
                          {g.name} {leading && count > 0 && <span className="text-xs">👑</span>}
                          {extraIds.has(g.id) && <span className="chip ml-1 bg-blue-soft text-[10px]">➕ erbij gezet</span>}
                        </p>
                        <div className="mt-0.5 flex -space-x-1">
                          {voters.map((v) => {
                            const pr = profiles.byId.get(v.user_id);
                            return pr ? <Avatar key={v.user_id} name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="xs" /> : null;
                          })}
                        </div>
                      </div>
                      {liveIds.has(g.id) ? (
                        <span className="chip relative bg-red text-white">● Live</span>
                      ) : playedIds.has(g.id) ? (
                        <span className="chip relative bg-green-soft">✓</span>
                      ) : null}
                      <span className="pixel relative text-xs">{count}</span>
                    </div>
                  );
                  return (
                    <li key={g.id}>
                      {canVote ? (
                        <form action={castVote}>
                          <input type="hidden" name="night_id" value={night.id} />
                          <input type="hidden" name="game_id" value={g.id} />
                          <input type="hidden" name="voted" value={isMine ? "1" : ""} />
                          <button
                            type="submit"
                            aria-pressed={isMine}
                            className="block w-full transition-colors hover:bg-cream"
                          >
                            {inner}
                          </button>
                        </form>
                      ) : (
                        inner
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {isHost && night.status === "live" && (
            <Link href={`/agenda/${night.id}/host#potje`} className="btn btn-secondary btn-sm mt-2 w-full">
              ➕ Nog een game toevoegen
            </Link>
          )}
        </>
      )}

      {!hasLive && matchesSection}
    </div>
  );
}

function isPollPlanner(night: { host_id: string; cohost_id: string | null; created_by: string | null }, uid: string) {
  return night.host_id === uid || night.cohost_id === uid || night.created_by === uid;
}
