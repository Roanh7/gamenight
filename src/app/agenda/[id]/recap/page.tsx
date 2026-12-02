import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { createClient, getMe } from "@/lib/supabase/server";
import { getGames, getNight, getProfiles } from "@/lib/data";
import { computeRecap } from "@/lib/recap";
import { formatDateLong } from "@/lib/format";
import { NightRecap } from "@/components/NightRecap";
import { MatchResults } from "@/components/MatchResults";
import { PageHeader, SectionTitle } from "@/components/ui";

export const metadata: Metadata = { title: "Recap" };

/** 📊 Volledige recap van een afgelopen avond: hele stand, prijsjes en alle potjes (inklapbaar). */
export default async function RecapPage(props: PageProps<"/agenda/[id]/recap">) {
  const { id } = await props.params;
  const me = await getMe();
  const supabase = await createClient();
  const [data, profiles, games] = await Promise.all([getNight(supabase, id), getProfiles(supabase), getGames(supabase)]);
  if (!data || !me) notFound();
  const { night, matches, results, teams } = data;
  const recap = night.status === "finished" ? computeRecap(matches, results) : null;
  if (!recap) redirect(`/agenda/${id}`);
  const isHost = night.host_id === me.user.id || night.cohost_id === me.user.id;
  const done = matches.filter((m) => m.status === "finished");

  return (
    <div>
      <PageHeader back={`/agenda/${id}`} kicker="🏁 RECAP" title={night.title} />
      <p className="-mt-2 mb-4 text-sm font-medium text-muted">{formatDateLong(night.starts_at)}</p>
      <NightRecap recap={recap} profiles={profiles.byId} nightId={night.id} title={night.title} variant="full" />
      <SectionTitle>Potjes ({done.length})</SectionTitle>
      <p className="-mt-1 mb-2.5 text-xs font-medium text-muted">Tik op een potje voor de hele uitslag.</p>
      <div className="grid gap-2">
        {done.map((m) => (
          <MatchResults
            key={m.id}
            match={m}
            game={games.byId.get(m.game_id)}
            results={results.filter((r) => r.match_id === m.id)}
            profiles={profiles.byId}
            href={isHost ? `/agenda/${night.id}/host/potje/${m.id}` : undefined}
            teams={teams.get(m.id)}
            collapsible
          />
        ))}
      </div>
    </div>
  );
}
