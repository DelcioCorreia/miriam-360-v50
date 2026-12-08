-- Miriam 360 · Exportação completa para a cópia de segurança automática (GitHub Actions).
-- Inclui dados operacionais, dados RH, perfis e registo de auditoria.
-- Só a chave secreta do servidor (service_role) pode chamar esta função: nunca utilizadores da app.

create or replace function public.miriam_backup_export()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'app', 'Miriam 360',
    'format', 1,
    'exportedAt', now(),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from miriam.profiles p), '[]'::jsonb),
    'records',  coalesce((select jsonb_agg(to_jsonb(r) order by r.seq) from miriam.records r), '[]'::jsonb),
    'audit',    coalesce((select jsonb_agg(to_jsonb(a)) from miriam.audit a), '[]'::jsonb)
  )
$$;

revoke all on function public.miriam_backup_export() from public, anon, authenticated;
grant execute on function public.miriam_backup_export() to service_role;
