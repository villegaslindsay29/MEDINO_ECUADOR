-- Independent, additive migration. Does not modify enfermedades or its policies.
create table if not exists public.hospitales (
  id text primary key,
  nombre text not null,
  nombre_fuente text not null,
  institucion text not null,
  sector text not null check (sector in ('publico', 'privado')),
  tipo text not null,
  provincia text not null,
  canton text not null,
  permiso text not null,
  emision date not null,
  vigencia date not null,
  recurso text not null,
  updated_at timestamptz not null default now()
);

create index if not exists hospitales_localidad_idx on public.hospitales (provincia, canton, nombre);
alter table public.hospitales enable row level security;
revoke all on public.hospitales from public, anon, authenticated;
grant select (id, nombre, nombre_fuente, institucion, sector, tipo, provincia, canton)
  on public.hospitales to anon, authenticated;
drop policy if exists hospitales_lectura_publica on public.hospitales;
create policy hospitales_lectura_publica on public.hospitales
  for select to anon, authenticated using (true);
-- No public INSERT/UPDATE/DELETE policies: imports require the server's privileged DB connection.

create table if not exists public.hospitales_procedencia (
  id text primary key check (id = 'acess'),
  metadata jsonb not null,
  snapshot_sha256 text not null,
  imported_at timestamptz not null default now()
);
alter table public.hospitales_procedencia enable row level security;
revoke all on public.hospitales_procedencia from public, anon, authenticated;
