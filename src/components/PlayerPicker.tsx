"use client";

import { useState } from "react";
import { Avatar } from "./Avatar";

type P = {
  id: string;
  username: string;
  avatar_color: string;
  avatar_url?: string | null;
  avatar_emoji?: string | null;
  avatar_pixel?: unknown;
  avatar_frame?: string | null;
  underdog?: boolean;
};

/**
 * Spelers voor een nieuw potje, met snelknoppen: Iedereen, Niemand, Zelfde als vorig potje.
 * Standaard: de spelers van het vorige potje (of iedereen bij het eerste potje).
 */
export function PlayerPicker({ players, lastIds }: { players: P[]; lastIds: string[] }) {
  const all = players.map((p) => p.id);
  const last = lastIds.filter((id) => all.includes(id));
  const [on, setOn] = useState<Set<string>>(() => new Set(last.length >= 2 ? last : all));
  const toggle = (id: string) => {
    const n = new Set(on);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setOn(n);
  };
  const same = (ids: string[]) => ids.length === on.size && ids.every((id) => on.has(id));
  const quick: [string, string[]][] = [
    ["Iedereen", all],
    ["Niemand", []],
    ...(last.length >= 2 ? ([["Zelfde als vorig potje", last]] as [string, string[]][]) : []),
  ];
  return (
    <fieldset>
      <legend className="label flex w-full items-center justify-between">
        <span>Spelers</span>
        <span className="pixel text-[10px] text-muted">{on.size} GEKOZEN</span>
      </legend>
      <div className="mb-2.5 flex flex-wrap gap-1.5">
        {quick.map(([label, ids]) => (
          <button
            key={label}
            type="button"
            onClick={() => setOn(new Set(ids))}
            aria-pressed={same(ids)}
            className={`news-filter px-3 py-1.5 text-xs ${same(ids) ? "is-on" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {players.map((p) => (
          <label
            key={p.id}
            className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-line bg-paper px-2 py-2 has-[:checked]:bg-green-soft"
          >
            <input type="checkbox" name="players" value={p.id} checked={on.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[#22e07a]" />
            <Avatar name={p.username} color={p.avatar_color} url={p.avatar_url} emoji={p.avatar_emoji} pixel={p.avatar_pixel} frame={p.avatar_frame} size="xs" />
            <span className="truncate text-sm font-bold">{p.username}</span>
            {p.underdog && (
              <span className="ml-auto shrink-0 text-sm" title="Underdog">
                🐺
              </span>
            )}
          </label>
        ))}
      </div>
      {on.size === 1 && <p className="mt-2 text-xs font-bold text-red">Kies minimaal 2 spelers.</p>}
    </fieldset>
  );
}
