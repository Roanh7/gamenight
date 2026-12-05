import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Check, ChevronRight, Flag, Play, UserPlus, X } from "lucide-react";
import { createClient, getMe } from "@/lib/supabase/server";
import { getGames, getNight, getProfiles, getResults, nightGameOrder, tallyVotes } from "@/lib/data";
import { currentSeason, filterSeason, standings } from "@/lib/stats";
import { underdogs, type UnderdogInfo } from "@/lib/underdog";
import { UnderdogActive } from "@/components/Underdog";
import {
  addParticipant,
  confirmAll,
  confirmParticipant,
  removeParticipant,
  setCohost,
  setAttendance,
  setNightStatus,
  startMatch,
  addGameToNight,
  deletePracticeNight,
} from "../../actions";
import { Avatar } from "@/components/Avatar";
import { GameIcon } from "@/components/GameIcon";
import { PlayerPicker } from "@/components/PlayerPicker";
import { SubmitButton } from "@/components/SubmitButton";
import { Flash } from "@/components/Flash";
import { PageHeader, SectionTitle, StatusChip } from "@/components/ui";
import { CupIcon } from "@/components/CupIcon";

export const metadata: Metadata = { title: "Host dashboard" };

export default async function HostPage(props: PageProps<"/agenda/[id]/host">) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const me = await getMe();
  const supabase = await createClient();
  const [data, profiles, games, results, { data: markData }] = await Promise.all([
    getNight(supabase, id),
    getProfiles(supabase),
    getGames(supabase),
    getResults(supabase),
    supabase.from("night_attendance").select("user_id, present").eq("night_id", id),
  ]);
  if (!data || !me) notFound();
  const { night, participants, votes, matches, results: nightResults } = data;
  if (night.host_id !== me.user.id && night.cohost_id !== me.user.id) {
    redirect(`/agenda/${id}?fout=${encodeURIComponent("Alleen de host kan het host dashboard openen.")}`);
  }

  const tally = tallyVotes(votes);
  const pending = participants.filter((p) => p.status === "pending");
  const confirmed = participants.filter((p) => p.status === "confirmed");
  const notJoined = profiles.list.filter((p) => !participants.some((x) => x.user_id === p.id));
  // De games van vanavond: nog niet gespeeld eerst. De host kiest zelf welke nu.
  const order = nightGameOrder(night, votes).filter((g) => games.byId.has(g));
  const playedIds = new Set(matches.filter((m) => m.status === "finished").map((m) => m.game_id));
  const liveIds = new Set(matches.filter((m) => m.status === "live").map((m) => m.game_id));
  const tonight = [...order.filter((g) => !playedIds.has(g)), ...order.filter((g) => playedIds.has(g))].map(
    (g) => games.byId.get(g)!,
  );
  const picked = typeof sp.game === "string" && order.includes(sp.game) ? sp.game : undefined;
  // Geen game vooraf aangevinkt (behalve via ?game=…), zodat je niet per ongeluk de verkeerde start
  const defaultGame = picked;
  const notTonight = games.list.filter((g) => !order.includes(g.id));
  // Bij een afgesloten avond (potje achteraf) mag elke game: eerst die van de avond, dan de rest
  const pickable = night.status === "finished" ? [...tonight, ...notTonight] : tonight;
  // Spelers van het laatst gestarte potje (voor "Zelfde als vorig potje")
  const lastMatch = [...matches].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const lastIds = lastMatch ? [...(data.teams.get(lastMatch.id)?.keys() ?? [])] : [];
  // 📅 Aanwezigheid: meegespeeld = automatisch; anders kan de host iemand aanwezig zetten
  const finishedIds = new Set(matches.filter((m) => m.status === "finished").map((m) => m.id));
  const playedBy = new Set(nightResults.filter((r) => finishedIds.has(r.match_id)).map((r) => r.user_id));
  const markedIds = new Set(((markData ?? []) as { user_id: string; present: boolean }[]).filter((m) => m.present).map((m) => m.user_id));
  const attendanceIds = [...new Set([...participants.map((p) => p.user_id), ...playedBy, ...markedIds])];
  const others = profiles.list.filter((p) => !attendanceIds.includes(p.id));
  // 🐺 Underdogs van dit seizoen (niet op een oefenavond). De database legt de status vast bij de start.
  const ud = night.is_practice ? new Map<string, UnderdogInfo>() : underdogs(standings(filterSeason(results, currentSeason())));
  const udHere = confirmed
    .filter((p) => ud.has(p.user_id) && profiles.byId.has(p.user_id))
    .map((p) => ({ profile: profiles.byId.get(p.user_id)!, bonus: ud.get(p.user_id)!.bonus }));

  return (
    <div>
      <PageHeader back={night.status === "live" ? "/live" : `/agenda/${id}`} kicker="HOST DASHBOARD" title={night.title} action={<StatusChip status={night.status} />} />
      <Flash sp={sp} />
      {night.smash_cup && !night.is_practice && (
        <Link href={`/agenda/${id}#smash-cup`} className="cup-card mb-4 flex items-center gap-2 px-3 py-2.5 text-sm font-black">
          <CupIcon size={18} title={null} />
          <span className="min-w-0 flex-1">Smash Bros Championship Cup: bevestig na het Smash-potje de kampioen op de avondpagina.</span>
          <span aria-hidden>▶</span>
        </Link>
      )}
      {night.is_practice && (
        <p className="mb-4 rounded-2xl border-2 border-line bg-purple-soft px-4 py-3 text-sm font-bold">
          🧪 <b>Oefenavond.</b> Hier kun je alles uitproberen: niks telt mee voor de ranking, XP, records of het nieuws, en
          niemand krijgt een melding.
        </p>
      )}

      {/* Status */}
      <section className="card p-4">
        <p className="mb-3 text-sm font-bold text-muted">
          {night.status === "planned" && "De avond staat gepland. Start hem als jullie gaan spelen; stemmen sluit dan."}
          {night.status === "live" && "De avond is bezig. Start hieronder een potje. Klaar met spelen? Sluit de avond helemaal onderaan af."}
          {night.status === "finished" && "Deze avond is afgelopen. GG!"}
          {night.status === "cancelled" && "Deze avond is afgelast."}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {night.status === "planned" && (
            <StatusButton id={id} status="live" className="btn btn-primary col-span-2">
              <Play size={18} strokeWidth={3} /> Start de avond
            </StatusButton>
          )}
          {(night.status === "finished" || night.status === "cancelled") && (
            <StatusButton id={id} status="planned" className="btn btn-secondary btn-sm">
              Terug naar gepland
            </StatusButton>
          )}
          {night.status === "planned" && (
            <StatusButton id={id} status="cancelled" className="btn btn-secondary btn-sm col-span-2" confirm="Avond afgelasten?">
              Afgelasten
            </StatusButton>
          )}
        </div>
      </section>

      {/* Nieuw potje (ook achteraf, als de avond al is afgesloten) */}
      {(night.status === "live" || night.status === "planned" || night.status === "finished") && (
        <>
          <div id="potje" className="scroll-mt-20" />
          <SectionTitle>{night.status === "finished" ? "Potje achteraf toevoegen" : "Nieuw potje starten"}</SectionTitle>
          {night.status === "finished" && (
            <p className="-mt-1 mb-2.5 text-xs font-medium text-muted">
              Vergeten iets in te voeren? Voeg het potje hier alsnog toe en vul de uitslag in. De recap en de ranglijst
              worden daarna vanzelf bijgewerkt.
            </p>
          )}
          {games.list.length === 0 ? (
            <p className="card p-4 text-sm font-bold">
              Er zijn nog geen games.{" "}
              <Link href={`/games/nieuw?avond=${id}`} className="text-red underline">
                Voeg er een toe
              </Link>
              .
            </p>
          ) : (
            <form action={startMatch} className="card space-y-4 p-4">
              <input type="hidden" name="night_id" value={id} />
              <fieldset>
                <legend className="label">Welke game spelen we nu?</legend>
                {pickable.length ? (
                  <div className="grid grid-cols-2 gap-2">
                    {pickable.map((g) => (
                      <label
                        key={g.id}
                        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border-2 border-line bg-paper px-2 py-2 has-[:checked]:bg-yellow has-[:checked]:text-night has-[:checked]:shadow-[0_3px_0_var(--color-line)]"
                      >
                        <input type="radio" name="game_id" value={g.id} defaultChecked={g.id === defaultGame} className="sr-only" />
                        <GameIcon icon={g.icon} color={g.color} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-black">{g.name}</span>
                          <span className="block text-[11px] font-bold opacity-70">
                            {liveIds.has(g.id)
                              ? "● nu live"
                              : playedIds.has(g.id)
                                ? "✓ al gespeeld"
                                : night.vote_mode === "vote" && tally.counts.get(g.id)
                                  ? `${tally.counts.get(g.id)} stem(men)`
                                  : "nog niet gespeeld"}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl bg-cream px-3 py-2 text-sm font-bold">
                    Er zijn nog geen games voor vanavond. Zet er hieronder een bij.
                  </p>
                )}
                <p className="mt-1.5 text-xs font-bold text-muted">Tik de game aan die jullie nu gaan spelen. De volgorde maakt niet uit.</p>
              </fieldset>
              <UnderdogActive players={udHere} note="Alleen als ze meespelen en winnen. De status wordt vastgelegd bij de start van het potje." />
              <PlayerPicker
                players={confirmed
                  .map((p) => profiles.byId.get(p.user_id))
                  .filter((p): p is NonNullable<typeof p> => !!p)
                  .map((p) => ({ ...p, underdog: ud.has(p.id) }))}
                lastIds={lastIds}
              />
              {confirmed.length < 2 && (
                <p className="-mt-2 text-xs font-bold text-red">Bevestig eerst minimaal 2 deelnemers hieronder.</p>
              )}
              <label className="block">
                <span className="label">🎙️ Spelleider (optioneel)</span>
                <select name="leader" defaultValue="" className="input">
                  <option value="">Geen spelleider</option>
                  {confirmed.map((p) => {
                    const pr = profiles.byId.get(p.user_id);
                    return pr ? (
                      <option key={p.user_id} value={p.user_id}>
                        {pr.username}
                      </option>
                    ) : null;
                  })}
                </select>
                <span className="mt-1 block text-xs font-medium text-muted">
                  Leidt het spel maar speelt niet mee (bijv. bij Wolven) en krijgt standaard 4 punten.
                </span>
              </label>
              <SubmitButton className="btn btn-primary w-full" pendingText="Starten…" disabled={!pickable.length}>
                <Play size={18} strokeWidth={3} /> {night.status === "finished" ? "Potje toevoegen & uitslag invullen" : "Start potje & tel scores"}
              </SubmitButton>
            </form>
          )}
          <section className="card mt-3 p-4">
            <p className="label">➕ Nog een game erbij voor vanavond</p>
            {notTonight.length > 0 && (
              <form action={addGameToNight} className="flex items-center gap-2">
                <input type="hidden" name="night_id" value={id} />
                <select name="game_id" aria-label="Game kiezen" className="input min-w-0 flex-1">
                  {notTonight.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <SubmitButton className="btn btn-secondary shrink-0" pendingText="…">
                  Voeg toe
                </SubmitButton>
              </form>
            )}
            <Link href={`/games/nieuw?avond=${id}`} className="mt-2 inline-flex items-center gap-1 text-sm font-black text-red underline">
              Staat de game er niet tussen? Maak hem nu aan
            </Link>
            <p className="mt-1 text-xs text-muted">Er hoeft niks opnieuw: de game komt er gewoon bij.</p>
          </section>
        </>
      )}

      {/* Potjes */}
      {matches.length > 0 && (
        <>
          <SectionTitle>Potjes ({matches.length})</SectionTitle>
          <ul className="card divide-y-2 divide-soft overflow-hidden">
            {matches.map((m, i) => {
              const g = games.byId.get(m.game_id);
              const w = m.winner_id ? profiles.byId.get(m.winner_id) : undefined;
              return (
                <li key={m.id}>
                  <Link href={`/agenda/${id}/host/potje/${m.id}`} className="flex items-center gap-3 px-3 py-3 hover:bg-cream">
                    {g && <GameIcon icon={g.icon} color={g.color} size="sm" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-black">
                        <span className="pixel mr-1 text-[10px] text-muted">#{i + 1}</span> {g?.name}
                      </p>
                      <p className="text-xs font-bold text-muted">
                        {m.status === "live"
                          ? "Bezig: scores invoeren"
                          : m.is_draw
                            ? "Gelijkspel"
                            : w
                              ? `Gewonnen door ${w.username}`
                              : `${m.winning_team ?? "Team"} wint`}
                      </p>
                    </div>
                    {m.status === "live" ? <span className="chip bg-red text-white">● Live</span> : <span>🏆</span>}
                    <ChevronRight size={18} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* Deelnemers */}
      <SectionTitle
        action={
          pending.length > 1 ? (
            <form action={confirmAll}>
              <input type="hidden" name="night_id" value={id} />
              <SubmitButton className="btn btn-green btn-sm">Alles bevestigen</SubmitButton>
            </form>
          ) : undefined
        }
      >
        Deelnemers
      </SectionTitle>
      <section className="card divide-y-2 divide-soft overflow-hidden">
        {[...pending, ...confirmed].map((p) => {
          const pr = profiles.byId.get(p.user_id);
          if (!pr) return null;
          return (
            <div key={p.user_id} className="flex items-center gap-3 px-3 py-2.5">
              <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-black">{pr.username}</p>
                <p className="text-xs font-bold text-muted">
                  {p.status === "confirmed" ? "Bevestigd" : "Wacht op bevestiging"}
                  {p.user_id === night.host_id ? " · host" : ""}
                  {p.user_id === night.cohost_id ? " · co-host" : ""}
                </p>
              </div>
              {p.status === "confirmed" && p.user_id !== night.host_id && (
                <form action={setCohost}>
                  <input type="hidden" name="night_id" value={id} />
                  <input type="hidden" name="user_id" value={p.user_id === night.cohost_id ? "" : p.user_id} />
                  <SubmitButton
                    className={`btn btn-sm px-2 ${p.user_id === night.cohost_id ? "btn-yellow" : "btn-secondary"}`}
                    pendingText="…"
                  >
                    <span className="text-xs">{p.user_id === night.cohost_id ? "Co-host ✓" : "Co-host"}</span>
                  </SubmitButton>
                </form>
              )}
              {p.status === "pending" && (
                <form action={confirmParticipant}>
                  <input type="hidden" name="night_id" value={id} />
                  <input type="hidden" name="user_id" value={p.user_id} />
                  <SubmitButton className="btn btn-green btn-sm" pendingText="…">
                    <Check size={16} strokeWidth={3} /> Bevestig
                  </SubmitButton>
                </form>
              )}
              {p.user_id !== night.host_id && p.user_id !== night.cohost_id && (
                <form action={removeParticipant}>
                  <input type="hidden" name="night_id" value={id} />
                  <input type="hidden" name="user_id" value={p.user_id} />
                  <SubmitButton
                    className="btn btn-secondary btn-sm px-2"
                    pendingText="…"
                    confirm={`${pr.username} verwijderen van deze avond?`}
                  >
                    <X size={16} strokeWidth={3} />
                    <span className="sr-only">Verwijderen</span>
                  </SubmitButton>
                </form>
              )}
            </div>
          );
        })}
        {notJoined.length > 0 && (
          <form action={addParticipant} className="flex gap-2 bg-cream p-3">
            <input type="hidden" name="night_id" value={id} />
            <select name="user_id" className="input min-h-[40px] flex-1 py-1.5 text-base" defaultValue="">
              <option value="" disabled>
                Iemand toevoegen…
              </option>
              {notJoined.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.username}
                </option>
              ))}
            </select>
            <SubmitButton className="btn btn-blue btn-sm" pendingText="…">
              <UserPlus size={16} strokeWidth={3} />
              <span className="sr-only">Toevoegen</span>
            </SubmitButton>
          </form>
        )}
      </section>

      {night.is_practice && (
        <form action={deletePracticeNight} className="mt-6">
          <input type="hidden" name="night_id" value={id} />
          <SubmitButton className="btn btn-secondary w-full text-red" confirm="Oefenavond met alle potjes weggooien?">
            🗑️ Oefenavond weggooien
          </SubmitButton>
        </form>
      )}

      {/* Aanwezigheid (alleen tijdens of na de avond) */}
      {!night.is_practice && (night.status === "live" || night.status === "finished") && (
        <>
          <SectionTitle>📅 Aanwezigheid</SectionTitle>
          <p className="-mt-1 mb-2.5 text-xs font-bold text-muted">
            Wie een potje speelde, staat vanzelf op aanwezig. Was iemand er wel maar speelde hij niet mee? Zet hem hier op aanwezig.
            Telt alleen voor de aanwezigheid, niet voor punten of XP.
          </p>
          <section className="card divide-y-2 divide-soft overflow-hidden">
            {attendanceIds.map((uid) => {
              const pr = profiles.byId.get(uid);
              if (!pr) return null;
              const played = playedBy.has(uid);
              const marked = markedIds.has(uid);
              return (
                <div key={uid} className="flex items-center gap-3 px-3 py-2">
                  <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-black">{pr.username}</p>
                    <p className="text-xs font-bold text-muted">
                      {played ? "🎮 Speelde mee · aanwezig" : marked ? "✅ Aanwezig (door host)" : "🔴 Niet gekomen (nog)"}
                    </p>
                  </div>
                  {!played && (
                    <form action={setAttendance}>
                      <input type="hidden" name="night_id" value={id} />
                      <input type="hidden" name="user_id" value={uid} />
                      <input type="hidden" name="present" value={marked ? "0" : "1"} />
                      <SubmitButton className={`btn btn-sm px-2 ${marked ? "btn-secondary" : "btn-green"}`} pendingText="…">
                        <span className="text-xs">{marked ? "Toch niet" : "✅ Was er wel"}</span>
                      </SubmitButton>
                    </form>
                  )}
                </div>
              );
            })}
            {others.length > 0 && (
              <form action={setAttendance} className="flex gap-2 bg-cream p-3">
                <input type="hidden" name="night_id" value={id} />
                <input type="hidden" name="present" value="1" />
                <select name="user_id" className="input min-h-[40px] flex-1 py-1.5 text-base" defaultValue="" required aria-label="Iemand anders aanwezig zetten">
                  <option value="" disabled>
                    Iemand anders was er ook…
                  </option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.username}
                    </option>
                  ))}
                </select>
                <SubmitButton className="btn btn-green btn-sm" pendingText="…">
                  ✅
                </SubmitButton>
              </form>
            )}
          </section>
        </>
      )}

      {/* Avond bewerken */}
      <SectionTitle>Avond bewerken</SectionTitle>
      <Link href={`/agenda/${id}/bewerken`} className="card flex items-center gap-3 px-4 py-3 font-black hover:bg-cream">
        ✏️ <span className="flex-1">Naam, datum, locatie, host of games wijzigen</span>
        <ChevronRight size={18} strokeWidth={3} />
      </Link>

      {/* Avond afsluiten: bewust helemaal onderaan, zodat je er niet per ongeluk op tikt */}
      {night.status === "live" && (
        <>
          <SectionTitle>Klaar met spelen?</SectionTitle>
          <section className="card p-4">
            <p className="mb-3 text-sm font-medium text-muted">
              Sluit de avond af als alle potjes klaar zijn. Daarna start de Podium Ceremony voor iedereen.
            </p>
            <div className="grid gap-2">
              <StatusButton id={id} status="finished" className="btn btn-green" confirm="Avond afsluiten?">
                <Flag size={18} strokeWidth={3} /> Avond afsluiten
              </StatusButton>
              <StatusButton id={id} status="planned" className="btn btn-secondary btn-sm">
                Terug naar gepland
              </StatusButton>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function StatusButton({
  id,
  status,
  className,
  confirm,
  children,
}: {
  id: string;
  status: string;
  className: string;
  confirm?: string;
  children: React.ReactNode;
}) {
  return (
    <form action={setNightStatus} className={className.includes("col-span-2") ? "col-span-2" : ""}>
      <input type="hidden" name="night_id" value={id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton className={`${className.replace("col-span-2", "")} w-full`} confirm={confirm}>
        {children}
      </SubmitButton>
    </form>
  );
}
