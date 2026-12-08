-- Miriam 360 · O perfil Operador passa a ter acesso ao Mapa de Férias.
-- Vencimentos e Contratos continuam reservados a Administrador e Administrador de RH;
-- Recrutamento e Pedidos continuam reservados a Administrador, Administrador de RH e Gestor de RH.

create or replace function miriam.can_read(p_kind text, p_role text)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_role is null then false
    when p_kind = 'operational' then true
    when p_kind in ('salarios','contratos') then p_role in ('admin','rh-admin')
    when p_kind = 'ferias' then p_role in ('admin','rh-admin','rh-gestor','operador')
    when p_kind in ('recrutamento','pedidos') then p_role in ('admin','rh-admin','rh-gestor')
    else false end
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
      'mapa-ferias', miriam.can_read('ferias', case when p.active then p.role end),
      'recrutamento', manager, 'pedidos-trocas-outros', manager),
    'backoffice', p.active and p.role = 'admin'
  );
end $$;

revoke all on function public.miriam_me() from public, anon, authenticated;
grant execute on function public.miriam_me() to authenticated;
