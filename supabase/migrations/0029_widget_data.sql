-- 📱 iPhone-widget (speler-kaart): ruwe gegevens voor de server-route /api/widget/speler.
-- Alleen met het servergeheim (zelfde als de push-herinneringen); de route geeft er één kleine kaart van terug.
create or replace function public.widget_data(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_push_secret(p_secret);
  return jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'match_id', r.match_id, 'user_id', r.user_id, 'game_id', r.game_id, 'total', r.total,
        'placement', r.placement, 'league_points', r.league_points, 'is_winner', r.is_winner,
        'finished_at', m.finished_at, 'night_id', m.night_id))
        from public.match_results r
        join public.matches m on m.id = r.match_id
        join public.game_nights n on n.id = m.night_id
       where not n.is_practice and m.finished_at is not null), '[]'::jsonb),
    'nights', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'host_id', host_id, 'starts_at', starts_at))
        from public.game_nights where status = 'finished' and not is_practice), '[]'::jsonb),
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('night_id', night_id, 'user_id', user_id, 'present', present))
        from public.night_attendance where present), '[]'::jsonb),
    'profiles', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'username', username, 'avatar_pixel', avatar_pixel, 'avatar_color', avatar_color))
        from public.profiles), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name)) from public.games), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.widget_data(text) to anon, authenticated;
