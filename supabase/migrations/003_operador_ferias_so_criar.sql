-- Miriam 360 · No Mapa de Férias, o Operador só pode CRIAR pedidos novos, sempre no estado «Planeado».
-- Não pode alterar, aprovar, rejeitar nem eliminar registos (os perfis de RH tratam da decisão).
-- A regra fica num gatilho da tabela, por isso aplica-se a qualquer caminho de escrita.

create or replace function miriam.guard_operador_ferias()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind <> 'ferias' or miriam.my_role() is distinct from 'operador' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'O perfil Operador só pode criar pedidos de férias. Para alterar ou eliminar, fala com os Recursos Humanos.'
      using errcode = '42501';
  end if;
  if new.deleted or coalesce(new.value ->> 'status', '') <> 'Planeado' then
    raise exception 'Os pedidos de férias criados pelo Operador ficam no estado «Planeado» até serem aprovados pelos Recursos Humanos.'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_operador_ferias on miriam.records;
create trigger guard_operador_ferias
  before insert or update on miriam.records
  for each row execute function miriam.guard_operador_ferias();
