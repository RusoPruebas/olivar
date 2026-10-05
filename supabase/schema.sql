-- =====================================================================
--  OLIVAR · Esquema de base de datos para Supabase
--  Pega todo este archivo en Supabase > SQL Editor > New query > Run
--  Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- ---------- Tablas ----------------------------------------------------

-- Una explotación agrupa fincas y recogidas. Varias personas pueden
-- compartirla (por ejemplo, padre e hijo).
create table if not exists public.explotaciones (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null check (char_length(trim(nombre)) between 1 and 80),
  ajustes     jsonb not null default '{}'::jsonb,
  creado_por  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

-- Quién pertenece a cada explotación y con qué rol.
--   titular     → puede añadir y quitar miembros y borrar fincas
--   colaborador → anota y edita recogidas y fincas
create table if not exists public.miembros (
  explotacion_id uuid not null references public.explotaciones(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  rol            text not null default 'colaborador' check (rol in ('titular','colaborador')),
  created_at     timestamptz not null default now(),
  primary key (explotacion_id, user_id)
);

-- Fincas y recogidas guardan los datos de la app en "datos" (JSON),
-- así se pueden añadir campos nuevos sin tocar la base de datos.
create table if not exists public.fincas (
  explotacion_id uuid not null references public.explotaciones(id) on delete cascade,
  id             text not null,
  datos          jsonb not null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid(),
  primary key (explotacion_id, id)
);

create table if not exists public.recogidas (
  explotacion_id uuid not null references public.explotaciones(id) on delete cascade,
  id             text not null,
  fecha          date not null,
  datos          jsonb not null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid(),
  primary key (explotacion_id, id)
);

create index if not exists miembros_user_idx    on public.miembros (user_id);
create index if not exists recogidas_fecha_idx  on public.recogidas (explotacion_id, fecha);

-- Guarda quién y cuándo modificó cada fila.
create or replace function public.tocar_fila() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists fincas_tocar on public.fincas;
create trigger fincas_tocar before insert or update on public.fincas
  for each row execute function public.tocar_fila();
drop trigger if exists recogidas_tocar on public.recogidas;
create trigger recogidas_tocar before insert or update on public.recogidas
  for each row execute function public.tocar_fila();

-- ---------- Funciones de permisos ------------------------------------
-- Van en un esquema "privado" que no se publica en la API.
create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;

create or replace function privado.es_miembro(p_explotacion uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.miembros
    where explotacion_id = p_explotacion and user_id = auth.uid()
  );
$$;

create or replace function privado.es_titular(p_explotacion uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.miembros
    where explotacion_id = p_explotacion and user_id = auth.uid() and rol = 'titular'
  );
$$;

-- ---------- Seguridad por filas (RLS) ---------------------------------
-- Cada usuario solo ve y toca datos de las explotaciones de las que es miembro.

alter table public.explotaciones enable row level security;
alter table public.miembros      enable row level security;
alter table public.fincas        enable row level security;
alter table public.recogidas     enable row level security;

drop policy if exists "explotaciones: ver"     on public.explotaciones;
drop policy if exists "explotaciones: editar"  on public.explotaciones;
drop policy if exists "explotaciones: borrar"  on public.explotaciones;
create policy "explotaciones: ver"    on public.explotaciones for select to authenticated using (privado.es_miembro(id));
create policy "explotaciones: editar" on public.explotaciones for update to authenticated using (privado.es_miembro(id)) with check (privado.es_miembro(id));
create policy "explotaciones: borrar" on public.explotaciones for delete to authenticated using (privado.es_titular(id));
-- (las explotaciones se crean con la función crear_explotacion)

drop policy if exists "miembros: ver" on public.miembros;
create policy "miembros: ver" on public.miembros for select to authenticated using (privado.es_miembro(explotacion_id));
-- (los miembros se gestionan con las funciones anadir_miembro y quitar_miembro)

drop policy if exists "fincas: ver"     on public.fincas;
drop policy if exists "fincas: crear"   on public.fincas;
drop policy if exists "fincas: editar"  on public.fincas;
drop policy if exists "fincas: borrar"  on public.fincas;
create policy "fincas: ver"    on public.fincas for select to authenticated using (privado.es_miembro(explotacion_id));
create policy "fincas: crear"  on public.fincas for insert to authenticated with check (privado.es_miembro(explotacion_id));
create policy "fincas: editar" on public.fincas for update to authenticated using (privado.es_miembro(explotacion_id)) with check (privado.es_miembro(explotacion_id));
create policy "fincas: borrar" on public.fincas for delete to authenticated using (privado.es_titular(explotacion_id));

drop policy if exists "recogidas: ver"     on public.recogidas;
drop policy if exists "recogidas: crear"   on public.recogidas;
drop policy if exists "recogidas: editar"  on public.recogidas;
drop policy if exists "recogidas: borrar"  on public.recogidas;
create policy "recogidas: ver"    on public.recogidas for select to authenticated using (privado.es_miembro(explotacion_id));
create policy "recogidas: crear"  on public.recogidas for insert to authenticated with check (privado.es_miembro(explotacion_id));
create policy "recogidas: editar" on public.recogidas for update to authenticated using (privado.es_miembro(explotacion_id)) with check (privado.es_miembro(explotacion_id));
create policy "recogidas: borrar" on public.recogidas for delete to authenticated using (privado.es_miembro(explotacion_id));

grant select, update, delete          on public.explotaciones to authenticated;
grant select                          on public.miembros      to authenticated;
grant select, insert, update, delete  on public.fincas        to authenticated;
grant select, insert, update, delete  on public.recogidas     to authenticated;
revoke all on public.explotaciones, public.miembros, public.fincas, public.recogidas from anon;

-- ---------- Funciones que usa la app ----------------------------------

-- Crea una explotación y hace titular a quien la crea.
create or replace function public.crear_explotacion(p_nombre text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Tienes que iniciar sesión'; end if;
  if coalesce(trim(p_nombre),'') = '' then raise exception 'Ponle un nombre a la explotación'; end if;
  insert into public.explotaciones (nombre, creado_por) values (trim(p_nombre), auth.uid()) returning id into v_id;
  insert into public.miembros (explotacion_id, user_id, rol) values (v_id, auth.uid(), 'titular');
  return v_id;
end $$;

-- Lista los miembros de una explotación con su email.
create or replace function public.listar_miembros(p_explotacion uuid)
returns table (user_id uuid, email text, rol text)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.rol
  from public.miembros m join auth.users u on u.id = m.user_id
  where m.explotacion_id = p_explotacion and privado.es_miembro(p_explotacion)
  order by (m.rol = 'titular') desc, u.email;
$$;

-- Añade a una persona (que ya tenga cuenta) a una explotación. Solo el titular.
create or replace function public.anadir_miembro(p_explotacion uuid, p_email text, p_rol text default 'colaborador')
returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not privado.es_titular(p_explotacion) then raise exception 'Solo el titular puede añadir personas'; end if;
  if p_rol not in ('titular','colaborador') then raise exception 'Rol no válido'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No hay ninguna cuenta con ese email. Créala primero en Supabase (Authentication > Users).';
  end if;
  insert into public.miembros (explotacion_id, user_id, rol) values (p_explotacion, v_user, p_rol)
  on conflict (explotacion_id, user_id) do update set rol = excluded.rol;
end $$;

-- Quita a una persona de una explotación. Solo el titular, y siempre debe quedar un titular.
create or replace function public.quitar_miembro(p_explotacion uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not privado.es_titular(p_explotacion) then raise exception 'Solo el titular puede quitar personas'; end if;
  if (select rol from public.miembros where explotacion_id = p_explotacion and user_id = p_user) = 'titular'
     and (select count(*) from public.miembros where explotacion_id = p_explotacion and rol = 'titular') <= 1 then
    raise exception 'Tiene que quedar al menos un titular';
  end if;
  delete from public.miembros where explotacion_id = p_explotacion and user_id = p_user;
end $$;

revoke all on function public.crear_explotacion(text)              from public, anon;
revoke all on function public.listar_miembros(uuid)                from public, anon;
revoke all on function public.anadir_miembro(uuid, text, text)     from public, anon;
revoke all on function public.quitar_miembro(uuid, uuid)           from public, anon;
revoke all on function privado.es_miembro(uuid)                    from public, anon;
revoke all on function privado.es_titular(uuid)                    from public, anon;
revoke all on function public.tocar_fila()                         from public, anon;
grant execute on function public.crear_explotacion(text)           to authenticated;
grant execute on function public.listar_miembros(uuid)             to authenticated;
grant execute on function public.anadir_miembro(uuid, text, text)  to authenticated;
grant execute on function public.quitar_miembro(uuid, uuid)        to authenticated;
grant execute on function privado.es_miembro(uuid)                  to authenticated;
grant execute on function privado.es_titular(uuid)                  to authenticated;

-- ---------- Tiempo real ------------------------------------------------
-- Para que lo que anota tu padre te aparezca al momento.
do $$
begin
  begin alter publication supabase_realtime add table public.fincas;    exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.recogidas; exception when duplicate_object then null; end;
end $$;
