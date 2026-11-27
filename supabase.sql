-- =====================================================================
--  Agenda CAPES — base de données Supabase
--  À coller dans Supabase > SQL Editor > New query, puis « Run ».
--
--  AVANT DE LANCER : remplacez CHANGEZ-MOI (étape 3 ci-dessous) par le
--  code de groupe que vous donnerez à vos collègues. Choisissez au moins
--  12 caractères, par exemple trois mots : « tilleul-moulin-carafe ».
--  Le code n'est jamais stocké en clair : seule son empreinte est gardée.
--
--  Le script peut être relancé sans risque (pour changer le code par ex.).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- 1. Tables ------------------------------------------------------------
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  group_code_hash text not null
);

create table if not exists public.events (
  id          text primary key default gen_random_uuid()::text,
  title       text not null check (char_length(title) between 1 and 120),
  date        date not null,
  start_time  text not null default '' check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or start_time = ''),
  end_time    text not null default '' check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or end_time = ''),
  type        text not null default 'autre',
  owner       text not null default '',
  place       text not null default '',
  notes       text not null default '',
  prep        jsonb not null default '[]'::jsonb,
  source      text not null default '',
  created_by  text not null default '',
  updated_by  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Personne ne lit ni n'écrit les tables directement :
-- tout passe par les fonctions ci-dessous, qui vérifient le code.
alter table public.app_settings enable row level security;
alter table public.events       enable row level security;
revoke all on public.app_settings from anon, authenticated;
revoke all on public.events       from anon, authenticated;

-- 2. Fonctions ---------------------------------------------------------
create or replace function public._check_code(p_code text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_code is null or not exists (
    select 1 from app_settings where id = 1 and group_code_hash = crypt(p_code, group_code_hash)
  ) then
    perform pg_sleep(1);  -- ralentit les essais au hasard
    raise exception 'code invalide';
  end if;
end $$;

create or replace function public.list_events(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _check_code(p_code);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id, 'title', title, 'date', to_char(date, 'YYYY-MM-DD'),
      'start', start_time, 'end', end_time, 'type', type, 'owner', owner,
      'place', place, 'notes', notes, 'prep', prep, 'source', source,
      'createdBy', created_by, 'updatedBy', updated_by,
      'createdAt', (extract(epoch from created_at) * 1000)::bigint
    ) order by date, start_time)
    from events), '[]'::jsonb);
end $$;

create or replace function public.save_event(p_code text, p_event jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_id text := nullif(p_event->>'id', '');
begin
  perform _check_code(p_code);
  if v_id is null then
    if (select count(*) from events) >= 5000 then raise exception 'calendrier plein'; end if;
    v_id := gen_random_uuid()::text;
  end if;
  insert into events (id, title, date, start_time, end_time, type, owner, place, notes, prep, created_by, updated_by)
  values (
    v_id,
    left(trim(coalesce(p_event->>'title', '')), 120),
    (p_event->>'date')::date,
    coalesce(p_event->>'start', ''),
    coalesce(p_event->>'end', ''),
    left(coalesce(p_event->>'type', 'autre'), 20),
    left(coalesce(p_event->>'owner', ''), 60),
    left(coalesce(p_event->>'place', ''), 200),
    left(coalesce(p_event->>'notes', ''), 2000),
    case when jsonb_typeof(p_event->'prep') = 'array' then p_event->'prep' else '[]'::jsonb end,
    left(coalesce(p_event->>'by', ''), 60),
    left(coalesce(p_event->>'by', ''), 60)
  )
  on conflict (id) do update set
    title = excluded.title, date = excluded.date, start_time = excluded.start_time,
    end_time = excluded.end_time, type = excluded.type, owner = excluded.owner,
    place = excluded.place, notes = excluded.notes, prep = excluded.prep,
    updated_by = excluded.updated_by, updated_at = now();
  return v_id;
end $$;

create or replace function public.set_prep(p_code text, p_id text, p_prep jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _check_code(p_code);
  if jsonb_typeof(p_prep) <> 'array' then raise exception 'liste invalide'; end if;
  update events set prep = p_prep, updated_at = now() where id = p_id;
end $$;

create or replace function public.delete_event(p_code text, p_id text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _check_code(p_code);
  delete from events where id = p_id;
end $$;

revoke all on function public._check_code(text) from public, anon, authenticated;
revoke all on function public.list_events(text), public.save_event(text, jsonb),
              public.set_prep(text, text, jsonb), public.delete_event(text, text) from public;
grant execute on function public.list_events(text), public.save_event(text, jsonb),
              public.set_prep(text, text, jsonb), public.delete_event(text, text) to anon, authenticated;

-- 3. Code de groupe : REMPLACEZ CHANGEZ-MOI ---------------------------
insert into public.app_settings (id, group_code_hash)
values (1, extensions.crypt('CHANGEZ-MOI', extensions.gen_salt('bf')))
on conflict (id) do update set group_code_hash = excluded.group_code_hash;

-- 4. Emploi du temps importé d'ADE (jusqu'au 31 décembre 2026) --------
insert into public.events (id, title, date, start_time, end_time, type, owner, place, notes, source, created_by) values
  ('ade-60323032362d323032375f50726f642d31383834352d302d31', 'CM · Histoire médiévale', '2026-11-24', '09:00', '10:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834352d302d33', 'CM · Histoire médiévale', '2026-12-08', '09:00', '10:00', 'cours', '', 'Salle A134 (H102B) VP/SON', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834352d302d34', 'CM · Histoire médiévale', '2026-12-01', '09:00', '10:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834352d302d35', 'CM · Histoire médiévale', '2026-12-15', '09:00', '10:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834362d302d31', 'TD · Histoire médiévale', '2026-11-24', '10:00', '11:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834362d302d33', 'TD · Histoire médiévale', '2026-12-08', '10:00', '11:00', 'cours', '', 'Salle A134 (H102B) VP/SON', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834362d302d34', 'TD · Histoire médiévale', '2026-12-01', '10:00', '11:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d31383834362d302d35', 'TD · Histoire médiévale', '2026-12-15', '10:00', '11:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d32313938362d302d34', 'CM · Histoire ancienne', '2026-11-23', '16:00', '17:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire ancienne
Enseignant·e : Cuche Vincent
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d32313938372d302d34', 'TD · Histoire ancienne', '2026-11-23', '17:00', '18:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire ancienne
Enseignant·e : Cuche Vincent
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d32373433342d302d30', 'DST · Histoire ancienne', '2026-12-14', '08:00', '16:00', 'ecrit', '', 'Salle A313 (H336) VP', 'Question d''agrégation – Histoire ancienne
Enseignant·e : Cuche Vincent, Gayet Frederic
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d34333237332d302d31', 'Cours · Géographie', '2026-11-30', '10:00', '13:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Géographie
Enseignant·e : Clement Anthony
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d34343535382d302d30', 'DST · Histoire médiévale', '2026-12-16', '08:00', '16:00', 'ecrit', '', 'Salle A311 (H337) ECRAN', 'Question d''agrégation – Histoire médiévale
Enseignant·e : Lauwers Michel
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d35343630332d302d30', 'DST · Histoire contemporaine', '2026-12-15', '08:00', '16:00', 'ecrit', '', 'Salle A329 (H329) VP', 'Question d''agrégation – Histoire contemporaine
Enseignant·e : Embarech Majid
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839352d302d32', 'TD · Histoire moderne', '2026-11-24', '15:00', '16:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839352d302d33', 'TD · Histoire moderne', '2026-12-01', '15:00', '16:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839352d302d34', 'TD · Histoire moderne', '2026-12-08', '15:00', '16:00', 'cours', '', 'Salle A228 (H208) ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839362d302d32', 'CM · Histoire moderne', '2026-11-24', '14:00', '15:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839362d302d33', 'CM · Histoire moderne', '2026-12-01', '14:00', '15:00', 'cours', '', 'Salle A131 (H120)/ ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE'),
  ('ade-60323032362d323032375f50726f642d383839362d302d34', 'CM · Histoire moderne', '2026-12-08', '14:00', '15:00', 'cours', '', 'Salle A228 (H208) ECRAN/VISIO', 'Question d''agrégation – Histoire moderne
Enseignant·e : Beaurepaire Pierre-Yves
Importé de l''emploi du temps ADE.', 'ADE', 'Import ADE')
on conflict (id) do nothing;
