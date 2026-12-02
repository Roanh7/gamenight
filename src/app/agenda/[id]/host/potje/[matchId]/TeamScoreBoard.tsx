"use client";

import { askConfirm } from "@/lib/confirm";

import { unlockAudio } from "@/lib/sfx";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus, Shuffle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatScore } from "@/lib/format";
import { Avatar } from "@/components/Avatar";
import { ActionBar } from "@/components/ActionBar";
import { ConflictNotice, SyncStatus } from "@/components/SyncStatus";
import { useScoreSync } from "@/lib/useScoreSync";
import { splitKey } from "@/lib/scoreSync";

type Player = { id: string; username: string; avatar_color: string; avatar_url?: string | null; avatar_emoji?: string | null; avatar_pixel?: unknown; avatar_frame?: string | null; team: string | null };
type Entry = { team: string; round: number; points: number | null; version?: number };

const TEAM_COLORS = [
  "bg-red text-white",
  "bg-blue text-white",
  "bg-green text-white",
  "bg-yellow text-night",
  "bg-purple text-white",
  "bg-orange text-white",
  "bg-pink text-white",
  "bg-teal text-night",
];
/** Zoveel teams kan de host maximaal maken in één potje */
const MAX_TEAMS = 8;
const letterName = (i: number) => `Team ${String.fromCharCode(65 + i)}`;

export function TeamScoreBoard({
  matchId,
  nightId,
  players,
  teamNames,
  initialEntries,
  lowestWins,
  label = "",
  people = {},
}: {
  matchId: string;
  nightId: string;
  players: Player[];
  teamNames: string[];
  initialEntries: Entry[];
  lowestWins: boolean;
  label?: string;
  people?: Record<string, string>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  /* ---------- Stap 1: teams verdelen ---------- */
  const [assign, setAssign] = useState<Record<string, string>>(() =>
    Object.fromEntries(players.filter((p) => p.team).map((p) => [p.id, p.team as string])),
  );
  // Teams van dit potje: de teams van de game, plus teams die de host er bij dit potje bij maakte
  // (die staan al bij spelers of scores, dus ze blijven na herladen bestaan)
  const [names, setNames] = useState<string[]>(() => {
    const list = teamNames.length >= 2 ? [...teamNames] : [letterName(0), letterName(1)];
    for (const t of [...players.map((p) => p.team), ...initialEntries.map((e) => e.team)]) if (t && !list.includes(t)) list.push(t);
    return list;
  });
  const colorOf = (t: string) => TEAM_COLORS[Math.max(0, names.indexOf(t)) % TEAM_COLORS.length];
  const allAssigned = players.every((p) => assign[p.id]);
  const [editingTeams, setEditingTeams] = useState(!allAssigned);
  const [savingTeams, startSaveTeams] = useTransition();
  const usedTeams = names.filter((t) => Object.values(assign).includes(t));

  function addTeam() {
    if (names.length >= MAX_TEAMS) return;
    let i = names.length;
    while (names.includes(letterName(i))) i++;
    setNames([...names, letterName(i)]);
  }
  function removeTeam() {
    if (names.length <= 2) return;
    const last = names[names.length - 1];
    setNames(names.slice(0, -1));
    // Spelers uit het weggehaalde team moeten opnieuw een team kiezen
    setAssign(Object.fromEntries(Object.entries(assign).filter(([, t]) => t !== last)));
  }

  /** Willekeurig en eerlijk over alle teams verdelen (teams verschillen hooguit 1 speler) */
  function shuffle() {
    const order = [...players].sort(() => Math.random() - 0.5);
    setAssign(Object.fromEntries(order.map((p, i) => [p.id, names[i % names.length]])));
  }

  /** Alle teams in één keer opslaan (één verzoek, i.p.v. één per speler) */
  function saveTeams() {
    startSaveTeams(async () => {
      setError(null);
      const { error } = await supabase.rpc("set_match_teams", { p_match: matchId, p_teams: assign });
      if (error) {
        setError(error.message?.replace(/^.*?: /, "") || "Teams opslaan lukte niet. Probeer het opnieuw.");
        return;
      }
      setEditingTeams(false);
      router.refresh();
    });
  }

  /* Tik een speler aan, en daarna het team waar hij heen moet */
  const [sel, setSel] = useState<string | null>(null);
  function moveTo(team: string) {
    if (!sel) return;
    setAssign({ ...assign, [sel]: team });
    setSel(null);
  }

  /* ---------- Stap 2: scores per team ---------- */
  const rows = useMemo(
    () => initialEntries.map((e) => ({ key: `${e.team}:${e.round}`, points: e.points == null ? null : Number(e.points), version: e.version ?? 1 })),
    [initialEntries],
  );
  const { engine, value } = useScoreSync(matchId, "team", nightId, label, rows);
  const roundsInUse = Math.max(1, ...engine.keys().map((k) => splitKey(k).round));
  const [extraRounds, setExtraRounds] = useState(0);
  const rounds = roundsInUse + extraRounds;
  const [pickedRound, setRound] = useState<number | null>(null);
  const round = Math.min(pickedRound ?? rounds, rounds);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [finishing, startFinish] = useTransition();
  const text = (key: string) => drafts[key] ?? (value(key) == null ? "" : String(value(key)));

  const totals = usedTeams.map((t) => {
    let total = 0;
    for (let r = 1; r <= rounds; r++) total += value(`${t}:${r}`) ?? 0;
    return { team: t, total };
  });
  const better = (a: number, b: number) => (lowestWins ? a < b : a > b);
  const placeOf = (t: number) => 1 + totals.filter((x) => better(x.total, t)).length;
  const anyScore = totals.some((t) => t.total !== 0);
  const leaders = totals.filter((t) => placeOf(t.total) === 1);

  function setValue(team: string, r: number, raw: string) {
    const key = `${team}:${r}`;
    setDrafts((d) => ({ ...d, [key]: raw }));
    const t = raw.trim().replace(",", ".");
    if (t === "") engine.edit(key, "set", null);
    else if (t !== "-" && Number.isFinite(Number(t))) engine.edit(key, "set", Number(t));
  }

  function bump(team: string, delta: number) {
    const key = `${team}:${round}`;
    setDrafts((d) => {
      const n = { ...d };
      delete n[key];
      return n;
    });
    engine.edit(key, "add", delta);
  }

  async function flushAll() {
    for (let i = 0; i < 3; i++) {
      if (await engine.flush()) return true;
      await new Promise((r) => setTimeout(r, 700));
    }
    return engine.count() === 0;
  }

  async function finish() {
    unlockAudio();
    if (!(await askConfirm("Potje afronden?", { detail: "De punten gaan dan naar de ranglijst.", okText: "🏁 Afronden" }))) return;
    startFinish(async () => {
      setError(null);
      if (!(await flushAll())) {
        setError(
          `Nog ${engine.count()} wijziging(en) staan alleen op dit apparaat. Wacht tot je weer verbinding hebt en probeer het dan opnieuw. Er gaat niks verloren.`,
        );
        return;
      }
      const { error } = await supabase.rpc("finalize_teams_match", { p_match_id: matchId });
      if (error && !/al afgerond/i.test(error.message)) {
        setError(error.message);
        return;
      }
      engine.discard();
      // Volledig opnieuw laden: router.replace + refresh onderbraken elkaar soms, waardoor de uitslag niet verscheen
      window.location.replace(`/agenda/${nightId}/host/potje/${matchId}?klaar=1`);
    });
  }

  const membersOf = (team: string) => players.filter((p) => assign[p.id] === team);

  /* ---------- Weergave ---------- */
  if (editingTeams) {
    return (
      <div>
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b-2 border-line bg-cream px-4 py-2">
            <p className="text-sm font-black">
              <span className="pixel mr-2 text-[10px] text-red">1</span>Verdeel de teams
            </p>
            <button type="button" onClick={shuffle} className="btn btn-secondary btn-sm">
              <Shuffle size={14} strokeWidth={3} /> Willekeurig
            </button>
          </div>
          <div className="flex items-center gap-3 border-b-2 border-line px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-black">Aantal teams</span>
            <button
              type="button"
              onClick={removeTeam}
              disabled={names.length <= 2}
              className="btn btn-secondary h-10 w-10 shrink-0 px-0"
              aria-label="Team minder"
            >
              <Minus size={18} strokeWidth={3} />
            </button>
            <span className="pixel w-6 text-center text-base" aria-live="polite">
              {names.length}
            </span>
            <button
              type="button"
              onClick={addTeam}
              disabled={names.length >= MAX_TEAMS}
              className="btn btn-secondary h-10 w-10 shrink-0 px-0"
              aria-label="Team erbij"
            >
              <Plus size={18} strokeWidth={3} />
            </button>
          </div>
          <p className="px-4 pt-3 text-xs font-medium text-muted">
            {sel
              ? `Tik nu het team waar ${players.find((p) => p.id === sel)?.username ?? "deze speler"} heen moet.`
              : "Tik op een speler en daarna op het team waar hij heen moet. Of tik op Willekeurig."}
          </p>
          {players.some((p) => !assign[p.id]) && (
            <div className="px-3 pt-3">
              <p className="mb-1.5 px-1 text-xs font-black text-muted">Nog zonder team</p>
              <div className="flex flex-wrap gap-1.5">
                {players
                  .filter((p) => !assign[p.id])
                  .map((p) => (
                    <PlayerChip key={p.id} p={p} on={sel === p.id} onClick={() => setSel(sel === p.id ? null : p.id)} />
                  ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 p-3">
            {names.map((t) => {
              const members = players.filter((p) => assign[p.id] === t);
              return (
                <div
                  key={t}
                  role="button"
                  tabIndex={sel ? 0 : -1}
                  aria-label={sel ? `Naar ${t}` : t}
                  onClick={() => moveTo(t)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && moveTo(t)}
                  className={`team-box ${sel ? "is-target" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`chip ${colorOf(t)}`}>{t}</span>
                    <span className="pixel text-[10px] text-muted">{members.length}</span>
                  </div>
                  <div className="mt-2 flex min-h-9 flex-wrap gap-1.5">
                    {members.map((p) => (
                      <PlayerChip
                        key={p.id}
                        p={p}
                        on={sel === p.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSel(sel === p.id ? null : p.id);
                        }}
                      />
                    ))}
                    {!members.length && <span className="self-center text-xs text-muted">Leeg</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        {error && (
          <p role="alert" className="mt-4 rounded-xl border-2 border-line bg-red-soft px-3 py-2 text-sm font-bold">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={saveTeams}
          disabled={!allAssigned || usedTeams.length < 2 || savingTeams}
          className="btn btn-primary mt-5 w-full"
        >
          {savingTeams ? "Opslaan…" : "▶ Teams vastleggen & spelen"}
        </button>
        {(!allAssigned || usedTeams.length < 2) && (
          <p className="mt-2 text-center text-xs text-muted">Zet iedereen in een team (minimaal 2 teams met spelers).</p>
        )}
      </div>
    );
  }

  return (
    <div>
      {/* Live stand per team */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-line bg-night px-4 py-2 text-white">
          <span className="pixel text-[10px]">LIVE STAND</span>
          <span className="text-xs font-bold opacity-80">
            {lowestWins ? "Laagste score wint" : "Hoogste score wint"}
          </span>
        </div>
        <ul className="divide-y-2 divide-soft">
          {[...totals]
            .sort((a, b) => placeOf(a.total) - placeOf(b.total))
            .map((t) => {
              const crown = anyScore && leaders.length === 1 && leaders[0].team === t.team;
              return (
                <li key={t.team} className={`flex items-center gap-3 px-4 py-2.5 ${crown ? "bg-yellow-soft" : ""}`}>
                  <span className="pixel w-5 text-[11px] text-muted">{anyScore ? placeOf(t.total) : "–"}</span>
                  <span className={`chip ${colorOf(t.team)}`}>
                    {crown ? "👑 " : ""}
                    {t.team}
                  </span>
                  <span className="flex min-w-0 flex-1 -space-x-1.5">
                    {membersOf(t.team).map((p) => (
                      <Avatar key={p.id} name={p.username} color={p.avatar_color} url={p.avatar_url} emoji={p.avatar_emoji} pixel={p.avatar_pixel} frame={p.avatar_frame} size="xs" />
                    ))}
                  </span>
                  <span className="pixel text-base">{formatScore(t.total)}</span>
                </li>
              );
            })}
        </ul>
        {anyScore && leaders.length > 1 && (
          <p className="border-t-2 border-line bg-soft px-4 py-2 text-xs font-bold">
            🤝 Gelijke stand bovenaan: als het zo blijft is er geen winnaar.
          </p>
        )}
      </section>

      {/* Ronde kiezen */}
      <div className="mt-5 flex items-center gap-2 overflow-x-auto pb-1">
        {Array.from({ length: rounds }, (_, i) => i + 1).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRound(r)}
            className={`chip shrink-0 px-3 py-1.5 text-sm ${r === round ? "bg-red text-white" : "bg-paper"}`}
          >
            Ronde {r}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setExtraRounds((n) => n + 1);
            setRound(rounds + 1);
          }}
          className="chip shrink-0 bg-blue px-3 py-1.5 text-sm text-white"
        >
          <Plus size={14} strokeWidth={3} /> Ronde
        </button>
      </div>

      {/* Invoer per team */}
      <section className="card mt-3 p-3">
        <p className="mb-2 px-1 text-sm font-black">Punten ronde {round}</p>
        <ul className="space-y-2">
          {usedTeams.map((t) => {
            const key = `${t}:${round}`;
            return (
              <li key={key} className="flex items-center gap-2">
                <span className={`chip min-w-0 flex-1 truncate ${colorOf(t)}`}>{t}</span>
                <button
                  type="button"
                  onClick={() => bump(t, -1)}
                  className="btn btn-secondary h-14 w-14 shrink-0 px-0"
                  aria-label={`1 punt eraf voor ${t}`}
                >
                  <Minus size={22} strokeWidth={3} />
                </button>
                <input
                  inputMode="decimal"
                  className="input h-14 min-h-0 w-16 shrink-0 px-1 text-center text-lg font-black"
                  value={text(key)}
                  placeholder="0"
                  onChange={(e) => setValue(t, round, e.target.value.replace(/[^0-9,.\-]/g, ""))}
                  onBlur={() =>
                    setDrafts((d) => {
                      const n = { ...d };
                      delete n[key];
                      return n;
                    })
                  }
                  aria-label={`Punten ${t} ronde ${round}`}
                />
                <button
                  type="button"
                  onClick={() => bump(t, 1)}
                  className="btn btn-green h-14 w-14 shrink-0 px-0"
                  aria-label={`1 punt erbij voor ${t}`}
                >
                  <Plus size={22} strokeWidth={3} />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border-2 border-line bg-red-soft px-3 py-2 text-sm font-bold">
          {error}
        </p>
      )}

      <ConflictNotice
        engine={engine}
        label={(key) => {
          const { who, round: r } = splitKey(key);
          return `${who} in ronde ${r}`;
        }}
        who={(id) => (id ? (people[id] ?? "De co-host") : "De co-host")}
      />
      {engine.closed && (
        <p role="alert" className="mt-4 rounded-xl border-2 border-line bg-yellow-soft px-3 py-2 text-sm font-bold">
          Dit potje is intussen al afgerond.{" "}
          <button type="button" className="underline" onClick={() => router.refresh()}>
            Bekijk de uitslag
          </button>
        </p>
      )}
      <button type="button" onClick={() => setEditingTeams(true)} className="btn btn-secondary btn-sm mt-6 w-full">
        Teams aanpassen
      </button>
      <p className="mt-2 text-center text-xs text-muted">
        Elke score wordt meteen op dit apparaat bewaard en daarna naar de server gestuurd. Iedereen in het winnende team krijgt de punten van de 1e plek.
      </p>
      <ActionBar top={<SyncStatus engine={engine} />}>
        <Link href="/live" className="btn btn-secondary shrink-0 px-4">
          ← Avond
        </Link>
        <button type="button" onClick={finish} disabled={finishing} className="btn btn-primary flex-1 py-4 text-lg">
          {finishing ? "Afronden…" : "🏁 Afronden"}
        </button>
      </ActionBar>
    </div>
  );
}

function PlayerChip({ p, on, onClick }: { p: Player; on: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`team-player ${on ? "is-on" : ""}`}>
      <Avatar name={p.username} color={p.avatar_color} url={p.avatar_url} emoji={p.avatar_emoji} pixel={p.avatar_pixel} frame={p.avatar_frame} size="xs" />
      <span className="max-w-[88px] truncate">{p.username}</span>
    </button>
  );
}
