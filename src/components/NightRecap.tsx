import type { Profile } from "@/lib/types";
import type { Recap } from "@/lib/recap";
import { Avatar } from "./Avatar";
import Link from "next/link";
import { RecapShare } from "./RecapShare";

const MEDALS = ["🥇", "🥈", "🥉"];

/**
 * Samenvatting van een afgelopen avond: MVP, stand en prijsjes.
 * "compact" (avondpagina): MVP, top 3 en een knop naar de volledige recap.
 * "full" (/agenda/[id]/recap): ook de hele stand.
 */
export function NightRecap({
  recap,
  profiles,
  nightId,
  title,
  variant = "compact",
}: {
  recap: Recap;
  profiles: Map<string, Profile>;
  nightId: string;
  title: string;
  variant?: "compact" | "full";
}) {
  const p = (uid: string | null | undefined) => (uid ? profiles.get(uid) : undefined);
  const mvp = p(recap.mvp);
  const mvpRow = recap.rows.find((r) => r.user_id === recap.mvp);
  const wins = p(recap.mostWins?.user_id);
  const unlucky = p(recap.unlucky?.user_id);

  return (
    <section id="recap" className="card mt-4 scroll-mt-20 overflow-hidden">
      <div className="hub-panel-head">
        <h2 className="panel-title">
          <span className="panel-ico" aria-hidden>
            🏁
          </span>
          <span className="panel-title-text">RECAP</span>
        </h2>
        <span className="text-xs font-bold text-muted">
          {recap.matches} {recap.matches === 1 ? "potje" : "potjes"}
        </span>
      </div>

      <div className="recap-mvp flex items-center gap-3 px-4 py-4">
        {mvp ? (
          <>
            <Avatar name={mvp.username} color={mvp.avatar_color} url={mvp.avatar_url} emoji={mvp.avatar_emoji} pixel={mvp.avatar_pixel} frame={mvp.avatar_frame} size="lg" crown />
            <div className="min-w-0">
              <p className="pixel text-[10px] text-muted">MVP VAN DE AVOND</p>
              <p className="truncate text-xl font-black">{mvp.username}</p>
              <p className="text-xs font-bold text-muted">
                {mvpRow?.points} punten · {mvpRow?.wins}x gewonnen
              </p>
            </div>
          </>
        ) : (
          <p className="font-black">🤝 Gedeelde eerste plek, geen MVP vanavond!</p>
        )}
      </div>

      {variant === "compact" ? (
        <TopThree rows={recap.rows} profiles={profiles} />
      ) : (
      <ol className="divide-y-2 divide-soft border-y-2 border-line">
        {recap.rows.map((r, i) => {
          const pr = p(r.user_id);
          if (!pr) return null;
          return (
            <li key={r.user_id} className="flex items-center gap-3 px-4 py-2">
              <span className="w-6 text-center text-sm font-black">{MEDALS[i] ?? i + 1}</span>
              <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size="sm" />
              <span className="min-w-0 flex-1 truncate font-black">{pr.username}</span>
              <span className="text-xs font-bold text-muted">{r.wins}🏆</span>
              <span className="pixel w-10 text-right text-xs">{r.points}</span>
            </li>
          );
        })}
      </ol>
      )}

      <div className="grid grid-cols-2 gap-2 p-3">
        <div className="rounded-xl border-2 border-line bg-green-soft px-3 py-2">
          <p className="text-xs font-bold">🏆 Meeste zeges</p>
          <p className="truncate font-black">{wins ? `${wins.username} (${recap.mostWins?.wins})` : "Gedeeld"}</p>
        </div>
        <div className="rounded-xl border-2 border-line bg-red-soft px-3 py-2">
          <p className="text-xs font-bold">🧂 Pechvogel</p>
          <p className="truncate font-black">
            {unlucky ? `${unlucky.username} (${recap.unlucky?.last}x laatst)` : "Niemand!"}
          </p>
        </div>
      </div>
      <div className="space-y-2 px-3 pb-3">
        {variant === "compact" && (
          <Link href={`/agenda/${nightId}/recap`} className="btn btn-primary w-full">
            📊 Volledige stand & alle potjes
          </Link>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Link href={`/agenda/${nightId}/podium`} className="btn btn-yellow btn-sm w-full">
            🏆 Podium
          </Link>
          <RecapShare nightId={nightId} title={title} small />
        </div>
      </div>
    </section>
  );
}

/** Mini-podium: 2e · 1e · 3e naast elkaar (gedeelde plekken volgen de volgorde van de stand) */
function TopThree({ rows, profiles }: { rows: Recap["rows"]; profiles: Map<string, Profile> }) {
  const top = rows.slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean);
  const height = (r: Recap["rows"][number]) => (r === top[0] ? "h-14" : r === top[1] ? "h-10" : "h-7");
  return (
    <div className="flex items-end justify-center gap-2 border-y-2 border-line px-3 pb-0 pt-3">
      {order.map((r) => {
        const pr = profiles.get(r.user_id);
        if (!pr) return null;
        const place = top.indexOf(r);
        return (
          <div key={r.user_id} className="flex w-[30%] min-w-0 flex-col items-center">
            <Avatar name={pr.username} color={pr.avatar_color} url={pr.avatar_url} emoji={pr.avatar_emoji} pixel={pr.avatar_pixel} frame={pr.avatar_frame} size={place === 0 ? "md" : "sm"} />
            <p className="mt-1 w-full truncate text-center text-sm font-black">{pr.username}</p>
            <p className="pixel text-[10px] text-muted">{r.points} PT</p>
            <div className={`mini-podium mt-1.5 w-full ${height(r)}`}>
              <span>{MEDALS[place]}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
