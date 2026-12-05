"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { appendToProgram } from "@/lib/program";
import { dateNl, pushLater } from "@/lib/push";
import { isHistoricMatch } from "@/lib/history";

function str(fd: FormData, key: string) {
  return String(fd.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?fout=${encodeURIComponent(message)}`);
}

type DBClient = Awaited<ReturnType<typeof createClient>>;

/** Hoort dit potje bij een afgesloten seizoen (en niet bij een oefenavond)? */
async function historicInfo(supabase: DBClient, matchId: string) {
  const { data } = await supabase
    .from("matches")
    .select("finished_at, original_finished_at, game_nights(is_practice)")
    .eq("id", matchId)
    .maybeSingle();
  if (!data) return null;
  const practice = !!(data as { game_nights?: { is_practice?: boolean } | null }).game_nights?.is_practice;
  return { historic: !practice && isHistoricMatch(data) };
}

/**
 * 📜 Wijziging in een afgesloten seizoen: alleen met de getypte bevestiging, en dan eerst
 * tijdelijke toestemming bij de database vragen (die weigert het anders).
 */
async function confirmHistory(supabase: DBClient, fd: FormData, word: string, target: string, kind: "night" | "match", back: string) {
  if (str(fd, "bevestiging").toUpperCase() !== word) {
    fail(back, `Typ ${word} om deze correctie in een afgesloten seizoen te bevestigen.`);
  }
  const { error } = await supabase.rpc("allow_history_change", { p_target: target, p_kind: kind });
  if (error) fail(back, "Alleen de host of co-host kan een afgesloten seizoen corrigeren.");
}

/** Gegevens voor een melding: titel, datum, host(s), wie er komen en hoe ik heet. */
async function pushInfo(supabase: DBClient, nightId: string, me: string) {
  const [{ data: night }, { data: people }, { data: profile }] = await Promise.all([
    supabase.from("game_nights").select("title, starts_at, host_id, cohost_id, is_practice").eq("id", nightId).maybeSingle(),
    supabase.from("participants").select("user_id, status").eq("night_id", nightId),
    supabase.from("profiles").select("username").eq("id", me).maybeSingle(),
  ]);
  return {
    title: night?.title ?? "Gamenight",
    startsAt: night?.starts_at as string | undefined,
    hosts: [night?.host_id, night?.cohost_id].filter(Boolean) as string[],
    people: (people ?? []).map((p) => p.user_id as string),
    name: profile?.username ?? "Iemand",
    /** Oefenavond: geen meldingen */
    practice: !!night?.is_practice,
  };
}

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

/* ---------- Avond plannen / wijzigen ---------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseProgram(fd: FormData, back: string) {
  const vote_mode = str(fd, "vote_mode") === "fixed" ? "fixed" : "vote";
  const game_ids = [...new Set(fd.getAll("game_ids").map(String).filter((g) => UUID.test(g)))];
  if (vote_mode === "fixed" && game_ids.length === 0) fail(back, "Kies minimaal één game voor de avond.");
  return { vote_mode, game_ids: vote_mode === "fixed" ? game_ids : [] };
}

/** 🏆 Wordt de Smash op deze avond de Championship Cup? Alleen als Smash Bros (mogelijk) op het programma staat. */
async function smashCupFlag(supabase: DBClient, fd: FormData, program: { vote_mode: string; game_ids: string[] }) {
  if (str(fd, "smash_type") !== "cup") return false;
  const { data } = await supabase.from("games").select("id").ilike("name", "%smash%");
  const ids = (data ?? []).map((g) => g.id as string);
  if (!ids.length) return false;
  return program.vote_mode === "vote" || program.game_ids.some((g) => ids.includes(g));
}

export async function createNight(formData: FormData) {
  const { supabase, user } = await requireUser();
  const title = str(formData, "title") || "Gamenight";
  const hostId = str(formData, "host_id") || user.id;
  const poll = str(formData, "date_mode") === "poll";
  const options = poll
    ? [...new Set(formData.getAll("date_options").map(String).filter((d) => !Number.isNaN(Date.parse(d))))]
        .map((d) => new Date(d).toISOString())
        .sort()
    : [];
  if (poll && (options.length < 2 || options.length > 5))
    fail("/agenda/nieuw", "Geef 2 tot 5 verschillende datums voor de datumprikker.");
  const startsAt = poll ? options[0] : str(formData, "starts_at");
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) fail("/agenda/nieuw", "Kies een datum en tijd.");
  const program = parseProgram(formData, "/agenda/nieuw");
  const smashCup = await smashCupFlag(supabase, formData, program);

  const { data, error } = await supabase
    .from("game_nights")
    .insert({
      title,
      starts_at: new Date(startsAt).toISOString(),
      location: str(formData, "location") || null,
      notes: str(formData, "notes") || null,
      host_id: hostId,
      created_by: user.id,
      date_poll: poll,
      smash_cup: smashCup,
      ...program,
    })
    .select("id")
    .single();
  if (error || !data) fail("/agenda/nieuw", "Opslaan lukte niet. Probeer het opnieuw.");
  if (poll) {
    const { error: optErr } = await supabase
      .from("date_options")
      .insert(options.map((starts_at) => ({ night_id: data.id, starts_at })));
    if (optErr) fail(`/agenda/${data.id}`, "De datumopties opslaan lukte niet.");
  }

  // Planner doet zelf ook mee (als hij niet de host is)
  if (hostId !== user.id) {
    await supabase.from("participants").insert({ night_id: data.id, user_id: user.id, status: "pending" });
  }
  const info = await pushInfo(supabase, data.id, user.id);
  if (!info.practice) pushLater(
    null,
    {
      title: `🎮 Nieuwe gamenight: ${title}`,
      body: poll
        ? `${info.name} plant een avond. Geef aan wanneer je kunt!`
        : `${info.name} plant ${dateNl(startsAt)}. Doe je mee?`,
      url: `/agenda/${data.id}`,
      tag: `avond-${data.id}`,
    },
    user.id,
  );
  revalidatePath("/", "layout");
  redirect(`/agenda/${data.id}`);
}

export async function updateNight(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const startsAt = str(formData, "starts_at");
  const back = `/agenda/${id}/bewerken`;
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) fail(back, "Kies een datum en tijd.");
  const program = parseProgram(formData, back);
  const smashCup = await smashCupFlag(supabase, formData, program);
  const { data: saved, error } = await supabase
    .from("game_nights")
    .update({
      title: str(formData, "title") || "Gamenight",
      starts_at: new Date(startsAt).toISOString(),
      location: str(formData, "location") || null,
      notes: str(formData, "notes") || null,
      host_id: str(formData, "host_id"),
      cohost_id: (() => {
        const c = str(formData, "cohost_id");
        return c && c !== str(formData, "host_id") ? c : null;
      })(),
      ...(program.vote_mode === "vote" ? { vote_mode: "vote" } : program),
      smash_cup: smashCup,
    })
    .eq("id", id)
    .select("id");
  if (error || !saved?.length) fail(back, "Wijzigen lukte niet.");
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}?ok=${encodeURIComponent("Avond bijgewerkt")}`);
}

export async function setNightStatus(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const status = str(formData, "status");
  if (!["planned", "live", "finished", "cancelled"].includes(status)) return;
  // Afronden gaat via de database: die zet de status én maakt de recap voor het nieuws.
  const { error } =
    status === "finished"
      ? await supabase.rpc("finish_night", { p_night: id })
      : await supabase.from("game_nights").update({ status }).eq("id", id);
  if (error) fail(`/agenda/${id}/host`, "Status wijzigen lukte niet.");
  if (status !== "planned") {
    const info = await pushInfo(supabase, id, user.id);
    const msg =
      status === "live"
        ? { title: `🎮 ${info.title} is begonnen!`, body: "Kijk live mee met de scores.", url: `/agenda/${id}` }
        : status === "finished"
          ? { title: `🏆 Podium: ${info.title}`, body: "De avond zit erop. Bekijk de Podium Ceremony!", url: `/agenda/${id}/podium` }
          : { title: `❌ ${info.title} gaat niet door`, body: `${info.name} heeft de avond afgelast.`, url: `/agenda/${id}` };
    if (!info.practice) pushLater(info.people, { ...msg, tag: `avond-${id}` }, user.id);
  }
  revalidatePath("/", "layout");
  // Pas na succesvol afsluiten (anders is fail() hierboven al gestopt): de Podium Ceremony
  if (status === "finished") redirect(`/agenda/${id}/podium?auto=1`);
}

export async function deleteNight(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const back = `/agenda/${id}/bewerken`;
  const [{ data: night }, { data: matches }] = await Promise.all([
    supabase.from("game_nights").select("is_practice").eq("id", id).maybeSingle(),
    supabase.from("matches").select("finished_at, original_finished_at").eq("night_id", id),
  ]);
  if (!night?.is_practice && (matches ?? []).some((m) => isHistoricMatch(m))) {
    await confirmHistory(supabase, formData, "VERWIJDER", id, "night", back);
  }
  const { error } = await supabase.from("game_nights").delete().eq("id", id);
  if (error) fail(back, error.message.includes("HISTORISCH") ? "Bevestig eerst de waarschuwing over het afgesloten seizoen." : "Verwijderen lukte niet.");
  revalidatePath("/", "layout");
  redirect("/agenda");
}

/* ---------- Deelnemen & stemmen ---------- */

export async function joinNight(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const { error } = await supabase
    .from("participants")
    .insert({ night_id: id, user_id: user.id, status: "pending" });
  if (error && !error.message.includes("duplicate")) fail(`/agenda/${id}`, "Aanmelden lukte niet.");
  if (!error) {
    const info = await pushInfo(supabase, id, user.id);
    if (!info.practice) pushLater(
      info.hosts,
      { title: `✋ ${info.name} wil meedoen`, body: `Aan ${info.title}. Bevestig je hem?`, url: `/agenda/${id}/host` },
      user.id,
    );
  }
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/");
}

export async function leaveNight(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  // 📅 Afmelding bewaren (voor de aanwezigheid), daarna de aanmelding weghalen zoals altijd
  await supabase.from("night_declines").upsert({ night_id: id, user_id: user.id }, { onConflict: "night_id,user_id", ignoreDuplicates: true });
  await supabase.from("participants").delete().eq("night_id", id).eq("user_id", user.id);
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/");
}

/** "Kan niet": afmelden zonder dat je je eerst had aangemeld. */
export async function declineNight(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const { error } = await supabase
    .from("night_declines")
    .upsert({ night_id: id, user_id: user.id }, { onConflict: "night_id,user_id", ignoreDuplicates: true });
  if (error) fail(`/agenda/${id}`, "Afmelden lukte niet.");
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/agenda");
}

/** Host/co-host: iemand was er wel (of toch niet) zonder mee te spelen. */
export async function setAttendance(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const userId = str(formData, "user_id");
  const present = str(formData, "present") === "1";
  const { error } = await supabase.rpc("set_attendance", { p_night: id, p_user: userId, p_present: present });
  if (error) fail(`/agenda/${id}/host`, error.message);
  revalidatePath(`/agenda/${id}`, "layout");
  revalidatePath("/agenda");
}

export async function castVote(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const gameId = str(formData, "game_id");
  if (str(formData, "voted") === "1") {
    await supabase.from("votes").delete().eq("night_id", id).eq("user_id", user.id).eq("game_id", gameId);
  } else {
    const { error } = await supabase.from("votes").insert({ night_id: id, user_id: user.id, game_id: gameId });
    if (error && !error.message.includes("duplicate"))
      fail(`/agenda/${id}`, "Stemmen kan alleen zolang de avond nog gepland is.");
  }
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/");
}

/* ---------- Host: co-host & overnemen ---------- */

export async function setCohost(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const userId = str(formData, "user_id");
  const { error } = await supabase.from("game_nights").update({ cohost_id: userId || null }).eq("id", id);
  if (error) fail(`/agenda/${id}/host`, "Co-host instellen lukte niet.");
  revalidatePath(`/agenda/${id}`, "layout");
}

export async function takeOverHost(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const before = await pushInfo(supabase, id, user.id);
  const { error } = await supabase.rpc("take_over_host", { p_night: id });
  if (error) fail(`/agenda/${id}`, error.message);
  if (!before.practice) pushLater(
    before.hosts,
    { title: `🎮 ${before.name} is nu host`, body: `Van ${before.title}. Jij bent co-host.`, url: `/agenda/${id}` },
    user.id,
  );
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/host?ok=${encodeURIComponent("Jij bent nu de host")}`);
}

/* ---------- Host: deelnemers ---------- */

export async function confirmParticipant(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const userId = str(formData, "user_id");
  const { data: done } = await supabase
    .from("participants")
    .update({ status: "confirmed" })
    .eq("night_id", id)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("user_id");
  if (done?.length) {
    const info = await pushInfo(supabase, id, user.id);
    if (!info.practice) pushLater([userId], { title: "✅ Je bent erbij!", body: `${info.name} heeft je bevestigd voor ${info.title}.`, url: `/agenda/${id}` }, user.id);
  }
  revalidatePath(`/agenda/${id}`, "layout");
}

export async function confirmAll(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const { data: done } = await supabase
    .from("participants")
    .update({ status: "confirmed" })
    .eq("night_id", id)
    .eq("status", "pending")
    .select("user_id");
  if (done?.length) {
    const info = await pushInfo(supabase, id, user.id);
    if (!info.practice) pushLater(
      done.map((d) => d.user_id as string),
      { title: "✅ Je bent erbij!", body: `${info.name} heeft je bevestigd voor ${info.title}.`, url: `/agenda/${id}` },
      user.id,
    );
  }
  revalidatePath(`/agenda/${id}`, "layout");
}

export async function removeParticipant(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const userId = str(formData, "user_id");
  await supabase.from("participants").delete().eq("night_id", id).eq("user_id", userId);
  revalidatePath(`/agenda/${id}`, "layout");
}

export async function addParticipant(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const userId = str(formData, "user_id");
  if (!userId) return;
  await supabase
    .from("participants")
    .upsert({ night_id: id, user_id: userId, status: "confirmed" }, { onConflict: "night_id,user_id" });
  const info = await pushInfo(supabase, id, user.id);
  if (!info.practice) pushLater([userId], { title: "✅ Je bent erbij!", body: `${info.name} heeft je toegevoegd aan ${info.title}.`, url: `/agenda/${id}` }, user.id);
  revalidatePath(`/agenda/${id}`, "layout");
}

/* ---------- Host: potjes ---------- */

export async function startMatch(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const gameId = str(formData, "game_id");
  const leader = str(formData, "leader");
  // Een spelleider speelt zelf niet mee
  const players = formData
    .getAll("players")
    .map(String)
    .filter((p) => p && p !== leader);
  const back = `/agenda/${id}/host`;
  if (!gameId) fail(back, "Kies een game.");
  if (players.length < 2) fail(back, "Kies minimaal 2 spelers.");

  const { data: match, error } = await supabase
    .from("matches")
    .insert({ night_id: id, game_id: gameId })
    .select("id")
    .single();
  if (error || !match) fail(back, "Alleen de host kan een potje starten.");

  const { error: pErr } = await supabase
    .from("match_players")
    .insert(players.map((u) => ({ match_id: match.id, user_id: u })));
  if (pErr) {
    await supabase.from("matches").delete().eq("id", match.id);
    fail(back, "Spelers toevoegen lukte niet.");
  }
  if (UUID.test(leader)) await supabase.rpc("set_match_leader", { p_match: match.id, p_user: leader });

  // Avond automatisch op 'live' zetten, en een game die nog niet bij de avond hoorde komt erbij
  const { data: wentLive } = await supabase
    .from("game_nights")
    .update({ status: "live" })
    .eq("id", id)
    .eq("status", "planned")
    .select("id");
  await appendToProgram(supabase, id, gameId);
  if (wentLive?.length) {
    const info = await pushInfo(supabase, id, user.id);
    if (!info.practice) pushLater(info.people, { title: `🎮 ${info.title} is begonnen!`, body: "Kijk live mee met de scores.", url: `/agenda/${id}`, tag: `avond-${id}` }, user.id);
  }

  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/host/potje/${match.id}`);
}

/**
 * Quick Rematch: hetzelfde spel met dezelfde spelers opnieuw starten.
 * Bij teamspellen blijven de teams staan (de host kan ze nog wisselen); bij geheime rollen
 * worden de rollen pas na afloop gekozen, dus die nemen we niet mee.
 * Tikken host en co-host tegelijk, dan komt er maar één nieuw potje.
 */
export async function rematch(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const matchId = str(formData, "match_id");
  const back = `/agenda/${id}/host/potje/${matchId}`;

  const [{ data: old }, { data: oldPlayers }] = await Promise.all([
    supabase.from("matches").select("id, night_id, game_id, status, finished_at").eq("id", matchId).maybeSingle(),
    supabase.from("match_players").select("user_id, team").eq("match_id", matchId),
  ]);
  if (!old || old.night_id !== id) fail(`/agenda/${id}/host`, "Dat potje bestaat niet meer.");
  const players = (oldPlayers ?? []) as { user_id: string; team: string | null }[];
  if (players.length < 2) fail(back, "Er waren te weinig spelers voor een rematch.");

  const { data: game } = await supabase.from("games").select("game_type, is_team").eq("id", old.game_id).maybeSingle();
  const keepTeams = (game?.game_type ?? (game?.is_team ? "roles" : "solo")) === "teams";

  // Al een rematch gestart (bijv. door de co-host)? Dan gaan we daarheen.
  const { data: live } = await supabase
    .from("matches")
    .select("id, created_at")
    .eq("night_id", id)
    .eq("game_id", old.game_id)
    .eq("status", "live")
    .gte("created_at", old.finished_at ?? new Date(0).toISOString())
    .order("created_at", { ascending: false });
  const wanted = new Set(players.map((p) => p.user_id));
  for (const m of live ?? []) {
    const { data: mp } = await supabase.from("match_players").select("user_id").eq("match_id", m.id);
    const ids = (mp ?? []).map((x) => x.user_id as string);
    if (ids.length === wanted.size && ids.every((u) => wanted.has(u))) redirect(`/agenda/${id}/host/potje/${m.id}`);
  }

  const { data: match, error } = await supabase
    .from("matches")
    .insert({ night_id: id, game_id: old.game_id })
    .select("id")
    .single();
  if (error || !match) fail(back, "Alleen de host kan een rematch starten.");

  const { error: pErr } = await supabase
    .from("match_players")
    .insert(players.map((p) => ({ match_id: match.id, user_id: p.user_id, team: keepTeams ? p.team : null })));
  if (pErr) {
    await supabase.from("matches").delete().eq("id", match.id);
    fail(back, "Rematch starten lukte niet. Probeer het opnieuw.");
  }

  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/host/potje/${match.id}?ok=${encodeURIComponent("🔁 Rematch! Zelfde spel, zelfde spelers.")}`);
}

export async function deleteMatch(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const matchId = str(formData, "match_id");
  const back = `/agenda/${id}/host/potje/${matchId}`;
  const match = await historicInfo(supabase, matchId);
  if (match?.historic) await confirmHistory(supabase, formData, "VERWIJDER", matchId, "match", back);
  const { error } = await supabase.from("matches").delete().eq("id", matchId);
  if (error) fail(back, "Weggooien lukte niet.");
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/host`);
}

export async function reopenMatch(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const matchId = str(formData, "match_id");
  const back = `/agenda/${id}/host/potje/${matchId}`;
  const match = await historicInfo(supabase, matchId);
  if (match?.historic) await confirmHistory(supabase, formData, "CORRECTIE", matchId, "match", back);
  const { error } = await supabase.rpc("reopen_match", { p_match_id: matchId });
  if (error) fail(back, error.message.includes("HISTORISCH") ? "Bevestig eerst de waarschuwing over het afgesloten seizoen." : error.message);
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/host/potje/${matchId}`);
}

/* ---------- Datumprikker ---------- */

export async function toggleDateVote(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const option = str(formData, "option_id");
  const { error } = str(formData, "voted")
    ? await supabase.from("date_votes").delete().eq("option_id", option).eq("user_id", user.id)
    : await supabase.from("date_votes").insert({ option_id: option, user_id: user.id });
  if (error && !error.message.includes("duplicate")) fail(`/agenda/${id}`, "Dat lukte niet. Is de datum al gekozen?");
  revalidatePath(`/agenda/${id}`);
}

export async function pickDate(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const option = str(formData, "option_id");
  const { data: opt } = await supabase
    .from("date_options")
    .select("starts_at")
    .eq("id", option)
    .eq("night_id", id)
    .maybeSingle();
  if (!opt) fail(`/agenda/${id}`, "Die datum bestaat niet (meer).");
  const { data, error } = await supabase
    .from("game_nights")
    .update({ starts_at: opt.starts_at, date_poll: false })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) fail(`/agenda/${id}`, "Alleen de host of co-host kan de datum kiezen.");
  const info = await pushInfo(supabase, id, user.id);
  if (!info.practice) pushLater(
    null,
    { title: `📅 Datum geprikt: ${info.title}`, body: `Het wordt ${dateNl(opt.starts_at)}.`, url: `/agenda/${id}`, tag: `avond-${id}` },
    user.id,
  );
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}?ok=${encodeURIComponent("Datum gekozen! 📅")}`);
}

/* ---------- Game toevoegen tijdens de avond ---------- */

export async function addGameToNight(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const gameId = str(formData, "game_id");
  const back = `/agenda/${id}/host`;
  if (!UUID.test(gameId)) fail(back, "Kies een game.");
  const ok = await appendToProgram(supabase, id, gameId);
  if (!ok) fail(back, "Toevoegen lukte niet.");
  revalidatePath("/", "layout");
  redirect(`${back}?game=${gameId}&ok=${encodeURIComponent("Game toegevoegd aan de avond!")}#potje`);
}

/* ---------- Oefenavond ---------- */

/** Start meteen een oefenavond: alle games, iedereen erbij (zonder meldingen), telt nergens voor mee. */
export async function createPracticeNight() {
  const { supabase, user } = await requireUser();
  const [{ data: games }, { data: people }] = await Promise.all([
    supabase.from("games").select("id").order("name"),
    supabase.from("profiles").select("id"),
  ]);
  const { data, error } = await supabase
    .from("game_nights")
    .insert({
      title: "Oefenavond",
      starts_at: new Date().toISOString(),
      host_id: user.id,
      created_by: user.id,
      is_practice: true,
      vote_mode: "fixed",
      game_ids: (games ?? []).map((g) => g.id),
      notes: "Oefenavond: probeer alles uit. Telt niet mee voor ranking, XP of nieuws.",
    })
    .select("id")
    .single();
  if (error || !data) fail("/agenda", "De oefenavond starten lukte niet.");
  const others = (people ?? []).map((p) => p.id as string).filter((id) => id !== user.id);
  if (others.length) {
    await supabase
      .from("participants")
      .upsert(others.map((u) => ({ night_id: data.id, user_id: u, status: "confirmed" })), { onConflict: "night_id,user_id" });
  }
  await supabase.from("game_nights").update({ status: "live" }).eq("id", data.id);
  revalidatePath("/", "layout");
  redirect(`/agenda/${data.id}/host?ok=${encodeURIComponent("Oefenavond gestart! Niks telt mee, dus probeer gerust alles.")}`);
}

/** Oefenavond weggooien (met alle potjes). Alleen voor oefenavonden. */
export async function deletePracticeNight(formData: FormData) {
  const { supabase } = await requireUser();
  const id = str(formData, "night_id");
  const { data: night } = await supabase.from("game_nights").select("is_practice").eq("id", id).maybeSingle();
  if (!night?.is_practice) fail(`/agenda/${id}/host`, "Alleen een oefenavond kan zo worden weggegooid.");
  const { error } = await supabase.from("game_nights").delete().eq("id", id);
  if (error) fail(`/agenda/${id}/host`, "Weggooien lukte niet.");
  revalidatePath("/", "layout");
  redirect(`/agenda?ok=${encodeURIComponent("Oefenavond weggegooid 🧹")}`);
}

/**
 * 🏆 Host/co-host bevestigt de winnaar van de Smash Bros Championship Cup.
 * De database controleert alles (host, Cup-avond, bezig/afgelopen, Smash-potje af, winnaar deed mee)
 * en voorkomt dubbele registraties. Punten en XP veranderen niet.
 */
export async function confirmSmashCup(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = str(formData, "night_id");
  const winner = str(formData, "winner_id");
  const back = `/agenda/${id}`;
  if (!UUID.test(id) || !UUID.test(winner)) fail(back, "Kies de winnaar van de Cup.");
  const { data, error } = await supabase.rpc("confirm_smash_cup", { p_night: id, p_winner: winner });
  if (error) fail(back, error.message?.replace(/^.*?: /, "") || "Bevestigen lukte niet.");
  const res = (data ?? {}) as { changed?: boolean; defended?: boolean };
  if (res.changed) {
    const info = await pushInfo(supabase, id, user.id);
    const { data: w } = await supabase.from("profiles").select("username").eq("id", winner).maybeSingle();
    if (!info.practice)
      pushLater(
        null,
        {
          title: res.defended ? "👑 THE KING REMAINS!" : "🏆 A NEW SMASH CHAMPION IS CROWNED!",
          body: res.defended ? `${w?.username ?? "De kampioen"} verdedigt de Smash Cup!` : `${w?.username ?? "Iemand"} wint de Smash Bros Championship Cup!`,
          url: `/agenda/${id}/cup`,
          tag: `cup-${id}`,
        },
        user.id,
      );
  }
  revalidatePath("/", "layout");
  redirect(`/agenda/${id}/cup?auto=1`);
}

/** 🎙️ Spelleider van een potje zetten of weghalen (ook achteraf). Krijgt standaard 4 punten, speelt zelf niet mee. */
export async function setMatchLeader(formData: FormData) {
  const { supabase } = await requireUser();
  const nightId = str(formData, "night_id");
  const matchId = str(formData, "match_id");
  const leader = str(formData, "leader");
  const back = `/agenda/${nightId}/host/potje/${matchId}`;
  if (!UUID.test(matchId)) fail(back, "Potje niet gevonden.");
  const { error } = await supabase.rpc("set_match_leader", { p_match: matchId, p_user: UUID.test(leader) ? leader : null });
  if (error) fail(back, error.message?.replace(/^.*?: /, "") || "Opslaan lukte niet.");
  revalidatePath("/", "layout");
  redirect(`${back}?ok=${encodeURIComponent(UUID.test(leader) ? "Spelleider opgeslagen 🎙️" : "Spelleider weggehaald")}`);
}
