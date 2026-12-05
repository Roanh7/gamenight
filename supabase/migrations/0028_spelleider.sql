-- 🎙️ Spelleider: leidt een potje (bijv. Wolven) maar speelt zelf niet mee, en krijgt standaard 4 competitiepunten.
--  * public.match_leaders: wie bij welk potje spelleider was (nooit tegelijk speler in hetzelfde potje).
--  * Bij afronden krijgt de spelleider een uitslagregel: plek 0 (= spelleider), total 0, punten uit
--    app_settings.leader_points (standaard 4), geen winnaar. Heropenen + opnieuw afronden doet dit opnieuw.
--  * set_match_leader: host/co-host zet of wist de spelleider, ook achteraf bij een afgerond potje.

create table if not exists public.match_leaders (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (match_id, user_id)
);
alter table public.match_leaders enable row level security;
create policy "leden lezen" on public.match_leaders for select to authenticated using (true);
grant select on public.match_leaders to authenticated;

insert into public.app_settings (key, value) values ('leader_points', '4') on conflict (key) do nothing;

create or replace function private.leader_points()
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(value, '')::int from public.app_settings where key = 'leader_points'), 4);
$$;

-- Bij afronden: uitslagregel voor de spelleider(s)
create or replace function private.leader_results()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'finished' and old.status is distinct from 'finished' then
    insert into public.match_results (match_id, user_id, game_id, total, placement, league_points, is_winner)
    select new.id, l.user_id, new.game_id, 0, 0, private.leader_points(), false
      from public.match_leaders l
     where l.match_id = new.id
       and not exists (select 1 from public.match_players mp where mp.match_id = new.id and mp.user_id = l.user_id)
    on conflict (match_id, user_id) do nothing;
  end if;
  return null;
end;
$$;
-- naam begint met 'matches_leader' zodat hij vóór matches_refresh_recap draait (recap telt de punten dan mee)
create or replace trigger matches_leader_points after update of status on public.matches
  for each row execute function private.leader_results();

-- Host/co-host: spelleider zetten (p_user) of weghalen (p_user = null)
create or replace function public.set_match_leader(p_match uuid, p_user uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_match public.matches%rowtype;
  v_night public.game_nights%rowtype;
begin
  select * into v_match from public.matches where id = p_match;
  if v_match.id is null then raise exception 'Potje niet gevonden'; end if;
  if not public.is_night_host(v_match.night_id) then raise exception 'Alleen de host kan de spelleider kiezen'; end if;
  if p_user is not null and exists (select 1 from public.match_players where match_id = p_match and user_id = p_user) then
    raise exception 'Een spelleider speelt zelf niet mee in dit potje';
  end if;
  if p_user is not null and not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'Speler niet gevonden';
  end if;

  -- Oude spelleider(s) eraf, ook hun punten bij een afgerond potje
  delete from public.match_results r
   using public.match_leaders l
   where l.match_id = p_match and r.match_id = p_match and r.user_id = l.user_id and r.placement = 0;
  delete from public.match_leaders where match_id = p_match;

  if p_user is not null then
    insert into public.match_leaders (match_id, user_id) values (p_match, p_user);
    if v_match.status = 'finished' then
      insert into public.match_results (match_id, user_id, game_id, total, placement, league_points, is_winner)
      values (p_match, p_user, v_match.game_id, 0, 0, private.leader_points(), false)
      on conflict (match_id, user_id) do nothing;
    end if;
  end if;

  -- Afgeronde avond: recap opnieuw uitrekenen
  select * into v_night from public.game_nights where id = v_match.night_id;
  if v_match.status = 'finished' and v_night.status = 'finished' then
    perform public.finish_night(v_night.id);
  end if;
end;
$$;
grant execute on function public.set_match_leader(uuid, uuid) to authenticated;
