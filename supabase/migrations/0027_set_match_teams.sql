-- Teams van een potje in één keer opslaan (i.p.v. per speler een aparte update).
-- Alleen host/co-host, alleen voor een lopend potje, alleen spelers die in het potje zitten.
create or replace function public.set_match_teams(p_match uuid, p_teams jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_match public.matches%rowtype;
begin
  select * into v_match from public.matches where id = p_match;
  if v_match.id is null then raise exception 'Potje niet gevonden'; end if;
  if not public.is_night_host(v_match.night_id) then raise exception 'Alleen de host kan de teams verdelen'; end if;
  if v_match.status <> 'live' then raise exception 'Dit potje is al afgerond'; end if;
  if jsonb_typeof(p_teams) <> 'object' then raise exception 'Ongeldige teams'; end if;
  if exists (
    select 1 from jsonb_each_text(p_teams) t
     where t.value is null or length(trim(t.value)) = 0 or length(t.value) > 30
  ) then raise exception 'Ongeldige teamnaam'; end if;
  if (select count(distinct value) from jsonb_each_text(p_teams)) < 2 then
    raise exception 'Er zijn minimaal 2 teams nodig';
  end if;
  update public.match_players mp
     set team = trim(t.value)
    from jsonb_each_text(p_teams) t
   where mp.match_id = p_match and mp.user_id::text = t.key;
end;
$$;
grant execute on function public.set_match_teams(uuid, jsonb) to authenticated;
