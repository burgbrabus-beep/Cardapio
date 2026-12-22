-- =====================================================================
-- BrabusBurg — banco de dados completo (cardápio, combos, pedidos, painel)
--
-- 1. Troque o e-mail na ÚLTIMA LINHA pelo e-mail da dona.
-- 2. Cole tudo no Supabase > SQL Editor > New query e clique em RUN.
-- =====================================================================

-- ---------- QUEM É ADMINISTRADORA ----------
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;   -- ninguém lê pela internet

create or replace function public.eh_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function public.eh_admin() to anon, authenticated;

-- ---------- CATEGORIAS (a dona cria e organiza pelo painel) ----------
create table if not exists public.categorias (
  slug       text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  nome       text not null,
  subtitulo  text not null default '',
  ordem      int  not null default 0,
  ativo      boolean not null default true,
  eh_combo   boolean not null default false     -- produtos desta categoria são combos
);
alter table public.categorias enable row level security;

drop policy if exists "categorias publicas" on public.categorias;
create policy "categorias publicas" on public.categorias for select to anon, authenticated using (ativo or public.eh_admin());
drop policy if exists "admin gerencia categorias" on public.categorias;
create policy "admin gerencia categorias" on public.categorias for all to authenticated using (public.eh_admin()) with check (public.eh_admin());

insert into public.categorias (slug, nome, subtitulo, ordem, eh_combo) values
  ('combos',  'Combos',         'Leve mais, pague menos', 1, true),
  ('burgers', 'Os Brabos',      'Hambúrgueres artesanais', 2, false),
  ('dogs',    'Dogs da Casa',   'Cachorro-quente',         3, false),
  ('batatas', 'Batatas Brabas', 'Batatas fritas',          4, false),
  ('bebidas', 'Geladas',        'Bebidas',                 5, false)
on conflict (slug) do nothing;

-- ---------- PRODUTOS ----------
create table if not exists public.produtos (
  id           bigint generated always as identity primary key,
  categoria    text not null references public.categorias(slug) on update cascade,
  nome         text not null,
  descricao    text,
  preco        numeric(10,2) not null check (preco >= 0),
  imagem_url   text,
  ativo        boolean not null default true,   -- desligado = esgotado (some do cardápio)
  ordem        int not null default 0,
  itens_combo  jsonb,                           -- combos: [{"id": 1, "qtd": 1}, ...]
  criado_em    timestamptz not null default now()
);
alter table public.produtos enable row level security;

drop policy if exists "cardapio publico" on public.produtos;
create policy "cardapio publico" on public.produtos for select to anon, authenticated using (ativo or public.eh_admin());
drop policy if exists "admin gerencia produtos" on public.produtos;
create policy "admin gerencia produtos" on public.produtos for all to authenticated using (public.eh_admin()) with check (public.eh_admin());

-- ---------- CONFIGURAÇÕES DA LOJA (uma linha só) ----------
create table if not exists public.configuracoes (
  id             int primary key default 1 check (id = 1),
  loja_aberta    boolean not null default true,
  taxa_entrega   numeric(10,2) not null default 5.00 check (taxa_entrega >= 0),
  pedido_minimo  numeric(10,2) not null default 0 check (pedido_minimo >= 0),
  texto_horario  text not null default '',
  whatsapp       text not null default '',
  atualizado_em  timestamptz not null default now()
);
insert into public.configuracoes (id) values (1) on conflict (id) do nothing;
alter table public.configuracoes enable row level security;

drop policy if exists "config publica" on public.configuracoes;
create policy "config publica" on public.configuracoes for select to anon, authenticated using (true);
drop policy if exists "admin altera config" on public.configuracoes;
create policy "admin altera config" on public.configuracoes for update to authenticated using (public.eh_admin()) with check (public.eh_admin());

-- ---------- PEDIDOS ----------
-- O site não grava direto: quem cria é o Worker (chave service_role). A dona vê e muda o status.
create table if not exists public.pedidos (
  id                 uuid primary key default gen_random_uuid(),
  numero             bigint generated always as identity,
  criado_em          timestamptz not null default now(),
  status             text not null check (status in (
                       'aguardando_pagamento', 'pago', 'recebido', 'pagamento_recusado',
                       'em_preparo', 'saiu_para_entrega', 'entregue', 'cancelado')),
  cliente_nome       text not null,
  cliente_telefone   text not null,
  endereco           jsonb not null,
  itens              jsonb not null,
  subtotal           numeric(10,2) not null,
  taxa_entrega       numeric(10,2) not null default 0,
  total              numeric(10,2) not null,
  forma_pagamento    text not null,            -- pix | cartao | mercadopago | entrega
  pagamento_detalhe  jsonb,                    -- tipo na entrega, troco etc.
  observacoes        text,
  mp_preference_id   text,
  mp_payment_id      text,
  mp_metodo          text,
  pago_em            timestamptz
);
alter table public.pedidos enable row level security;
create index if not exists pedidos_criado_em_idx on public.pedidos (criado_em desc);

drop policy if exists "admin le pedidos" on public.pedidos;
create policy "admin le pedidos" on public.pedidos for select to authenticated using (public.eh_admin());
drop policy if exists "admin altera pedidos" on public.pedidos;
create policy "admin altera pedidos" on public.pedidos for update to authenticated using (public.eh_admin()) with check (public.eh_admin());

-- ---------- FOTOS DOS PRODUTOS ----------
insert into storage.buckets (id, name, public) values ('produtos', 'produtos', true)
on conflict (id) do update set public = true;

drop policy if exists "admin envia fotos" on storage.objects;
create policy "admin envia fotos" on storage.objects for insert to authenticated with check (bucket_id = 'produtos' and public.eh_admin());
drop policy if exists "admin troca fotos" on storage.objects;
create policy "admin troca fotos" on storage.objects for update to authenticated using (bucket_id = 'produtos' and public.eh_admin());
drop policy if exists "admin apaga fotos" on storage.objects;
create policy "admin apaga fotos" on storage.objects for delete to authenticated using (bucket_id = 'produtos' and public.eh_admin());

-- ---------- CARDÁPIO INICIAL (EXEMPLO — troque pelo painel) ----------
insert into public.produtos (categoria, nome, descricao, preco, ordem)
select * from (values
  ('burgers', 'Brabo Clássico',         'Pão brioche, blend 160 g, queijo prato, alface, tomate e molho da casa.', 29.90, 1),
  ('burgers', 'Rainha da Brasa',        'Pão brioche, blend 160 g, cheddar cremoso, cebola caramelizada e bacon.',  36.90, 2),
  ('burgers', 'Brabo Bacon',            'Pão brioche, blend 160 g, muito bacon crocante, queijo e maionese defumada.', 34.90, 3),
  ('burgers', 'Brabo Duplo',            'Dois blends de 160 g, dobro de queijo, picles e molho da casa.',             42.90, 4),
  ('burgers', 'Brabo Crispy',           'Frango empanado crocante, queijo, alface e maionese de ervas.',              31.90, 5),
  ('dogs',    'Dog Tradicional',        'Pão, salsicha, molho, milho, ervilha, batata palha e queijo ralado.',        16.90, 1),
  ('dogs',    'Dog Brabo',              'Duas salsichas, cheddar cremoso, bacon, batata palha e molho da casa.',      22.90, 2),
  ('dogs',    'Dog Calabresa',          'Salsicha, calabresa acebolada, queijo e vinagrete.',                         21.90, 3),
  ('batatas', 'Batata Clássica',        'Porção de batata frita sequinha com sal.',                                   18.90, 1),
  ('batatas', 'Batata Cheddar & Bacon', 'Batata frita coberta com cheddar cremoso e bacon crocante.',                 28.90, 2),
  ('batatas', 'Batata Rústica',         'Batata com casca, alecrim e alho, acompanha maionese da casa.',              24.90, 3),
  ('batatas', 'Batata Calabresa',       'Batata frita com calabresa acebolada e queijo.',                             27.90, 4),
  ('bebidas', 'Refrigerante lata',      '350 ml. Escolha o sabor nas observações.',                                    6.00, 1),
  ('bebidas', 'Refrigerante 2 L',       'Escolha o sabor nas observações.',                                           14.00, 2),
  ('bebidas', 'Suco natural',           '500 ml. Escolha a fruta nas observações.',                                   10.00, 3),
  ('bebidas', 'Água mineral',           '500 ml, com ou sem gás.',                                                     4.00, 4)
) as v(categoria, nome, descricao, preco, ordem)
where not exists (select 1 from public.produtos);

-- combos de exemplo, montados com os produtos acima
insert into public.produtos (categoria, nome, descricao, preco, ordem, itens_combo)
select 'combos', 'Combo Brabo', 'O clássico completo para matar a fome.', 49.90, 1,
       jsonb_build_array(
         jsonb_build_object('id', (select id from public.produtos where nome = 'Brabo Clássico' limit 1), 'qtd', 1),
         jsonb_build_object('id', (select id from public.produtos where nome = 'Batata Clássica' limit 1), 'qtd', 1),
         jsonb_build_object('id', (select id from public.produtos where nome = 'Refrigerante lata' limit 1), 'qtd', 1))
where not exists (select 1 from public.produtos where categoria = 'combos');

insert into public.produtos (categoria, nome, descricao, preco, ordem, itens_combo)
select 'combos', 'Combo Casal', 'Para dividir (ou não).', 109.90, 2,
       jsonb_build_array(
         jsonb_build_object('id', (select id from public.produtos where nome = 'Rainha da Brasa' limit 1), 'qtd', 2),
         jsonb_build_object('id', (select id from public.produtos where nome = 'Batata Cheddar & Bacon' limit 1), 'qtd', 1),
         jsonb_build_object('id', (select id from public.produtos where nome = 'Refrigerante 2 L' limit 1), 'qtd', 1))
where (select count(*) from public.produtos where categoria = 'combos') < 2;

-- ---------- CADASTRE AQUI O E-MAIL DA DONA ----------
insert into public.admins (email) values (lower('EMAIL-DA-DONA@exemplo.com'))
on conflict (email) do nothing;
