-- Miriam 360 · Segurança de metadados (foto de perfil por conta) e função de restauro de cópia de segurança.
-- 1. meta|photo-<userId>: apenas o próprio utilizador ou um administrador pode alterar/remover,
--    e apenas com data URL válida (webp/jpeg/png) até 60 KB.
-- 2. Restantes chaves meta|*: reservadas a administradores.
-- 3. public.miriam_backup_restore(jsonb): restauro transacional exclusivo de service_role.

create or replace function miriam.guard_meta_access()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_target text;
  v_data text;
begin
  -- Só se aplica a chaves meta|* em registos operacionais.
  if new.kind <> 'operational' or left(new.id, 5) <> 'meta|' then
    return new;
  end if;

  -- Chamadas diretas de manutenção/restauro (service_role / editor SQL) sem sessão de utilizador.
  if v_uid is null then
    return new;
  end if;

  v_role := miriam.my_role();
  if v_role is null then
    raise exception 'Sessão sem acesso ativo.' using errcode = '42501';
  end if;

  if left(new.id, 11) = 'meta|photo-' then
    v_target := substring(new.id from 12);
    if v_role <> 'admin' and v_target is distinct from v_uid::text then
      raise exception 'Só podes alterar a tua própria foto de perfil.' using errcode = '42501';
    end if;
    if not new.deleted then
      if jsonb_typeof(new.value) <> 'string' then
        raise exception 'Formato de foto de perfil inválido.' using errcode = '22023';
      end if;
      v_data := new.value #>> '{}';
      if length(v_data) > 60000 or v_data !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$' then
        raise exception 'Foto de perfil inválida ou demasiado grande (máximo 60 KB, WebP/JPEG/PNG).' using errcode = '22023';
      end if;
    end if;
    return new;
  end if;

  if v_role <> 'admin' then
    raise exception 'A edição de metadados requer perfil de administrador.' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists guard_meta_access on miriam.records;
create trigger guard_meta_access
  before insert or update on miriam.records
  for each row execute function miriam.guard_meta_access();

-- ─── Restauro de cópia de segurança (apenas service_role) ──────────────────
create or replace function public.miriam_backup_restore(p_backup jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rec jsonb;
  prof jsonb;
  restored_records integer := 0;
  restored_profiles integer := 0;
  skipped_profiles integer := 0;
  max_seq bigint;
begin
  if p_backup is null or jsonb_typeof(p_backup) <> 'object'
     or (p_backup ->> 'app') is distinct from 'Miriam 360'
     or coalesce((p_backup ->> 'format')::integer, 0) <> 1 then
    raise exception 'Ficheiro de cópia de segurança inválido.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(360360);
  perform pg_advisory_xact_lock(360361);

  if jsonb_typeof(p_backup -> 'records') = 'array' then
    for rec in select * from jsonb_array_elements(p_backup -> 'records') loop
      insert into miriam.records (kind, id, value, deleted, revision, seq, updated_at, updated_by)
      values (
        rec ->> 'kind',
        rec ->> 'id',
        rec -> 'value',
        coalesce((rec ->> 'deleted')::boolean, false),
        coalesce((rec ->> 'revision')::integer, 1),
        coalesce((rec ->> 'seq')::bigint, nextval('miriam.change_seq')),
        coalesce((rec ->> 'updated_at')::timestamptz, now()),
        nullif(rec ->> 'updated_by', '')::uuid
      )
      on conflict (kind, id) do update
        set value = excluded.value,
            deleted = excluded.deleted,
            revision = excluded.revision,
            seq = excluded.seq,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by;
      restored_records := restored_records + 1;
    end loop;
  end if;

  if jsonb_typeof(p_backup -> 'profiles') = 'array' then
    for prof in select * from jsonb_array_elements(p_backup -> 'profiles') loop
      if exists (select 1 from auth.users u where u.id = (prof ->> 'user_id')::uuid) then
        insert into miriam.profiles (user_id, email, role, active, created_at, updated_at)
        values (
          (prof ->> 'user_id')::uuid,
          lower(prof ->> 'email'),
          prof ->> 'role',
          coalesce((prof ->> 'active')::boolean, false),
          coalesce((prof ->> 'created_at')::timestamptz, now()),
          coalesce((prof ->> 'updated_at')::timestamptz, now())
        )
        on conflict (user_id) do update
          set email = excluded.email,
              role = excluded.role,
              active = excluded.active,
              updated_at = excluded.updated_at;
        restored_profiles := restored_profiles + 1;
      else
        skipped_profiles := skipped_profiles + 1;
      end if;
    end loop;
  end if;

  select coalesce(max(seq), 0) into max_seq from miriam.records;
  if max_seq > 0 then
    perform setval('miriam.change_seq', max_seq, true);
  end if;

  return jsonb_build_object(
    'ok', true,
    'records', restored_records,
    'profiles', restored_profiles,
    'skippedProfiles', skipped_profiles,
    'maxSeq', max_seq
  );
end $$;

revoke all on function public.miriam_backup_restore(jsonb) from public, anon, authenticated;
grant execute on function public.miriam_backup_restore(jsonb) to service_role;
