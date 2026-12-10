-- Permite que a vitrine leia as datas de fechamento configuradas no painel.
drop policy if exists configuracao_publica on public.configuracoes;

create policy configuracao_publica
on public.configuracoes for select to anon, authenticated
using (
  chave in (
    'tempo_entrega',
    'horario_abertura',
    'horario_fechamento',
    'somente_retirada',
    'dias_sem_entrega',
    'detalhes_essencias'
  )
);
