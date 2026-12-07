-- Miriam 360 · Esquema inicial (Supabase / PostgreSQL)
-- Os dados ficam num esquema privado (não exposto pela API REST).
-- Toda a leitura e escrita passa por funções SECURITY DEFINER que validam
-- a sessão, o perfil, as revisões (controlo otimista) e as férias aprovadas.

create schema if not exists miriam;
revoke all on schema miriam from public, anon, authenticated;

-- ─── Perfis ────────────────────────────────────────────────────────────────
create table if not exists miriam.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  role       text not null default 'operador'
             check (role in ('admin','rh-admin','rh-gestor','operador')),
  active     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── Registos (operacionais + RH) ──────────────────────────────────────────
create sequence if not exists miriam.change_seq;

create table if not exists miriam.records (
  kind       text not null check (kind in ('operational','salarios','contratos','ferias','recrutamento','pedidos')),
  id         text not null check (length(id) between 1 and 300),
  value      jsonb,
  deleted    boolean not null default false,
  revision   integer not null default 0,
  seq        bigint  not null default nextval('miriam.change_seq'),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (kind, id)
);
create index if not exists records_seq_idx on miriam.records (seq);
create index if not exists records_kind_seq_idx on miriam.records (kind, seq);

create table if not exists miriam.audit (
  seq      bigserial primary key,
  ts       timestamptz not null default now(),
  actor    uuid,
  kind     text not null,
  id       text not null,
  action   text not null,
  revision integer not null
);

alter table miriam.profiles enable row level security;
alter table miriam.records  enable row level security;
alter table miriam.audit    enable row level security;
-- Sem políticas: nenhum acesso direto. Apenas as funções abaixo.

-- ─── Utilitários ───────────────────────────────────────────────────────────
create or replace function miriam.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select p.role from miriam.profiles p where p.user_id = auth.uid() and p.active
$$;

create or replace function miriam.can_read(p_kind text, p_role text)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_role is null then false
    when p_kind = 'operational' then true
    when p_kind in ('salarios','contratos') then p_role in ('admin','rh-admin')
    when p_kind in ('ferias','recrutamento','pedidos') then p_role in ('admin','rh-admin','rh-gestor')
    else false end
$$;

create or replace function miriam.valid_operational_key(k text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  parts text[];
  n int;
  t text;
  s text;
begin
  if k is null or length(k) = 0 or length(k) > 300 then return false; end if;
  parts := string_to_array(k, '|');
  n := coalesce(array_length(parts, 1), 0);
  t := parts[1];
  s := parts[2];
  if exists (select 1 from unnest(parts) p where p in ('__proto__','prototype','constructor')) then
    return false;
  end if;
  if t in ('store','employee','menu') and coalesce(s,'') <> '' and n = 2 then return true; end if;
  if t = 'data' and s in ('shifts','slotAssignments','slotConfigurations','workplaces','monthRoster',
                          'employeeDayStatuses','eventDays','eventMonths','dailyRevenue')
     and n >= 3 and length(array_to_string(parts[3:n], '|')) > 0 then return true; end if;
  if t = 'record' and s = 'faturacao' and n >= 3 and length(array_to_string(parts[3:n], '|')) > 0 then return true; end if;
  if t = 'meta' and coalesce(s,'') <> '' and n = 2 then return true; end if;
  return false;
end $$;

-- Campos permitidos em cada processo RH (igual à V43.3).
create or replace function miriam.valid_rh_value(p_kind text, v jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  allowed text[];
  k text;
  val jsonb;
begin
  if v is null or jsonb_typeof(v) <> 'object' then return false; end if;
  allowed := case p_kind
    when 'salarios'     then array['month','store','person','employeeId','mode','base','extras','deductions','note','dailyBase','billed','fixedBase']
    when 'contratos'    then array['store','person','kind','start','end','status','note','employeeId']
    when 'ferias'       then array['store','person','employeeId','start','end','kind','status','note']
    when 'recrutamento' then array['store','position','person','start','status','note']
    when 'pedidos'      then array['store','person','kind','start','status','note','employeeId']
    else null end;
  if allowed is null then return false; end if;
  if (select count(*) from jsonb_object_keys(v)) > 15 then return false; end if;
  for k, val in select key, value from jsonb_each(v) loop
    if not (k = any(allowed)) then return false; end if;
    if k in ('dailyBase','billed') then
      if jsonb_typeof(val) <> 'object' then return false; end if;
      if exists (
        select 1 from jsonb_each(val) d
        where d.key !~ '^(?:[1-9]|[12][0-9]|3[01])$'
           or jsonb_typeof(d.value) <> 'number'
           or (d.value::text)::numeric < 0
           or (d.value::text)::numeric > 10000000
      ) then return false; end if;
    elsif k = 'mode' then
      if val #>> '{}' not in ('daily','fixed') then return false; end if;
    elsif k in ('base','extras','deductions','fixedBase') then
      if jsonb_typeof(val) <> 'number' or abs((val::text)::numeric) > 10000000 then return false; end if;
    else
      if jsonb_typeof(val) not in ('string','null') then return false; end if;
      if length(coalesce(val #>> '{}','')) > (case when k = 'note' then 2000 else 500 end) then return false; end if;
    end if;
  end loop;
  return true;
end $$;

-- Datas de trabalho criadas por uma alteração operacional (para validar férias).
create or replace function miriam.work_dates(k text, v jsonb)
returns table (employee_id text, work_date date)
language plpgsql immutable set search_path = '' as $$
declare
  parts text[];
  sub text;
  rest text;
  bits text[];
  period text;
  dayno text;
  emp text;
begin
  if v is null or k is null or left(k, 5) <> 'data|' then return; end if;
  parts := string_to_array(k, '|');
  sub := parts[2];
  rest := array_to_string(parts[3:array_length(parts,1)], '|');
  bits := string_to_array(rest, '::');
  if sub = 'shifts' then
    if v ->> 'type' = 'Trabalho' and array_length(bits,1) >= 3 and bits[3] ~ '^\d{4}-\d{2}-\d{2}$' then
      employee_id := bits[2]; work_date := bits[3]::date; return next;
    end if;
  elsif sub = 'slotAssignments' then
    if jsonb_typeof(v) = 'string' and (v #>> '{}') <> '' then
      if array_length(bits,1) = 3 then period := bits[1]; dayno := bits[2];
      elsif array_length(bits,1) = 4 then period := bits[2]; dayno := bits[3];
      else return; end if;
      if period ~ '^\d{4}-\d{2}$' and dayno ~ '^\d{1,2}$' then
        employee_id := v #>> '{}';
        work_date := (period || '-' || lpad(dayno, 2, '0'))::date;
        return next;
      end if;
    end if;
  elsif sub = 'eventDays' then
    if jsonb_typeof(v) = 'object' and bits[array_length(bits,1)] ~ '^\d{4}-\d{2}-\d{2}$' then
      work_date := bits[array_length(bits,1)]::date;
      if jsonb_typeof(v -> 'employeeIds') = 'array' then
        for emp in select jsonb_array_elements_text(v -> 'employeeIds') loop
          if emp <> '' then employee_id := emp; return next; end if;
        end loop;
      end if;
    end if;
  end if;
exception when others then
  return;
end $$;

create or replace function miriam.approved_leave()
returns table (employee_id text, start_date date, end_date date)
language sql stable security definer set search_path = '' as $$
  select r.value ->> 'employeeId',
         (r.value ->> 'start')::date,
         (r.value ->> 'end')::date
  from miriam.records r
  where r.kind = 'ferias' and not r.deleted
    and r.value ->> 'kind' = 'Férias' and r.value ->> 'status' = 'Aprovado'
    and coalesce(r.value ->> 'employeeId','') <> ''
    and r.value ->> 'start' ~ '^\d{4}-\d{2}-\d{2}$'
    and r.value ->> 'end'   ~ '^\d{4}-\d{2}-\d{2}$'
    and (r.value ->> 'end') >= (r.value ->> 'start')
$$;

-- ─── Perfis automáticos ────────────────────────────────────────────────────
-- A primeira conta criada no projeto torna-se administradora ativa.
-- Contas seguintes ficam inativas até um administrador as ativar.
create or replace function miriam.on_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare first_account boolean;
begin
  perform pg_advisory_xact_lock(360360);
  select not exists (select 1 from miriam.profiles) into first_account;
  insert into miriam.profiles (user_id, email, role, active)
  values (new.id, lower(new.email), case when first_account then 'admin' else 'operador' end, first_account)
  on conflict (user_id) do nothing;
  return new;
end $$;

grant usage on schema miriam to supabase_auth_admin;
grant execute on function miriam.on_auth_user_created() to supabase_auth_admin;

drop trigger if exists miriam_on_auth_user_created on auth.users;
create trigger miriam_on_auth_user_created
  after insert on auth.users
  for each row execute function miriam.on_auth_user_created();

-- ─── API pública (RPC) ─────────────────────────────────────────────────────
create or replace function public.miriam_needs_setup()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from miriam.profiles)
$$;

create or replace function public.miriam_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p miriam.profiles;
  rh_admin boolean;
  manager boolean;
begin
  select * into p from miriam.profiles where user_id = auth.uid();
  if not found then
    return jsonb_build_object('user', null);
  end if;
  rh_admin := p.active and p.role in ('admin','rh-admin');
  manager  := p.active and p.role in ('admin','rh-admin','rh-gestor');
  return jsonb_build_object(
    'user', jsonb_build_object('id', p.user_id, 'email', p.email, 'role', p.role, 'active', p.active),
    'modules', jsonb_build_object(
      'vencimentos-colaboradores', rh_admin, 'vencimentos-totais', rh_admin, 'contratos', rh_admin,
      'mapa-ferias', manager, 'recrutamento', manager, 'pedidos-trocas-outros', manager),
    'backoffice', p.active and p.role = 'admin'
  );
end $$;

create or replace function public.miriam_pull(p_scope text default 'operational', p_since bigint default 0, p_limit integer default 1000)
returns table (kind text, id text, value jsonb, deleted boolean, revision integer, seq bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r text := miriam.my_role();
begin
  if r is null then raise exception 'Sessão sem acesso ativo.' using errcode = '42501'; end if;
  return query
    select x.kind, x.id, x.value, x.deleted, x.revision, x.seq
    from miriam.records x
    where x.seq > coalesce(p_since, 0)
      and ((p_scope = 'operational' and x.kind = 'operational')
        or (p_scope = 'rh' and x.kind <> 'operational'))
      and miriam.can_read(x.kind, r)
    order by x.seq
    limit greatest(1, least(coalesce(p_limit, 1000), 2000));
end $$;

create or replace function public.miriam_push(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r text := miriam.my_role();
  c jsonb;
  v_kind text;
  v_id text;
  v_value jsonb;
  v_deleted boolean;
  v_base integer;
  v_current integer;
  conflicts jsonb := '[]'::jsonb;
  saved jsonb := '[]'::jsonb;
  seen text[] := '{}';
  blocked record;
begin
  if r is null then raise exception 'Sessão sem acesso ativo.' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 or jsonb_array_length(p_changes) > 100 then
    raise exception 'Número de alterações inválido.' using errcode = '22023';
  end if;

  -- Serializa as escritas: a sequência fica monotónica na ordem de commit,
  -- garantindo que a sincronização incremental nunca salta registos.
  perform pg_advisory_xact_lock(360361);

  for c in select * from jsonb_array_elements(p_changes) loop
    v_kind := c ->> 'kind';
    v_id := c ->> 'id';
    v_deleted := coalesce((c ->> 'deleted')::boolean, false);
    v_base := (c ->> 'baseRevision')::integer;
    v_value := c -> 'value';
    if v_kind is null or v_id is null or v_base is null or v_base < 0 then
      raise exception 'Registo inválido.' using errcode = '22023';
    end if;
    if (v_kind || '|' || v_id) = any(seen) then
      raise exception 'Alteração duplicada.' using errcode = '22023';
    end if;
    seen := seen || (v_kind || '|' || v_id);
    if v_kind = 'operational' then
      if not miriam.valid_operational_key(v_id) then
        raise exception 'Tipo de dados não autorizado.' using errcode = '42501';
      end if;
      if (left(v_id, 5) = 'menu|' or left(v_id, 6) = 'store|') and r <> 'admin' then
        raise exception 'A edição de menus e lojas requer acesso ao backoffice.' using errcode = '42501';
      end if;
      if not v_deleted and pg_column_size(v_value) > 65536 then
        raise exception 'Registo demasiado grande.' using errcode = '22023';
      end if;
    else
      if not miriam.can_read(v_kind, r) then
        raise exception 'Acesso RH negado.' using errcode = '42501';
      end if;
      if v_id !~ '^[a-zA-Z0-9_-]{1,120}$' then
        raise exception 'Identificador RH inválido.' using errcode = '22023';
      end if;
      if not v_deleted and not miriam.valid_rh_value(v_kind, v_value) then
        raise exception 'Registo RH inválido.' using errcode = '22023';
      end if;
    end if;

    select x.revision into v_current from miriam.records x where x.kind = v_kind and x.id = v_id for update;
    if coalesce(v_current, 0) <> v_base then
      conflicts := conflicts || jsonb_build_object('kind', v_kind, 'id', v_id, 'serverRevision', coalesce(v_current, 0));
    end if;
  end loop;

  if jsonb_array_length(conflicts) > 0 then
    return jsonb_build_object('ok', false, 'error', 'conflict', 'conflicts', conflicts);
  end if;

  -- Bloquear trabalho em dias de férias aprovadas.
  select w.employee_id, w.work_date into blocked
  from jsonb_array_elements(p_changes) ch
  cross join lateral miriam.work_dates(ch ->> 'id', ch -> 'value') w
  join miriam.approved_leave() a on a.employee_id = w.employee_id and w.work_date between a.start_date and a.end_date
  where ch ->> 'kind' = 'operational' and not coalesce((ch ->> 'deleted')::boolean, false)
  limit 1;
  if found then
    return jsonb_build_object('ok', false, 'error', 'leave',
      'message', 'Este colaborador tem férias aprovadas nessa data.',
      'employeeId', blocked.employee_id, 'date', blocked.work_date);
  end if;

  for c in select * from jsonb_array_elements(p_changes) loop
    v_kind := c ->> 'kind';
    v_id := c ->> 'id';
    v_deleted := coalesce((c ->> 'deleted')::boolean, false);
    v_base := (c ->> 'baseRevision')::integer;
    insert into miriam.records as x (kind, id, value, deleted, revision, seq, updated_at, updated_by)
    values (v_kind, v_id, case when v_deleted then null else c -> 'value' end, v_deleted, v_base + 1,
            nextval('miriam.change_seq'), now(), auth.uid())
    on conflict (kind, id) do update
      set value = excluded.value, deleted = excluded.deleted, revision = excluded.revision,
          seq = excluded.seq, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    if v_kind <> 'operational' then
      insert into miriam.audit (actor, kind, id, action, revision)
      values (auth.uid(), v_kind, v_id, case when v_deleted then 'delete' else 'upsert' end, v_base + 1);
    end if;
    saved := saved || jsonb_build_object('kind', v_kind, 'id', v_id, 'revision', v_base + 1);
  end loop;

  return jsonb_build_object('ok', true, 'saved', saved);
end $$;

create or replace function public.miriam_approved_leave()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if miriam.my_role() is null then raise exception 'Sessão sem acesso ativo.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('employeeId', employee_id, 'start', start_date, 'end', end_date))
                   from miriam.approved_leave()), '[]'::jsonb);
end $$;

create or replace function public.miriam_clock()
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if miriam.my_role() is null then return 0; end if;
  return coalesce((select max(seq) from miriam.records), 0);
end $$;

-- ─── Backoffice: contas ────────────────────────────────────────────────────
create or replace function public.miriam_admin_users()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if miriam.my_role() is distinct from 'admin' then
    raise exception 'A gestão de acessos requer perfil de administrador.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.user_id, 'email', p.email, 'role', p.role, 'active', p.active,
      'createdAt', p.created_at, 'lastSignIn', u.last_sign_in_at) order by p.email)
    from miriam.profiles p left join auth.users u on u.id = p.user_id), '[]'::jsonb);
end $$;

create or replace function public.miriam_admin_update_user(p_user uuid, p_role text, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cur miriam.profiles;
begin
  if miriam.my_role() is distinct from 'admin' then
    raise exception 'A gestão de acessos requer perfil de administrador.' using errcode = '42501';
  end if;
  if p_role not in ('admin','rh-admin','rh-gestor','operador') then
    raise exception 'Perfil inválido.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(360360);
  select * into cur from miriam.profiles where user_id = p_user for update;
  if not found then raise exception 'Conta não encontrada.' using errcode = 'P0002'; end if;
  if cur.active and cur.role = 'admin' and (not p_active or p_role <> 'admin')
     and not exists (select 1 from miriam.profiles where role = 'admin' and active and user_id <> p_user) then
    raise exception 'É necessário manter pelo menos um administrador ativo.' using errcode = '23514';
  end if;
  update miriam.profiles set role = p_role, active = p_active, updated_at = now() where user_id = p_user;
  insert into miriam.audit (actor, kind, id, action, revision) values (auth.uid(), 'account', p_user::text, 'update', 0);
  return jsonb_build_object('ok', true);
end $$;

-- Funções exclusivas da Edge Function (chave de serviço).
create or replace function public.miriam_service_profile(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', p.role, 'active', p.active) from miriam.profiles p where p.user_id = p_user
$$;

create or replace function public.miriam_service_activate(p_user uuid, p_role text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('admin','rh-admin','rh-gestor','operador') then
    raise exception 'Perfil inválido.' using errcode = '22023';
  end if;
  update miriam.profiles set role = p_role, active = true, updated_at = now() where user_id = p_user;
  insert into miriam.audit (actor, kind, id, action, revision) values (p_actor, 'account', p_user::text, 'create', 0);
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.miriam_service_audit(p_actor uuid, p_id text, p_action text)
returns void language sql security definer set search_path = '' as $$
  insert into miriam.audit (actor, kind, id, action, revision) values (p_actor, 'account', p_id, p_action, 0)
$$;

revoke all on function public.miriam_service_profile(uuid) from public, anon, authenticated;
revoke all on function public.miriam_service_activate(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.miriam_service_audit(uuid, text, text) from public, anon, authenticated;
grant execute on function public.miriam_service_profile(uuid) to service_role;
grant execute on function public.miriam_service_activate(uuid, text, uuid) to service_role;
grant execute on function public.miriam_service_audit(uuid, text, text) to service_role;

-- Permissões de execução.
revoke all on function public.miriam_needs_setup() from public, anon, authenticated;
revoke all on function public.miriam_me() from public, anon, authenticated;
revoke all on function public.miriam_pull(text, bigint, integer) from public, anon, authenticated;
revoke all on function public.miriam_push(jsonb) from public, anon, authenticated;
revoke all on function public.miriam_approved_leave() from public, anon, authenticated;
revoke all on function public.miriam_clock() from public, anon, authenticated;
revoke all on function public.miriam_admin_users() from public, anon, authenticated;
revoke all on function public.miriam_admin_update_user(uuid, text, boolean) from public, anon, authenticated;

grant execute on function public.miriam_needs_setup() to anon, authenticated, service_role;
grant execute on function public.miriam_me() to authenticated;
grant execute on function public.miriam_pull(text, bigint, integer) to authenticated;
grant execute on function public.miriam_push(jsonb) to authenticated;
grant execute on function public.miriam_approved_leave() to authenticated;
grant execute on function public.miriam_clock() to authenticated;
grant execute on function public.miriam_admin_users() to authenticated;
grant execute on function public.miriam_admin_update_user(uuid, text, boolean) to authenticated;
