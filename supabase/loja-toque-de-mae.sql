-- =====================================================================
--  LOJA + PAINEL TOQUE DE MÃE — banco completo (Supabase / Postgres)
--  Cole tudo no SQL Editor do Supabase e clique em "Run".
--  Pode rodar de novo sem quebrar, e também atualiza o banco do painel
--  de novembro (status novos, estoque, fotos, endereço de entrega).
--
--  Tabelas:
--    perfis ........... quem usa o painel (admin | vendedor | pendente)
--    clientes ......... nome, WhatsApp, e-mail e endereço
--    produtos ......... catálogo da loja: preço, estoque, fotos, cores, modelos
--    pedidos .......... pedidos (novo, em andamento, enviado, concluído, cancelado)
--    itens_pedido ..... produtos de cada pedido
--    boletos .......... boletos guardados no Google Drive
--    google_conexao ... token do Google (só o servidor lê)
--  Funções que o SITE chama (anon key, sem login):
--    criar_pedido_site(dados)  grava o pedido, confere estoque e preço
--    mais_vendidos(n)          ranking para a vitrine
--  Fotos dos produtos: bucket público "produtos" no Storage (só admin envia).
--
--  Segurança: RLS ligado em TODAS as tabelas. O site não lê nem grava
--  tabela nenhuma direto, só lê produtos ativos e chama as funções acima.
--  Preço, total e estoque são decididos pelo banco, nunca pelo navegador.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. PERFIS (equipe do painel)
-- ---------------------------------------------------------------------
create table if not exists public.perfis (
  id         uuid primary key references auth.users(id) on delete cascade,
  nome       text not null default '',
  papel      text not null default 'pendente'
             check (papel in ('admin','vendedor','pendente')),
  criado_em  timestamptz not null default now()
);

-- Funções de apoio para as políticas. security definer evita recursão
-- de RLS ao consultar a própria tabela perfis.
create or replace function public.eh_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'admin');
$$;

create or replace function public.eh_equipe()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel in ('admin','vendedor'));
$$;

-- Todo usuário novo do Auth ganha um perfil "pendente" (sem acesso).
-- O PRIMEIRO usuário criado vira admin automaticamente.
-- Desligue o cadastro público em Authentication > Sign In / Providers
-- ("Allow new users to sign up") e crie os usuários pelo painel do Supabase.
create or replace function public.criar_perfil_novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome, papel)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    case when exists (select 1 from public.perfis where papel = 'admin') then 'pendente' else 'admin' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists tg_novo_usuario on auth.users;
create trigger tg_novo_usuario after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- Impede que alguém que não é admin mude o próprio papel.
create or replace function public.proteger_papel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.papel is distinct from old.papel and auth.uid() is not null and not public.eh_admin() then
    raise exception 'Só um admin pode mudar o papel de alguém.';
  end if;
  return new;
end $$;

drop trigger if exists tg_proteger_papel on public.perfis;
create trigger tg_proteger_papel before update on public.perfis
  for each row execute function public.proteger_papel();

-- ---------------------------------------------------------------------
-- 2. CLIENTES
-- ---------------------------------------------------------------------
create table if not exists public.clientes (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (char_length(nome) between 2 and 80),
  whatsapp    text unique check (whatsapp ~ '^[0-9]{12,13}$'),
  cidade      text check (char_length(cidade) <= 80),
  observacoes text check (char_length(observacoes) <= 500),
  criado_em   timestamptz not null default now()
);
alter table public.clientes add column if not exists email       text check (email is null or (char_length(email) <= 120 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
alter table public.clientes add column if not exists cep         text check (cep is null or cep ~ '^[0-9]{8}$');
alter table public.clientes add column if not exists logradouro  text check (char_length(logradouro) <= 120);
alter table public.clientes add column if not exists numero      text check (char_length(numero) <= 20);
alter table public.clientes add column if not exists complemento text check (char_length(complemento) <= 80);
alter table public.clientes add column if not exists bairro      text check (char_length(bairro) <= 80);
alter table public.clientes add column if not exists uf          text check (uf is null or uf ~ '^[A-Z]{2}$');

-- ---------------------------------------------------------------------
-- 3. PRODUTOS (o site busca os preços daqui)
-- ---------------------------------------------------------------------
create table if not exists public.produtos (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique check (codigo ~ '^[a-z0-9_-]{2,30}$'),
  nome          text not null check (char_length(nome) between 2 and 80),
  preco         numeric(10,2) not null check (preco >= 0),
  preco_atacado numeric(10,2) check (preco_atacado >= 0),
  atacado_min   int not null default 10 check (atacado_min >= 1),
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);

alter table public.produtos add column if not exists descricao  text check (char_length(descricao) <= 1500);
alter table public.produtos add column if not exists categoria  text check (categoria in ('simples','premium','faixa','duplas','acessorios','kits'));
alter table public.produtos add column if not exists estoque    int  not null default 0 check (estoque >= 0);
alter table public.produtos add column if not exists foto_url   text check (foto_url is null or foto_url ~ '^(https://|img/)');
alter table public.produtos add column if not exists cores      text[] not null default '{}';
alter table public.produtos add column if not exists modelos    text[] not null default '{}';
alter table public.produtos add column if not exists duas_cores boolean not null default false;  -- pede cor da faixa
alter table public.produtos add column if not exists destaque   boolean not null default false;  -- aparece em "Mais vendidos"
alter table public.produtos add column if not exists ordem      int not null default 100;
alter table public.produtos add column if not exists atualizado_em timestamptz not null default now();

-- Catálogo inicial (mesmos preços do site antigo). Rodar de novo NÃO apaga
-- o que você mudou no painel: só preenche o que estiver vazio.
-- [TROCAR] estoques iniciais e o preço do kit.
with cores_base(lista) as (values (array['Rosa bebê','Rosa antigo','Lilás','Roxo','Vinho','Vermelho','Nude','Marrom','Dourado','Verde oliva','Petróleo','Azul sereno','Cinza','Preto','Branco']))
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, v.preco_atacado, 10, v.categoria, v.descricao, v.estoque, v.foto,
       case when v.usa_cores then (select lista from cores_base) else '{}' end, v.modelos, v.duas, v.destaque, v.ordem
from (values
  ('simples','Touca Simples',10.00,12.00,'simples','Touca de cetim costurada à mão, com elástico macio que não marca a testa. Protege os cachos e o alisado durante a noite e evita o frizz. Escolha a cor que combina com você.',20,'img/touca-simples.webp',true,array['Padrão','G (cabelo volumoso)'],false,true,1),
  ('dupla','Touca Faixa Dupla Cor',20.00,12.00,'faixa','Touca de cetim com faixa e forro em uma segunda cor. Você escolhe as duas cores e monta a combinação do seu jeito. Acabamento reforçado e elástico confortável.',20,'img/touca-dupla.webp',true,array['Padrão','G (cabelo volumoso)'],true,true,2),
  ('xuxinha','Xuxinha de Cetim',3.00,null,'acessorios','Xuxinha de cetim que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',40,'img/xuxinha.webp',true,array[]::text[],false,true,3),
  ('kit-touca-xuxinha','Kit Touca + Xuxinha',12.00,null,'kits','Touca de cetim com xuxinhas combinando. Um presente pronto para quem cuida do cabelo.',10,'img/galeria-1.webp',true,array['Padrão','G (cabelo volumoso)'],false,false,4),
  ('premium-nude-nude','Premium Nude & Nude',20.00,null,'premium','Touca de cetim nude por fora e por dentro. Discreta e elegante, combina com qualquer look.',8,'img/premium-1.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,10),
  ('premium-lilas-lilas','Premium Lilás & Lilás',20.00,null,'premium','Touca toda em cetim lilás, delicada e cheia de brilho.',8,'img/premium-2.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,11),
  ('premium-rosa-lilas','Premium Rosa & Lilás',20.00,null,'premium','Cetim rosa por fora com faixa lilás. Uma combinação suave e feminina.',8,'img/premium-3.webp',false,array['Padrão','G (cabelo volumoso)'],false,true,12),
  ('premium-petroleo-cinza','Premium Petróleo & Cinza',20.00,null,'premium','Petróleo intenso com faixa cinza. Moderna e marcante.',8,'img/premium-4.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,13),
  ('premium-nude-vinho','Premium Nude & Vinho',20.00,null,'premium','Nude com detalhe vinho. Clássica e sofisticada.',8,'img/premium-5.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,14),
  ('premium-petroleo-petroleo','Premium Petróleo & Petróleo',20.00,null,'premium','Toda em cetim petróleo, com brilho profundo.',8,'img/premium-6.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,15),
  ('premium-preto-petroleo','Premium Preto & Petróleo',20.00,null,'premium','Preto por fora e faixa petróleo. Elegante e cheia de personalidade.',8,'img/premium-7.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,16),
  ('premium-rosa-rosa','Premium Rosa & Rosa',20.00,null,'premium','Toda em cetim rosa, a queridinha das clientes.',8,'img/premium-8.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,17),
  ('premium-preto-cinza','Premium Preto & Cinza',20.00,null,'premium','Preto com faixa cinza. Sóbria e fácil de combinar.',8,'img/premium-9.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,18),
  ('premium-roxo-branco','Premium Roxo & Branco',20.00,null,'premium','Roxo vibrante com faixa clara.',8,'img/premium-10.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,19),
  ('premium-roxo-vinho','Premium Roxo & Vinho',20.00,null,'premium','Roxo com faixa vinho, um tom sobre tom elegante.',8,'img/premium-11.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,20),
  ('premium-marrom-nude','Premium Marrom & Nude',20.00,null,'premium','Marrom chocolate com faixa nude.',8,'img/premium-12.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,21),
  ('premium-preto-preto','Premium Preto & Preto',20.00,null,'premium','Toda em cetim preto. Básica que nunca sai de moda.',8,'img/premium-13.webp',false,array['Padrão','G (cabelo volumoso)'],false,false,22)
) as v(codigo,nome,preco,preco_atacado,categoria,descricao,estoque,foto,usa_cores,modelos,duas,destaque,ordem)
on conflict (codigo) do update set
  categoria = coalesce(public.produtos.categoria, excluded.categoria),
  descricao = coalesce(public.produtos.descricao, excluded.descricao),
  foto_url  = coalesce(public.produtos.foto_url,  excluded.foto_url),
  cores     = case when cardinality(public.produtos.cores) = 0 then excluded.cores else public.produtos.cores end,
  modelos   = case when cardinality(public.produtos.modelos) = 0 then excluded.modelos else public.produtos.modelos end,
  duas_cores = public.produtos.duas_cores or excluded.duas_cores,
  destaque  = public.produtos.destaque or excluded.destaque,
  ordem     = case when public.produtos.ordem = 100 then excluded.ordem else public.produtos.ordem end,
  estoque   = case when public.produtos.estoque = 0 then excluded.estoque else public.produtos.estoque end;

-- cores novas das artes Nuvella (25/12): touca simples, faixa, xuxinha e kit; só acrescenta as que faltam
update public.produtos p
   set cores = p.cores || coalesce((select array_agg(c order by o)
                 from unnest(array['Pink','Pérola','Chocolate','Caramelo','Turquesa','Pêssego','Prata','Marinho','Azul céu','Esmeralda','Champanhe']) with ordinality as t(c, o)
                where not (c = any(p.cores))), '{}')
 where p.codigo in ('simples','dupla','xuxinha','kit-touca-xuxinha');

update public.produtos set descricao = 'Touca de cetim com xuxinhas combinando. Um presente pronto para quem cuida do cabelo.'
 where codigo = 'kit-touca-xuxinha' and descricao like '%[TROCAR]%';

-- 27/12: um produto por cor (touca simples, xuxinha e kit), cada um com a sua foto e sem escolher cor.
-- Os produtos antigos com escolha de cor ficam na categoria "monte": não aparecem na lista da loja,
-- só no "Monte a sua" e nas artes da vitrine. [TROCAR] estoque de cada cor.
alter table public.produtos drop constraint if exists produtos_categoria_check;
alter table public.produtos add constraint produtos_categoria_check
  check (categoria in ('simples','premium','faixa','duplas','reguladora','acessorios','kits','monte'));
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, v.preco_atacado, 10, v.categoria, v.descricao, v.estoque, v.foto, '{}', v.modelos, false, v.destaque, v.ordem
from (values
  ('simples-preto','Touca Simples Preto',10.00,12.00,'simples','Touca de cetim preto, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-preto.webp',array['Padrão','G (cabelo volumoso)'],true,30),
  ('simples-lilas','Touca Simples Lilás',10.00,12.00,'simples','Touca de cetim lilás, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-lilas.webp',array['Padrão','G (cabelo volumoso)'],true,31),
  ('simples-petroleo','Touca Simples Petróleo',10.00,12.00,'simples','Touca de cetim petróleo, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-petroleo.webp',array['Padrão','G (cabelo volumoso)'],true,32),
  ('simples-nude','Touca Simples Nude',10.00,12.00,'simples','Touca de cetim nude, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-nude.webp',array['Padrão','G (cabelo volumoso)'],true,33),
  ('simples-champanhe','Touca Simples Champanhe',10.00,12.00,'simples','Touca de cetim champanhe, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-champanhe.webp',array['Padrão','G (cabelo volumoso)'],false,34),
  ('simples-rosa-bebe','Touca Simples Rosa bebê',10.00,12.00,'simples','Touca de cetim rosa bebê, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-rosa-bebe.webp',array['Padrão','G (cabelo volumoso)'],false,35),
  ('simples-rosa-antigo','Touca Simples Rosa antigo',10.00,12.00,'simples','Touca de cetim rosa antigo, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-rosa-antigo.webp',array['Padrão','G (cabelo volumoso)'],false,36),
  ('simples-pink','Touca Simples Pink',10.00,12.00,'simples','Touca de cetim pink, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-pink.webp',array['Padrão','G (cabelo volumoso)'],false,37),
  ('simples-roxo','Touca Simples Roxo',10.00,12.00,'simples','Touca de cetim roxo, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-roxo.webp',array['Padrão','G (cabelo volumoso)'],false,38),
  ('simples-vinho','Touca Simples Vinho',10.00,12.00,'simples','Touca de cetim vinho, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-vinho.webp',array['Padrão','G (cabelo volumoso)'],false,39),
  ('simples-vermelho','Touca Simples Vermelho',10.00,12.00,'simples','Touca de cetim vermelho, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-vermelho.webp',array['Padrão','G (cabelo volumoso)'],false,40),
  ('simples-marrom','Touca Simples Marrom',10.00,12.00,'simples','Touca de cetim marrom, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-marrom.webp',array['Padrão','G (cabelo volumoso)'],false,41),
  ('simples-dourado','Touca Simples Dourado',10.00,12.00,'simples','Touca de cetim dourado, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-dourado.webp',array['Padrão','G (cabelo volumoso)'],false,42),
  ('simples-azul-sereno','Touca Simples Azul sereno',10.00,12.00,'simples','Touca de cetim azul sereno, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-azul-sereno.webp',array['Padrão','G (cabelo volumoso)'],false,43),
  ('simples-marinho','Touca Simples Marinho',10.00,12.00,'simples','Touca de cetim marinho, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-marinho.webp',array['Padrão','G (cabelo volumoso)'],false,44),
  ('simples-esmeralda','Touca Simples Esmeralda',10.00,12.00,'simples','Touca de cetim esmeralda, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz.',10,'img/loja/touca-esmeralda.webp',array['Padrão','G (cabelo volumoso)'],false,45),
  ('xuxinha-rosa','Xuxinha Rosa',3.00,null,'acessorios','Xuxinha de cetim rosa que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-rosa.webp',array[]::text[],true,60),
  ('xuxinha-preto','Xuxinha Preto',3.00,null,'acessorios','Xuxinha de cetim preto que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-preto.webp',array[]::text[],true,61),
  ('xuxinha-perola','Xuxinha Pérola',3.00,null,'acessorios','Xuxinha de cetim pérola que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-perola.webp',array[]::text[],false,62),
  ('xuxinha-nude','Xuxinha Nude',3.00,null,'acessorios','Xuxinha de cetim nude que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-nude.webp',array[]::text[],false,63),
  ('xuxinha-lilas','Xuxinha Lilás',3.00,null,'acessorios','Xuxinha de cetim lilás que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-lilas.webp',array[]::text[],false,64),
  ('xuxinha-vinho','Xuxinha Vinho',3.00,null,'acessorios','Xuxinha de cetim vinho que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-vinho.webp',array[]::text[],false,65),
  ('xuxinha-vermelho','Xuxinha Vermelho',3.00,null,'acessorios','Xuxinha de cetim vermelho que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-vermelho.webp',array[]::text[],false,66),
  ('xuxinha-pink','Xuxinha Pink',3.00,null,'acessorios','Xuxinha de cetim pink que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-pink.webp',array[]::text[],false,67),
  ('xuxinha-marrom','Xuxinha Marrom',3.00,null,'acessorios','Xuxinha de cetim marrom que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-marrom.webp',array[]::text[],false,68),
  ('xuxinha-dourado','Xuxinha Dourado',3.00,null,'acessorios','Xuxinha de cetim dourado que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-dourado.webp',array[]::text[],false,69),
  ('xuxinha-marinho','Xuxinha Marinho',3.00,null,'acessorios','Xuxinha de cetim marinho que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-marinho.webp',array[]::text[],false,70),
  ('xuxinha-esmeralda','Xuxinha Esmeralda',3.00,null,'acessorios','Xuxinha de cetim esmeralda que prende sem quebrar nem marcar o cabelo. Ótima para o dia a dia e para dormir com o cabelo preso.',20,'img/loja/xuxinha-esmeralda.webp',array[]::text[],false,71),
  ('kit-rosa','Kit Touca + Xuxinha Rosa',12.00,null,'kits','Touca de cetim rosa com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-rosa.webp',array['Padrão','G (cabelo volumoso)'],true,80),
  ('kit-preto','Kit Touca + Xuxinha Preto',12.00,null,'kits','Touca de cetim preto com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-preto.webp',array['Padrão','G (cabelo volumoso)'],true,81),
  ('kit-lilas','Kit Touca + Xuxinha Lilás',12.00,null,'kits','Touca de cetim lilás com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-lilas.webp',array['Padrão','G (cabelo volumoso)'],false,82),
  ('kit-vinho','Kit Touca + Xuxinha Vinho',12.00,null,'kits','Touca de cetim vinho com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-vinho.webp',array['Padrão','G (cabelo volumoso)'],false,83),
  ('kit-nude','Kit Touca + Xuxinha Nude',12.00,null,'kits','Touca de cetim nude com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-nude.webp',array['Padrão','G (cabelo volumoso)'],false,84),
  ('kit-pink','Kit Touca + Xuxinha Pink',12.00,null,'kits','Touca de cetim pink com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-pink.webp',array['Padrão','G (cabelo volumoso)'],false,85),
  ('kit-marrom','Kit Touca + Xuxinha Marrom',12.00,null,'kits','Touca de cetim marrom com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-marrom.webp',array['Padrão','G (cabelo volumoso)'],false,86),
  ('kit-marinho','Kit Touca + Xuxinha Marinho',12.00,null,'kits','Touca de cetim marinho com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-marinho.webp',array['Padrão','G (cabelo volumoso)'],false,87),
  ('kit-esmeralda','Kit Touca + Xuxinha Esmeralda',12.00,null,'kits','Touca de cetim esmeralda com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-esmeralda.webp',array['Padrão','G (cabelo volumoso)'],false,88),
  ('kit-dourado','Kit Touca + Xuxinha Dourado',12.00,null,'kits','Touca de cetim dourado com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-dourado.webp',array['Padrão','G (cabelo volumoso)'],false,89)
) as v(codigo,nome,preco,preco_atacado,categoria,descricao,estoque,foto,modelos,destaque,ordem)
on conflict (codigo) do nothing;
update public.produtos set categoria = 'monte' where codigo in ('simples','xuxinha','kit-touca-xuxinha');

-- 27/12 (2): toucas com faixa também viram um produto por combinação, com foto no cenário aprovado.
-- A "Touca Faixa Dupla Cor" (escolha de duas cores) fica em "monte": só no Monte a sua e nas artes.
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, v.preco_atacado, 10, v.categoria, v.descricao, v.estoque, v.foto, '{}', v.modelos, false, v.destaque, v.ordem
from (values
  ('faixa-roxo-pink','Touca com Faixa Roxo & Pink',20.00,12.00,'faixa','Touca de cetim roxo com babado e faixa pink. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-roxo-pink.webp',array['Padrão','G (cabelo volumoso)'],true,45),
  ('faixa-marrom-nude','Touca com Faixa Marrom & Nude',20.00,12.00,'faixa','Touca de cetim marrom com babado e faixa nude. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-marrom-nude.webp',array['Padrão','G (cabelo volumoso)'],true,46),
  ('faixa-petroleo-cinza','Touca com Faixa Petróleo & Cinza',20.00,12.00,'faixa','Touca de cetim petróleo com babado e faixa cinza. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-petroleo-cinza.webp',array['Padrão','G (cabelo volumoso)'],true,47),
  ('faixa-preto-rosa-bebe','Touca com Faixa Preto & Rosa bebê',20.00,12.00,'faixa','Touca de cetim preto com babado e faixa rosa bebê. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-preto-rosa-bebe.webp',array['Padrão','G (cabelo volumoso)'],true,48),
  ('faixa-vinho-nude','Touca com Faixa Vinho & Nude',20.00,12.00,'faixa','Touca de cetim vinho com babado e faixa nude. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-vinho-nude.webp',array['Padrão','G (cabelo volumoso)'],false,49),
  ('faixa-lilas-roxo','Touca com Faixa Lilás & Roxo',20.00,12.00,'faixa','Touca de cetim lilás com babado e faixa roxo. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-lilas-roxo.webp',array['Padrão','G (cabelo volumoso)'],false,50),
  ('faixa-rosa-bebe-lilas','Touca com Faixa Rosa bebê & Lilás',20.00,12.00,'faixa','Touca de cetim rosa bebê com babado e faixa lilás. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-rosa-bebe-lilas.webp',array['Padrão','G (cabelo volumoso)'],false,51),
  ('faixa-marinho-azul-ceu','Touca com Faixa Marinho & Azul céu',20.00,12.00,'faixa','Touca de cetim marinho com babado e faixa azul céu. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-marinho-azul-ceu.webp',array['Padrão','G (cabelo volumoso)'],false,52),
  ('faixa-esmeralda-champanhe','Touca com Faixa Esmeralda & Champanhe',20.00,12.00,'faixa','Touca de cetim esmeralda com babado e faixa champanhe. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-esmeralda-champanhe.webp',array['Padrão','G (cabelo volumoso)'],false,53),
  ('faixa-preto-dourado','Touca com Faixa Preto & Dourado',20.00,12.00,'faixa','Touca de cetim preto com babado e faixa dourado. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-preto-dourado.webp',array['Padrão','G (cabelo volumoso)'],false,54),
  ('faixa-pink-perola','Touca com Faixa Pink & Pérola',20.00,12.00,'faixa','Touca de cetim pink com babado e faixa pérola. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-pink-perola.webp',array['Padrão','G (cabelo volumoso)'],false,55),
  ('faixa-chocolate-caramelo','Touca com Faixa Chocolate & Caramelo',20.00,12.00,'faixa','Touca de cetim chocolate com babado e faixa caramelo. Acabamento reforçado e elástico confortável que não marca a testa.',5,'img/loja/faixa-chocolate-caramelo.webp',array['Padrão','G (cabelo volumoso)'],false,56)
) as v(codigo,nome,preco,preco_atacado,categoria,descricao,estoque,foto,modelos,destaque,ordem)
on conflict (codigo) do nothing;
update public.produtos set categoria = 'monte' where codigo = 'dupla';

-- 27/12 (3): a aba Premium agora é a dos kits (touca simples ou com faixa + xuxinha), com fotos no cenário.
-- A aba Kits sai. Os kits antigos por cor e as toucas "Premium" antigas ficam inativos (dá para reativar no painel).
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, null, 10, v.categoria, v.descricao, v.estoque, v.foto, '{}', array['Padrão','G (cabelo volumoso)'], false, v.destaque, v.ordem
from (values
  ('kit-simples-preto','Kit Touca Simples + Xuxinha Preto',12.00,'premium','Touca de cetim preto com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-preto.webp',true,80),
  ('kit-simples-rosa-bebe','Kit Touca Simples + Xuxinha Rosa bebê',12.00,'premium','Touca de cetim rosa bebê com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-rosa-bebe.webp',true,81),
  ('kit-simples-vinho','Kit Touca Simples + Xuxinha Vinho',12.00,'premium','Touca de cetim vinho com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-vinho.webp',false,82),
  ('kit-simples-lilas','Kit Touca Simples + Xuxinha Lilás',12.00,'premium','Touca de cetim lilás com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-lilas.webp',false,83),
  ('kit-simples-nude','Kit Touca Simples + Xuxinha Nude',12.00,'premium','Touca de cetim nude com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-nude.webp',false,84),
  ('kit-simples-pink','Kit Touca Simples + Xuxinha Pink',12.00,'premium','Touca de cetim pink com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-pink.webp',false,85),
  ('kit-simples-marinho','Kit Touca Simples + Xuxinha Marinho',12.00,'premium','Touca de cetim marinho com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-marinho.webp',false,86),
  ('kit-simples-esmeralda','Kit Touca Simples + Xuxinha Esmeralda',12.00,'premium','Touca de cetim esmeralda com xuxinha da mesma cor. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-simples-esmeralda.webp',false,87),
  ('kit-faixa-roxo-pink','Kit Touca com Faixa + Xuxinha Roxo & Pink',22.00,'premium','Touca de cetim roxo com faixa pink e xuxinha pink combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-roxo-pink.webp',true,90),
  ('kit-faixa-marrom-nude','Kit Touca com Faixa + Xuxinha Marrom & Nude',22.00,'premium','Touca de cetim marrom com faixa nude e xuxinha nude combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-marrom-nude.webp',true,91),
  ('kit-faixa-preto-rosa-bebe','Kit Touca com Faixa + Xuxinha Preto & Rosa bebê',22.00,'premium','Touca de cetim preto com faixa rosa bebê e xuxinha rosa bebê combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-preto-rosa-bebe.webp',false,92),
  ('kit-faixa-vinho-nude','Kit Touca com Faixa + Xuxinha Vinho & Nude',22.00,'premium','Touca de cetim vinho com faixa nude e xuxinha nude combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-vinho-nude.webp',false,93),
  ('kit-faixa-petroleo-cinza','Kit Touca com Faixa + Xuxinha Petróleo & Cinza',22.00,'premium','Touca de cetim petróleo com faixa cinza e xuxinha cinza combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-petroleo-cinza.webp',false,94),
  ('kit-faixa-esmeralda-champanhe','Kit Touca com Faixa + Xuxinha Esmeralda & Champanhe',22.00,'premium','Touca de cetim esmeralda com faixa champanhe e xuxinha champanhe combinando. Um presente pronto para quem cuida do cabelo.',5,'img/loja/kit-faixa-esmeralda-champanhe.webp',false,95)
) as v(codigo,nome,preco,categoria,descricao,estoque,foto,destaque,ordem)
on conflict (codigo) do nothing;
update public.produtos set ativo = false
 where categoria = 'kits' or (codigo like 'premium-%' and categoria = 'premium');

-- o produto genérico "premium" do painel antigo dá lugar às 13 combinações
update public.produtos set ativo = false, categoria = coalesce(categoria,'premium')
 where codigo = 'premium';

-- 27/12 (4): criativos novos do Kaleb (pasta do Drive), preço de varejo e de atacado por tipo de peça,
-- e toucas duplas com reguladora. O atacado vale a partir de 10 peças do MESMO TIPO (linha),
-- somando as cores: 10 toucas simples de cores diferentes já pagam o preço de atacado.
alter table public.produtos add column if not exists linha text check (char_length(linha) <= 40);
alter table public.produtos drop constraint if exists produtos_categoria_check;
alter table public.produtos add constraint produtos_categoria_check
  check (categoria in ('simples','premium','faixa','duplas','reguladora','acessorios','kits','monte'));

insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, linha, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, v.preco_atacado, 10, v.categoria, v.linha, v.descricao, v.estoque, v.foto, v.cores, v.modelos, false, true, v.ordem
from (values
  ('simples-chocolate-champanhe','Touca simples Chocolate ou Champanhe',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Chocolate ou Champanhe.',10,'img/criativos/c-simples-chocolate-e-champanhe.webp',array['Chocolate','Champanhe']::text[],array['Padrão','G (cabelo volumoso)']::text[],11),
  ('faixa-petroleo-preto','Touca com faixa Petróleo ou Preto',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Petróleo ou Preto.',10,'img/criativos/c-faixa-petroleo-e-preto.webp',array['Petróleo','Preto']::text[],array['Padrão','G (cabelo volumoso)']::text[],21),
  ('dupla-faixa-pink-perola','Touca dupla com faixa Pink e Pérola',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado pink e o outro pérola. Dá para usar dos dois lados. Cetim macio que protege os fios.',10,'img/criativos/c-dupla-faixa-pink-e-perola.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],101),
  ('reguladora-roxo-lilas','Touca dupla com reguladora Roxo e Lilás',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado roxo e o outro lilás. Cetim macio que protege os fios.',10,'img/criativos/c-reguladora-roxo-e-lilas.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],111),
  ('kit-simples-champanhe','Kit Touca Simples + Xuxinha Champanhe',10.00,3.50,'premium','kit-simples','Kit com touca simples de cetim e xuxinhas na cor champanhe. Protege os fios à noite e prende o cabelo sem marcar durante o dia.',10,'img/criativos/c-kit-simples-champanhe.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],71),
  ('kit-reg-petroleo-prata','Kit Dupla com Reguladora + Xuxinha Petróleo e Prata',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (petróleo e prata) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-petroleo-e-prata.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],121),
  ('modelador-preto','Modelador de cachos Preto + 2 Xuxinhas',10.00,6.50,'acessorios','modelador','Modelador de cachos de cetim na cor preto + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.',10,'img/criativos/c-modelador-preto.webp','{}'::text[],'{}'::text[],131),
  ('kit-reg-chocolate-nude','Kit Dupla com Reguladora + Xuxinha Chocolate e Nude',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (chocolate e nude) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-chocolate-e-nude.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],122),
  ('kit-reg-pink-perola','Kit Dupla com Reguladora + Xuxinha Pink e Pérola',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (pink e pérola) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-pink-e-perola.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],123),
  ('kit-reg-roxo-lilas','Kit Dupla com Reguladora + Xuxinha Roxo e Lilás',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (roxo e lilás) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-roxo-e-lilas.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],124),
  ('modelador-lilas','Modelador de cachos Lilás + 2 Xuxinhas',10.00,6.50,'acessorios','modelador','Modelador de cachos de cetim na cor lilás + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.',10,'img/criativos/c-modelador-lilas.webp','{}'::text[],'{}'::text[],132),
  ('modelador-vinho','Modelador de cachos Vinho + 2 Xuxinhas',10.00,6.50,'acessorios','modelador','Modelador de cachos de cetim na cor vinho + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.',10,'img/criativos/c-modelador-vinho.webp','{}'::text[],'{}'::text[],133),
  ('modelador-rosa','Modelador de cachos Rosa + 2 Xuxinhas',10.00,6.50,'acessorios','modelador','Modelador de cachos de cetim na cor rosa + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.',10,'img/criativos/c-modelador-rosa.webp','{}'::text[],'{}'::text[],134),
  ('kit-reg-esmeralda-pessego','Kit Dupla com Reguladora + Xuxinha Esmeralda e Pêssego',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (esmeralda e pêssego) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-esmeralda-e-pessego.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],125),
  ('kit-reg-preto-champanhe','Kit Dupla com Reguladora + Xuxinha Preto e Champanhe',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (preto e champanhe) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-preto-e-champanhe.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],126),
  ('kit-reg-vinho-nude','Kit Dupla com Reguladora + Xuxinha Vinho e Nude',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (vinho e nude) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-vinho-e-nude.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],127),
  ('kit-simples-chocolate','Kit Touca Simples + Xuxinha Chocolate',10.00,3.50,'premium','kit-simples','Kit com touca simples de cetim e xuxinhas na cor chocolate. Protege os fios à noite e prende o cabelo sem marcar durante o dia.',10,'img/criativos/c-kit-simples-chocolate.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],76),
  ('kit-simples-azul-ceu','Kit Touca Simples + Xuxinha Azul céu',10.00,3.50,'premium','kit-simples','Kit com touca simples de cetim e xuxinhas na cor azul céu. Protege os fios à noite e prende o cabelo sem marcar durante o dia.',10,'img/criativos/c-kit-simples-azul-ceu.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],77),
  ('kit-simples-rosa','Kit Touca Simples + Xuxinha Rosa',10.00,3.50,'premium','kit-simples','Kit com touca simples de cetim e xuxinhas na cor rosa. Protege os fios à noite e prende o cabelo sem marcar durante o dia.',10,'img/criativos/c-kit-simples-rosa.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],78),
  ('dupla-faixa-marinho-prata','Touca dupla com faixa Marinho e Prata',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado marinho e o outro prata. Dá para usar dos dois lados. Cetim macio que protege os fios.',10,'img/criativos/c-dupla-faixa-marinho-e-prata.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],102),
  ('dupla-faixa-esmeralda-perola','Touca dupla com faixa Esmeralda e Pérola',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado esmeralda e o outro pérola. Dá para usar dos dois lados. Cetim macio que protege os fios.',10,'img/criativos/c-dupla-faixa-esmeralda-e-perola.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],103),
  ('dupla-faixa-vinho-nude','Touca dupla com faixa Vinho e Nude',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado vinho e o outro nude. Dá para usar dos dois lados. Cetim macio que protege os fios.',10,'img/criativos/c-dupla-faixa-vinho-e-nude.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],104),
  ('faixa-chocolate-nude','Touca com faixa Chocolate ou Nude',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Chocolate ou Nude.',10,'img/criativos/c-faixa-chocolate-e-nude.webp',array['Chocolate','Nude']::text[],array['Padrão','G (cabelo volumoso)']::text[],22),
  ('faixa-roxo-lilas','Touca com faixa Roxo ou Lilás',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Roxo ou Lilás.',10,'img/criativos/c-faixa-roxo-e-lilas.webp',array['Roxo','Lilás']::text[],array['Padrão','G (cabelo volumoso)']::text[],23),
  ('faixa-vinho-rosa','Touca com faixa Vinho ou Rosa',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Vinho ou Rosa.',10,'img/criativos/c-faixa-vinho-e-rosa.webp',array['Vinho','Rosa']::text[],array['Padrão','G (cabelo volumoso)']::text[],24),
  ('reguladora-preto-champanhe','Touca dupla com reguladora Preto e Champanhe',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado preto e o outro champanhe. Cetim macio que protege os fios.',10,'img/criativos/c-reguladora-preto-e-champanhe.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],112),
  ('reguladora-marinho-azul-ceu','Touca dupla com reguladora Marinho e Azul céu',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado marinho e o outro azul céu. Cetim macio que protege os fios.',10,'img/criativos/c-reguladora-marinho-e-azul-ceu.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],113),
  ('reguladora-vinho-rosa','Touca dupla com reguladora Vinho e Rosa',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado vinho e o outro rosa. Cetim macio que protege os fios.',10,'img/criativos/c-reguladora-vinho-e-rosa.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],114),
  ('simples-esmeralda-preto','Touca simples Esmeralda ou Preto',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Esmeralda ou Preto.',10,'img/criativos/c-simples-esmeralda-e-preto.webp',array['Esmeralda','Preto']::text[],array['Padrão','G (cabelo volumoso)']::text[],12),
  ('simples-marinho-azul-ceu','Touca simples Marinho ou Azul céu',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Marinho ou Azul céu.',10,'img/criativos/c-simples-marinho-e-azul-ceu.webp',array['Marinho','Azul céu']::text[],array['Padrão','G (cabelo volumoso)']::text[],13),
  ('simples-vinho-rosa','Touca simples Vinho ou Rosa',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Vinho ou Rosa.',10,'img/criativos/c-simples-vinho-e-rosa.webp',array['Vinho','Rosa']::text[],array['Padrão','G (cabelo volumoso)']::text[],14),
  ('kit-reg-marinho-azul-ceu','Kit Dupla com Reguladora + Xuxinha Marinho e Azul céu',20.00,8.50,'premium','kit-reguladora','Kit com touca dupla face com cordão regulador (marinho e azul céu) e xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.',10,'img/criativos/c-kit-reguladora-marinho-e-azul-ceu.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],128),
  ('modelador-champanhe','Modelador de cachos Champanhe + 2 Xuxinhas',10.00,6.50,'acessorios','modelador','Modelador de cachos de cetim na cor champanhe + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.',10,'img/criativos/c-modelador-champanhe.webp','{}'::text[],'{}'::text[],135)
) as v(codigo,nome,preco,preco_atacado,categoria,linha,descricao,estoque,foto,cores,modelos,ordem)
on conflict (codigo) do nothing;

-- kits simples que ganharam foto nova (criativo)
update public.produtos set foto_url = 'img/criativos/c-kit-simples-esmeralda.webp', nome = 'Kit Touca Simples + Xuxinha Esmeralda', descricao = 'Kit com touca simples de cetim e xuxinhas na cor esmeralda. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', ordem = 72, destaque = true where codigo = 'kit-simples-esmeralda';
update public.produtos set foto_url = 'img/criativos/c-kit-simples-preto.webp', nome = 'Kit Touca Simples + Xuxinha Preto', descricao = 'Kit com touca simples de cetim e xuxinhas na cor preto. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', ordem = 73, destaque = true where codigo = 'kit-simples-preto';
update public.produtos set foto_url = 'img/criativos/c-kit-simples-vinho.webp', nome = 'Kit Touca Simples + Xuxinha Vinho', descricao = 'Kit com touca simples de cetim e xuxinhas na cor vinho. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', ordem = 74, destaque = true where codigo = 'kit-simples-vinho';
update public.produtos set foto_url = 'img/criativos/c-kit-simples-lilas.webp', nome = 'Kit Touca Simples + Xuxinha Lilás', descricao = 'Kit com touca simples de cetim e xuxinhas na cor lilás. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', ordem = 75, destaque = true where codigo = 'kit-simples-lilas';

-- linha (tipo da peça) de cada produto
update public.produtos set linha = case
    when codigo = 'simples' then 'simples'
    when codigo = 'dupla' then 'faixa'
    when codigo = 'xuxinha' then 'xuxinha'
    when codigo = 'kit-touca-xuxinha' then 'kit-simples'
    when codigo like 'kit-simples-%' then 'kit-simples'
    when codigo like 'kit-faixa-%' then 'kit-faixa'
    when codigo like 'kit-reg-%' then 'kit-reguladora'
    when codigo like 'simples-%' then 'simples'
    when codigo like 'faixa-%' then 'faixa'
    when codigo like 'dupla-faixa-%' then 'dupla-faixa'
    when codigo like 'reguladora-%' then 'reguladora'
    when codigo like 'xuxinha-%' then 'xuxinha'
    when codigo like 'modelador-%' then 'modelador'
    else coalesce(linha, codigo) end
 where linha is null or linha = codigo;

-- preços pedidos pelo Kaleb (27/12): varejo / atacado a partir de 10 peças
-- kits = touca + xuxinha somadas ([TROCAR] se o Kaleb definir outro valor)
update public.produtos p set preco = v.preco, preco_atacado = v.atacado, atacado_min = 10, atualizado_em = now()
from (values
  ('simples', 5.00, 2.00), ('faixa', 10.00, 5.00), ('dupla-faixa', 20.00, 10.00), ('reguladora', 15.00, 7.00),
  ('modelador', 10.00, 6.50), ('xuxinha', 5.00, 1.50),
  ('kit-simples', 10.00, 3.50), ('kit-faixa', 15.00, 6.50), ('kit-reguladora', 20.00, 8.50)
) as v(linha, preco, atacado)
where p.linha = v.linha;

-- 27/12 (5): toucas de duas cores com faixa vão para "Dupla com faixa"; kits com dupla com faixa;
-- Monte a sua ganha touca com faixa de uma cor, dupla com reguladora e modelador; estoque maior.
-- kit = preço de varejo da touca + o da xuxinha (regra do Kaleb); atacado = soma dos atacados.
update public.produtos
   set categoria = 'duplas', linha = 'dupla-faixa',
       nome = 'Touca dupla com faixa ' || replace(substr(nome, 17), ' & ', ' e ')
 where codigo like 'faixa-%' and categoria = 'faixa' and nome like 'Touca com Faixa %';
update public.produtos
   set linha = 'kit-dupla-faixa',
       nome = 'Kit Dupla com Faixa + Xuxinha ' || replace(substr(nome, 31), ' & ', ' e ')
 where codigo like 'kit-faixa-%' and nome like 'Kit Touca com Faixa + Xuxinha %';
update public.produtos set linha = 'dupla-faixa', nome = 'Touca Dupla com Faixa' where codigo = 'dupla';

insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, linha, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem)
select v.codigo, v.nome, v.preco, v.atacado, 10, 'monte', v.linha, v.descricao, 500, v.foto,
       (select cores from public.produtos where codigo = 'simples'), v.modelos, v.duas, false, 5
from (values
  ('faixa', 'Touca com Faixa', 10.00, 5.00, 'faixa', 'Touca de cetim com faixa larga da mesma cor. Escolha a cor e monte a sua.', 'img/criativos/c-faixa-roxo-e-lilas.webp', array['Padrão','G (cabelo volumoso)']::text[], false),
  ('reguladora', 'Touca Dupla com Reguladora', 15.00, 7.00, 'reguladora', 'Touca dupla face com cordão regulador: um lado de cada cor, ajusta na medida da cabeça.', 'img/criativos/c-reguladora-roxo-e-lilas.webp', array['Padrão','G (cabelo volumoso)']::text[], true),
  ('modelador', 'Modelador de Cachos', 10.00, 6.50, 'modelador', 'Modelador de cachos de cetim: enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.', 'img/criativos/c-modelador-solo.webp', '{}'::text[], false)
) as v(codigo, nome, preco, atacado, linha, descricao, foto, modelos, duas)
on conflict (codigo) do nothing;

update public.produtos p set preco = v.preco, preco_atacado = v.atacado, atacado_min = 10, atualizado_em = now()
from (values ('dupla-faixa', 20.00, 10.00), ('kit-dupla-faixa', 25.00, 11.50)) as v(linha, preco, atacado)
where p.linha = v.linha;

-- Estoque: os produtos foram criados com 5 a 40 peças, o que travava a compra em 10.
-- Sobe para 500 UMA vez só (a tabela abaixo lembra que já rodou, para não apagar o
-- estoque que o Kaleb ajustar no painel depois). Ninguém de fora lê essa tabela.
create table if not exists public.migracoes_feitas (id text primary key, feito_em timestamptz not null default now());
alter table public.migracoes_feitas enable row level security;
revoke all on public.migracoes_feitas from anon, authenticated;
do $$ begin
  if not exists (select 1 from public.migracoes_feitas where id = '2712-estoque-500') then
    update public.produtos set estoque = 500 where estoque between 1 and 40;
    insert into public.migracoes_feitas (id) values ('2712-estoque-500');
  end if;
end $$;
-- 27/12 (6): pedido do Kaleb: só as imagens da pasta do Drive. As fotos no estilo cenário
-- (img/loja/...) saem da loja; entram 18 criativos novos e as xuxinhas com as artes da pasta.
-- Kits = touca + as 2 xuxinhas da foto: simples 5+5+5 = 15 (atacado 2+1,50+1,50 = 5),
-- dupla com reguladora 15+5+5 = 25 (atacado 7+1,50+1,50 = 10).
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, linha, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem, ativo)
select v.codigo, v.nome, v.preco, v.atacado, 10, v.categoria, v.linha, v.descricao, 500, v.foto, v.cores, v.modelos, false, true, v.ordem, true
from (values
  ('faixa-esmeralda-champanhe','Touca com faixa Esmeralda ou Champanhe',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Esmeralda ou Champanhe.','img/criativos/c-faixa-esmeralda-e-champanhe.webp',array['Esmeralda','Champanhe']::text[],array['Padrão','G (cabelo volumoso)']::text[],31),
  ('dupla-faixa-chocolate-pessego','Touca dupla com faixa Chocolate e Pêssego',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado chocolate e o outro pêssego. Dá para usar dos dois lados. Cetim macio que protege os fios.','img/criativos/c-dupla-faixa-chocolate-e-pessego.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],105),
  ('dupla-faixa-vinho-rosa','Touca dupla com faixa Vinho e Rosa',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado vinho e o outro rosa. Dá para usar dos dois lados. Cetim macio que protege os fios.','img/criativos/c-dupla-faixa-vinho-e-rosa.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],106),
  ('dupla-faixa-roxo-lilas','Touca dupla com faixa Roxo e Lilás',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado roxo e o outro lilás. Dá para usar dos dois lados. Cetim macio que protege os fios.','img/criativos/c-dupla-faixa-roxo-e-lilas.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],107),
  ('dupla-faixa-preto-champanhe','Touca dupla com faixa Preto e Champanhe',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado preto e o outro champanhe. Dá para usar dos dois lados. Cetim macio que protege os fios.','img/criativos/c-dupla-faixa-preto-e-champanhe.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],108),
  ('dupla-faixa-petroleo-azul-ceu','Touca dupla com faixa Petróleo e Azul céu',20.00,10.00,'duplas','dupla-faixa','Touca dupla face com faixa larga: um lado petróleo e o outro azul céu. Dá para usar dos dois lados. Cetim macio que protege os fios.','img/criativos/c-dupla-faixa-petroleo-e-azul-ceu.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],109),
  ('reguladora-pink-perola','Touca dupla com reguladora Pink e Pérola',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado pink e o outro pérola. Cetim macio que protege os fios.','img/criativos/c-reguladora-pink-e-perola.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],115),
  ('reguladora-petroleo-prata','Touca dupla com reguladora Petróleo e Prata',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado petróleo e o outro prata. Cetim macio que protege os fios.','img/criativos/c-reguladora-petroleo-e-prata.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],116),
  ('reguladora-esmeralda-pessego','Touca dupla com reguladora Esmeralda e Pêssego',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado esmeralda e o outro pêssego. Cetim macio que protege os fios.','img/criativos/c-reguladora-esmeralda-e-pessego.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],117),
  ('reguladora-chocolate-nude','Touca dupla com reguladora Chocolate e Nude',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado chocolate e o outro nude. Cetim macio que protege os fios.','img/criativos/c-reguladora-chocolate-e-nude.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],118),
  ('faixa-marinho-azul-ceu','Touca com faixa Marinho ou Azul céu',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Marinho ou Azul céu.','img/criativos/c-faixa-marinho-e-azul-ceu.webp',array['Marinho','Azul céu']::text[],array['Padrão','G (cabelo volumoso)']::text[],32),
  ('faixa-pink-perola','Touca com faixa Pink ou Pérola',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Pink ou Pérola.','img/criativos/c-faixa-pink-e-perola.webp',array['Pink','Pérola']::text[],array['Padrão','G (cabelo volumoso)']::text[],33),
  ('faixa-preto-prata','Touca com faixa Preto ou Prata',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Preto ou Prata.','img/criativos/c-faixa-preto-e-prata.webp',array['Preto','Prata']::text[],array['Padrão','G (cabelo volumoso)']::text[],34),
  ('faixa-caramelo-pessego','Touca com faixa Caramelo ou Pêssego',10.00,5.00,'faixa','faixa','Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Caramelo ou Pêssego.','img/criativos/c-faixa-caramelo-e-pessego.webp',array['Caramelo','Pêssego']::text[],array['Padrão','G (cabelo volumoso)']::text[],35),
  ('reguladora-caramelo-perola','Touca dupla com reguladora Caramelo e Pérola',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado caramelo e o outro pérola. Cetim macio que protege os fios.','img/criativos/c-reguladora-caramelo-e-perola.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],119),
  ('reguladora-lilas-prata','Touca dupla com reguladora Lilás e Prata',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado lilás e o outro prata. Cetim macio que protege os fios.','img/criativos/c-reguladora-lilas-e-prata.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],120),
  ('reguladora-preto-rosa','Touca dupla com reguladora Preto e Rosa',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado preto e o outro rosa. Cetim macio que protege os fios.','img/criativos/c-reguladora-preto-e-rosa.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],121),
  ('reguladora-vinho-nude','Touca dupla com reguladora Vinho e Nude',15.00,7.00,'reguladora','reguladora','Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado vinho e o outro nude. Cetim macio que protege os fios.','img/criativos/c-reguladora-vinho-e-nude.webp','{}'::text[],array['Padrão','G (cabelo volumoso)']::text[],122),
  ('xux-caramelo-preto-chocolate','Xuxinha de cetim Caramelo, Preto ou Chocolate',5.00,1.50,'acessorios','xuxinha','Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: caramelo, preto ou chocolate.','img/vitrine/xuxinha-1.webp',array['Caramelo','Preto','Chocolate']::text[],'{}'::text[],141),
  ('xux-rosa-vinho-nude','Xuxinha de cetim Rosa bebê, Vinho ou Nude',5.00,1.50,'acessorios','xuxinha','Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: rosa bebê, vinho ou nude.','img/vitrine/xuxinha-2.webp',array['Rosa bebê','Vinho','Nude']::text[],'{}'::text[],142),
  ('xux-lilas-pink-pessego','Xuxinha de cetim Lilás, Pink ou Pêssego',5.00,1.50,'acessorios','xuxinha','Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: lilás, pink ou pêssego.','img/vitrine/xuxinha-3.webp',array['Lilás','Pink','Pêssego']::text[],'{}'::text[],143),
  ('xux-esmeralda-champanhe-perola','Xuxinha de cetim Esmeralda, Champanhe ou Pérola',5.00,1.50,'acessorios','xuxinha','Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: esmeralda, champanhe ou pérola.','img/vitrine/xuxinha-4.webp',array['Esmeralda','Champanhe','Pérola']::text[],'{}'::text[],144),
  ('xux-azul-ceu-marinho-prata','Xuxinha de cetim Azul céu, Marinho ou Prata',5.00,1.50,'acessorios','xuxinha','Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: azul céu, marinho ou prata.','img/vitrine/xuxinha-5.webp',array['Azul céu','Marinho','Prata']::text[],'{}'::text[],145)
) as v(codigo, nome, preco, atacado, categoria, linha, descricao, foto, cores, modelos, ordem)
on conflict (codigo) do update set
  nome = excluded.nome, preco = excluded.preco, preco_atacado = excluded.preco_atacado, categoria = excluded.categoria,
  linha = excluded.linha, descricao = excluded.descricao, foto_url = excluded.foto_url, cores = excluded.cores,
  modelos = excluded.modelos, duas_cores = false, ordem = excluded.ordem, ativo = true, atualizado_em = now();

update public.produtos set ativo = false, atualizado_em = now() where foto_url like 'img/loja/%' and ativo;

update public.produtos p set preco = v.preco, preco_atacado = v.atacado, atualizado_em = now()
from (values ('kit-simples', 20.00, 8.00), ('kit-reguladora', 25.00, 10.00)) as v(linha, preco, atacado)
where p.linha = v.linha;
-- 27/12 (7): mais toucas simples: as 8 artes da pasta "Touca simples" viram produtos (escolhe entre as 2 cores).
insert into public.produtos (codigo, nome, preco, preco_atacado, atacado_min, categoria, linha, descricao, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem, ativo)
select v.codigo, v.nome, v.preco, v.atacado, 10, v.categoria, v.linha, v.descricao, 500, v.foto, v.cores, v.modelos, false, true, v.ordem, true
from (values
  ('simples-pink-perola','Touca simples Pink ou Pérola',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Pink ou Pérola.','img/vitrine/simples-1.webp',array['Pink','Pérola']::text[],array['Padrão','G (cabelo volumoso)']::text[],15),
  ('simples-chocolate-caramelo','Touca simples Chocolate ou Caramelo',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Chocolate ou Caramelo.','img/vitrine/simples-2.webp',array['Chocolate','Caramelo']::text[],array['Padrão','G (cabelo volumoso)']::text[],16),
  ('simples-turquesa-pessego','Touca simples Turquesa ou Pêssego',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Turquesa ou Pêssego.','img/vitrine/simples-3.webp',array['Turquesa','Pêssego']::text[],array['Padrão','G (cabelo volumoso)']::text[],17),
  ('simples-preto-prata','Touca simples Preto ou Prata',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Preto ou Prata.','img/vitrine/simples-4.webp',array['Preto','Prata']::text[],array['Padrão','G (cabelo volumoso)']::text[],18),
  ('simples-marinho-azul-ceu-2','Touca simples Marinho ou Azul céu',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Marinho ou Azul céu.','img/vitrine/simples-5.webp',array['Marinho','Azul céu']::text[],array['Padrão','G (cabelo volumoso)']::text[],19),
  ('simples-esmeralda-champanhe','Touca simples Esmeralda ou Champanhe',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Esmeralda ou Champanhe.','img/vitrine/simples-6.webp',array['Esmeralda','Champanhe']::text[],array['Padrão','G (cabelo volumoso)']::text[],20),
  ('simples-lilas-rosa','Touca simples Lilás ou Rosa',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Lilás ou Rosa.','img/vitrine/simples-7.webp',array['Lilás','Rosa']::text[],array['Padrão','G (cabelo volumoso)']::text[],21),
  ('simples-vinho-nude','Touca simples Vinho ou Nude',5.00,2.00,'simples','simples','Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Vinho ou Nude.','img/vitrine/simples-8.webp',array['Vinho','Nude']::text[],array['Padrão','G (cabelo volumoso)']::text[],22)
) as v(codigo, nome, preco, atacado, categoria, linha, descricao, foto, cores, modelos, ordem)
on conflict (codigo) do update set
  nome = excluded.nome, preco = excluded.preco, preco_atacado = excluded.preco_atacado, categoria = excluded.categoria,
  linha = excluded.linha, descricao = excluded.descricao, foto_url = excluded.foto_url, cores = excluded.cores,
  modelos = excluded.modelos, duas_cores = false, ordem = excluded.ordem, ativo = true, atualizado_em = now();


-- ---------------------------------------------------------------------
-- 4. PEDIDOS
-- ---------------------------------------------------------------------
create table if not exists public.pedidos (
  id               uuid primary key default gen_random_uuid(),
  numero           bigint generated always as identity (start with 1001) unique,
  cliente_id       uuid not null references public.clientes(id) on delete restrict,
  vendedor_id      uuid references public.perfis(id) on delete set null,
  origem           text not null default 'painel' check (origem in ('site','painel')),
  status           text not null default 'novo'
                   check (status in ('novo','em_andamento','pronto','enviado','concluido','cancelado')),
  prazo_tipo       text not null default 'flexivel' check (prazo_tipo in ('flexivel','data')),
  prazo_entrega    date,
  entrega_em       timestamptz,             -- horário combinado (vai para o Google Agenda)
  prioridade       boolean not null default false,
  local_entrega    text check (local_entrega in ('fortaleza','fora')),
  cidade           text check (char_length(cidade) <= 80),
  pagamento        text check (pagamento in ('Pix','Cartão','Boleto','Dinheiro')),
  observacoes      text check (char_length(observacoes) <= 1000),
  total            numeric(10,2) not null default 0,   -- calculado pelo banco
  google_evento_id text,
  concluido_em     timestamptz,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  check (prazo_tipo = 'flexivel' or prazo_entrega is not null)
);
-- Atualiza o banco de novembro: status novos, entrega e rastreio
alter table public.pedidos drop constraint if exists pedidos_status_check;
update public.pedidos set status = 'em_andamento' where status = 'atrasado';
alter table public.pedidos add constraint pedidos_status_check
  check (status in ('novo','em_andamento','pronto','enviado','concluido','cancelado'));
alter table public.pedidos alter column status set default 'novo';
alter table public.pedidos add column if not exists entrega_tipo     text check (entrega_tipo in ('retirada','entrega_local','envio'));
alter table public.pedidos add column if not exists endereco_entrega text check (char_length(endereco_entrega) <= 400);
alter table public.pedidos add column if not exists codigo_rastreio  text check (char_length(codigo_rastreio) <= 40);
alter table public.pedidos add column if not exists enviado_em       timestamptz;
alter table public.pedidos add column if not exists estoque_baixado  boolean not null default true;
-- 23/12: pagar agora ou ao receber, e as etapas que a cliente acompanha
alter table public.pedidos add column if not exists pagamento_quando text check (pagamento_quando in ('agora','na_entrega'));
alter table public.pedidos add column if not exists producao_em      timestamptz;
alter table public.pedidos add column if not exists pronto_em        timestamptz;
-- 26/12: pagamento pelo próprio site, pelo Banco Inter (Pix e boleto). Quem marca "pago" é só
-- o servidor (Edge Function), depois de conferir a cobrança direto na API do Inter.
alter table public.pedidos add column if not exists pagamento_status text
  check (pagamento_status in ('pendente','aprovado','recusado','expirado','estornado'));
alter table public.pedidos add column if not exists pagamento_id      text check (char_length(pagamento_id) <= 40);
alter table public.pedidos add column if not exists pagamento_detalhe text check (char_length(pagamento_detalhe) <= 120);
alter table public.pedidos add column if not exists pago_em           timestamptz;
-- chave secreta de cada pedido: só quem fez o pedido (o navegador dela) pode pagar e ver o status
alter table public.pedidos add column if not exists chave             uuid not null default gen_random_uuid();
create index if not exists idx_pedidos_pag_pendente on public.pedidos (criado_em) where pagamento_status = 'pendente';

create index if not exists idx_pedidos_criado   on public.pedidos (criado_em desc);
create index if not exists idx_pedidos_status   on public.pedidos (status);
create index if not exists idx_pedidos_cliente  on public.pedidos (cliente_id);
create index if not exists idx_pedidos_vendedor on public.pedidos (vendedor_id);

-- ---------------------------------------------------------------------
-- 5. ITENS DO PEDIDO
-- ---------------------------------------------------------------------
create table if not exists public.itens_pedido (
  id            uuid primary key default gen_random_uuid(),
  pedido_id     uuid not null references public.pedidos(id) on delete cascade,
  produto_id    uuid references public.produtos(id) on delete set null,
  produto_nome  text not null check (char_length(produto_nome) between 1 and 80),
  cor           text check (char_length(cor) <= 60),
  cor2          text check (char_length(cor2) <= 60),
  qtd           int not null check (qtd between 1 and 999),
  atacado       boolean not null default false,
  modelo        text check (char_length(modelo) <= 60),
  preco_unit    numeric(10,2) not null default 0 check (preco_unit >= 0),
  subtotal      numeric(12,2) generated always as (qtd * preco_unit) stored,
  criado_em     timestamptz not null default now()
);
alter table public.itens_pedido add column if not exists modelo text check (char_length(modelo) <= 60);
create index if not exists idx_itens_pedido on public.itens_pedido (pedido_id);

-- ---------------------------------------------------------------------
-- 6. BOLETOS (arquivo fica no Google Drive)
-- ---------------------------------------------------------------------
create table if not exists public.boletos (
  id             uuid primary key default gen_random_uuid(),
  pedido_id      uuid references public.pedidos(id) on delete set null,
  cliente_id     uuid references public.clientes(id) on delete set null,
  valor          numeric(10,2) not null check (valor >= 0),
  vencimento     date not null,
  status         text not null default 'pendente'
                 check (status in ('pendente','pago','vencido','cancelado')),
  nome_arquivo   text check (char_length(nome_arquivo) <= 120),
  drive_file_id  text,
  drive_link     text check (drive_link is null or drive_link like 'https://%'),
  criado_por     uuid references public.perfis(id) on delete set null,
  criado_em      timestamptz not null default now()
);
create index if not exists idx_boletos_pedido on public.boletos (pedido_id);

-- ---------------------------------------------------------------------
-- 7. CONEXÃO COM O GOOGLE (só as Edge Functions leem, via service_role)
-- ---------------------------------------------------------------------
create table if not exists public.google_conexao (
  id             int primary key default 1 check (id = 1),
  email          text,
  refresh_token  text not null,
  calendar_id    text not null default 'primary',
  drive_pasta_id text,
  conectado_em   timestamptz not null default now()
);

create table if not exists public.oauth_estados (
  state      text primary key,
  user_id    uuid not null,
  criado_em  timestamptz not null default now()
);

-- =====================================================================
-- REGRAS DE NEGÓCIO NO BANCO (o front não decide preço nem total)
-- =====================================================================

-- Preço do item: vem do catálogo. Atacado vale quando o pedido tem atacado_min peças
-- ou mais da mesma linha (tipo de peça), somando as cores (e nunca deixa mais caro).
-- Só admin pode dar um preço diferente.
create or replace function public.definir_preco_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p public.produtos%rowtype;
  preco_catalogo numeric(10,2);
  v_linha_qtd int;
begin
  if new.produto_id is not null then
    select * into p from public.produtos where id = new.produto_id;
    if not found then raise exception 'Produto não encontrado.'; end if;
    preco_catalogo := p.preco;
    -- atacado é automático: soma esta linha + as outras peças do mesmo tipo no pedido
    select new.qtd + coalesce(sum(i.qtd), 0) into v_linha_qtd
      from public.itens_pedido i join public.produtos pr on pr.id = i.produto_id
     where i.pedido_id = new.pedido_id and i.id <> new.id
       and coalesce(pr.linha, pr.codigo) = coalesce(p.linha, p.codigo);
    new.atacado := p.preco_atacado is not null and v_linha_qtd >= p.atacado_min;
    if new.atacado then
      preco_catalogo := least(p.preco_atacado, p.preco);
    end if;
    if new.produto_nome is null or new.produto_nome = '' then new.produto_nome := p.nome; end if;
    -- admin pode ajustar o preço (desconto, frete embutido etc.)
    if not public.eh_admin() or new.preco_unit is null or new.preco_unit = 0 then
      new.preco_unit := preco_catalogo;
    end if;
  elsif not public.eh_admin() then
    raise exception 'Escolha um produto do catálogo.';
  end if;
  return new;
end $$;

drop trigger if exists tg_preco_item on public.itens_pedido;
create trigger tg_preco_item before insert or update on public.itens_pedido
  for each row execute function public.definir_preco_item();

-- Total do pedido = soma dos itens, sempre recalculado no banco.
create or replace function public.ajustar_pedido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.total := 0;
  else
    new.total := coalesce((select sum(subtotal) from public.itens_pedido where pedido_id = new.id), 0);
  end if;
  -- guarda quando cada etapa começou (aparece no "Acompanhe seu pedido")
  if new.status in ('em_andamento','pronto','enviado','concluido') and new.producao_em is null then
    new.producao_em := now();
  end if;
  if new.status in ('pronto','enviado','concluido') and new.pronto_em is null then
    new.pronto_em := now();
  end if;
  if new.status = 'enviado' and (tg_op = 'INSERT' or old.status is distinct from 'enviado') then
    new.enviado_em := coalesce(new.enviado_em, now());
  end if;
  if new.status = 'concluido' and (tg_op = 'INSERT' or old.status is distinct from 'concluido') then
    new.concluido_em := now();
  elsif new.status <> 'concluido' then
    new.concluido_em := null;
  end if;
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists tg_ajustar_pedido on public.pedidos;
create trigger tg_ajustar_pedido before insert or update on public.pedidos
  for each row execute function public.ajustar_pedido();

create or replace function public.itens_mudaram()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- "toca" o pedido para o gatilho acima recalcular o total
  update public.pedidos set atualizado_em = now()
   where id = coalesce(new.pedido_id, old.pedido_id);
  if tg_op = 'UPDATE' and new.pedido_id is distinct from old.pedido_id then
    update public.pedidos set atualizado_em = now() where id = old.pedido_id;
  end if;
  return null;
end $$;

drop trigger if exists tg_itens_mudaram on public.itens_pedido;
create trigger tg_itens_mudaram after insert or update or delete on public.itens_pedido
  for each row execute function public.itens_mudaram();

-- Vendedor não pode passar o pedido para outra pessoa.
create or replace function public.proteger_vendedor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.eh_admin()
     and new.vendedor_id is distinct from old.vendedor_id then
    raise exception 'Só um admin pode mudar o responsável do pedido.';
  end if;
  return new;
end $$;

drop trigger if exists tg_proteger_vendedor on public.pedidos;
create trigger tg_proteger_vendedor before update on public.pedidos
  for each row execute function public.proteger_vendedor();

-- ---------------------------------------------------------------------
-- ESTOQUE: baixa sozinho quando um item entra num pedido, volta quando
-- o item sai ou o pedido é cancelado, e baixa de novo se o pedido for
-- reaberto. Se faltar peça, o banco recusa com uma mensagem clara.
-- ---------------------------------------------------------------------
create or replace function public.mexer_estoque(p_produto uuid, p_delta int)
returns void language plpgsql security definer set search_path = public as $$
declare v_estoque int; v_nome text;
begin
  if p_produto is null or p_delta = 0 then return; end if;
  update public.produtos set estoque = estoque + p_delta, atualizado_em = now()
   where id = p_produto and estoque + p_delta >= 0
  returning estoque into v_estoque;
  if not found then
    select estoque, nome into v_estoque, v_nome from public.produtos where id = p_produto;
    if found then
      raise exception 'Estoque insuficiente de %: restam % peça(s).', v_nome, v_estoque;
    end if;
  end if;
end $$;
revoke all on function public.mexer_estoque(uuid, int) from public, anon, authenticated;

create or replace function public.estoque_itens()
returns trigger language plpgsql security definer set search_path = public as $$
declare ativo_antigo boolean; ativo_novo boolean;
begin
  if tg_op in ('UPDATE','DELETE') then
    select status <> 'cancelado' into ativo_antigo from public.pedidos where id = old.pedido_id;
    if coalesce(ativo_antigo, false) then perform public.mexer_estoque(old.produto_id, old.qtd); end if;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    select status <> 'cancelado' into ativo_novo from public.pedidos where id = new.pedido_id;
    if coalesce(ativo_novo, false) then perform public.mexer_estoque(new.produto_id, -new.qtd); end if;
  end if;
  return null;
end $$;

drop trigger if exists tg_estoque_itens on public.itens_pedido;
create trigger tg_estoque_itens after insert or delete or update of qtd, produto_id, pedido_id on public.itens_pedido
  for each row execute function public.estoque_itens();

create or replace function public.estoque_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare i record; sinal int;
begin
  if (old.status = 'cancelado') = (new.status = 'cancelado') then return new; end if;
  sinal := case when new.status = 'cancelado' then 1 else -1 end;  -- cancelou devolve, reabriu baixa
  for i in select produto_id, qtd from public.itens_pedido where pedido_id = new.id loop
    perform public.mexer_estoque(i.produto_id, sinal * i.qtd);
  end loop;
  return new;
end $$;

drop trigger if exists tg_estoque_status on public.pedidos;
create trigger tg_estoque_status after update of status on public.pedidos
  for each row execute function public.estoque_status();

-- painel antigo chamava esta função; agora "atrasado" é calculado na tela
drop function if exists public.marcar_atrasados();

-- =====================================================================
-- PEDIDO VINDO DO SITE (chamado pela anon key, sem login)
-- =====================================================================
-- Pedido do site sem pagamento: Pix e cartão valem 1 hora, boleto 4 dias.
-- Depois disso o pedido é cancelado e o estoque volta (gatilho tg_estoque_status).
create or replace function public.expirar_pedidos_pendentes()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('nuvella.pagamento', '1', true);
  update public.pedidos set status = 'cancelado', pagamento_status = 'expirado'
   where origem = 'site' and pagamento_status = 'pendente' and status = 'novo'
     and criado_em < now() - case when pagamento = 'Boleto' then interval '4 days' else interval '1 hour' end;
  get diagnostics n = row_count;
  perform set_config('nuvella.pagamento', '', true);
  return n;
end $$;
revoke all on function public.expirar_pedidos_pendentes() from public, anon, authenticated;

-- Só o servidor de pagamento (service_role) ou a administradora mexem nos dados do pagamento.
create or replace function public.proteger_pagamento()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('nuvella.pagamento', true), '') = '1'
     or coalesce(auth.role(), '') = 'service_role' or public.eh_admin() then
    return new;
  end if;
  new.pagamento_status := old.pagamento_status;
  new.pagamento_id := old.pagamento_id;
  new.pagamento_detalhe := old.pagamento_detalhe;
  new.pago_em := old.pago_em;
  new.chave := old.chave;
  return new;
end $$;
drop trigger if exists tg_proteger_pagamento on public.pedidos;
create trigger tg_proteger_pagamento before update on public.pedidos
  for each row execute function public.proteger_pagamento();

-- O site pergunta "já pagou?" com nº + chave secreta do pedido. Devolve só o status.
create or replace function public.status_pagamento(p_numero bigint, p_chave uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_p public.pedidos%rowtype;
begin
  perform public.expirar_pedidos_pendentes();
  select * into v_p from public.pedidos where numero = p_numero and chave = p_chave;
  if not found then return null; end if;
  return jsonb_build_object('numero', v_p.numero, 'pagamento', v_p.pagamento,
                            'pagamento_status', v_p.pagamento_status, 'status', v_p.status);
end $$;
revoke all on function public.status_pagamento(bigint, uuid) from public;
grant execute on function public.status_pagamento(bigint, uuid) to anon, authenticated;

create or replace function public.criar_pedido_site(dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_nome      text := btrim(coalesce(dados->>'nome', ''));
  v_zap       text := regexp_replace(coalesce(dados->>'whatsapp', ''), '\D', '', 'g');
  v_email     text := nullif(lower(btrim(coalesce(dados->>'email', ''))), '');
  v_entrega   text := coalesce(nullif(dados->>'entrega_tipo', ''), 'entrega_local');
  v_end       jsonb := coalesce(dados->'endereco', '{}'::jsonb);
  v_cep       text := nullif(regexp_replace(coalesce(v_end->>'cep', ''), '\D', '', 'g'), '');
  v_rua       text := nullif(btrim(coalesce(v_end->>'logradouro', '')), '');
  v_num       text := nullif(btrim(coalesce(v_end->>'numero', '')), '');
  v_compl     text := nullif(btrim(coalesce(v_end->>'complemento', '')), '');
  v_bairro    text := nullif(btrim(coalesce(v_end->>'bairro', '')), '');
  v_cidade    text := nullif(btrim(coalesce(v_end->>'cidade', '')), '');
  v_uf        text := nullif(upper(btrim(coalesce(v_end->>'uf', ''))), '');
  v_endereco  text;
  v_pag       text := nullif(dados->>'pagamento', '');
  v_quando    text := nullif(dados->>'pagamento_quando', '');
  v_obs       text := nullif(btrim(coalesce(dados->>'observacoes', '')), '');
  v_itens     jsonb := coalesce(dados->'itens', '[]'::jsonb);
  v_cliente   uuid;
  v_pedido    public.pedidos%rowtype;
  v_item      jsonb;
  v_prod      public.produtos%rowtype;
  v_qtd       int;
  v_cor       text; v_cor2 text; v_modelo text;
begin
  -- honeypot: campo escondido que só robô preenche
  if coalesce(dados->>'site', '') <> '' then raise exception 'Pedido recusado.'; end if;
  -- pedidos antigos sem pagamento devolvem o estoque antes de reservar o novo
  perform public.expirar_pedidos_pendentes();

  -- limite contra spam: 30 pedidos do site a cada 10 min no total
  if (select count(*) from public.pedidos
       where origem = 'site' and criado_em > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitos pedidos agora. Tente de novo em alguns minutos.';
  end if;

  -- dados da cliente
  if char_length(v_nome) not between 2 and 80 then raise exception 'Escreva seu nome (2 a 80 letras).'; end if;
  if char_length(v_zap) in (10, 11) then v_zap := '55' || v_zap; end if;
  if v_zap !~ '^55[0-9]{10,11}$' then
    raise exception 'WhatsApp inválido. Use DDD + número, ex: (85) 99999-9999.';
  end if;
  if v_email is null then raise exception 'Escreva seu e-mail: o comprovante e o boleto chegam nele.'; end if;
  if (char_length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'E-mail inválido.';
  end if;
  if (select count(*) from public.pedidos p join public.clientes c on c.id = p.cliente_id
       where c.whatsapp = v_zap and p.origem = 'site'
         and p.criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Você já enviou vários pedidos agora. Fale com a gente no WhatsApp.';
  end if;

  -- entrega
  -- a loja não faz mais retirada no ateliê (pedido do Kaleb, 23/12)
  -- 30/12: entrega em todo o Ceará (antes era só Fortaleza)
  if v_entrega <> 'entrega_local' then raise exception 'No momento entregamos só no Ceará.'; end if;
  if coalesce(v_uf, 'CE') <> 'CE' then raise exception 'No momento entregamos só no Ceará.'; end if;
  v_uf := 'CE';
  if v_cep is not null and v_cep !~ '^6[0-3][0-9]{6}$' then raise exception 'Esse CEP não é do Ceará.'; end if;
  if v_entrega <> 'retirada' then
    if v_rua is null or v_num is null or v_bairro is null or v_cidade is null then
      raise exception 'Preencha o endereço de entrega: rua, número, bairro e cidade.';
    end if;
    if v_entrega = 'envio' and (v_cep is null or v_cep !~ '^[0-9]{8}$') then raise exception 'CEP inválido (8 números).'; end if;
    if v_uf is not null and v_uf !~ '^[A-Z]{2}$' then raise exception 'Estado inválido (use a sigla, ex: CE).'; end if;
    if char_length(v_rua) > 120 or char_length(v_num) > 20 or char_length(coalesce(v_compl,'')) > 80
       or char_length(v_bairro) > 80 or char_length(v_cidade) > 80 then
      raise exception 'Endereço muito longo.';
    end if;
    v_endereco := concat_ws(', ', v_rua, v_num, v_compl, v_bairro, v_cidade || coalesce(' - ' || v_uf, ''),
                            case when v_cep is not null then 'CEP ' || substr(v_cep,1,5) || '-' || substr(v_cep,6) end);
  end if;
  -- 26/12: pagamento sempre pelo site, antes da produção
  -- 26/12 (tarde): pelo Banco Inter, só Pix e boleto (o Inter não tem cartão para site)
  if v_pag is null or v_pag not in ('Pix', 'Boleto') then raise exception 'Escolha Pix ou boleto.'; end if;
  v_quando := 'agora';
  if char_length(v_obs) > 1000 then v_obs := left(v_obs, 1000); end if;
  if jsonb_typeof(v_itens) <> 'array' or jsonb_array_length(v_itens) not between 1 and 30 then
    raise exception 'O carrinho precisa ter de 1 a 30 itens.';
  end if;

  -- cliente: reaproveita pelo WhatsApp e só completa o que estiver vazio
  insert into public.clientes (nome, whatsapp, email, cep, logradouro, numero, complemento, bairro, cidade, uf)
  values (v_nome, v_zap, v_email, v_cep, v_rua, v_num, v_compl, v_bairro, v_cidade, v_uf)
  on conflict (whatsapp) do update set
     email = coalesce(public.clientes.email, excluded.email),
     cep = coalesce(public.clientes.cep, excluded.cep),
     logradouro = coalesce(public.clientes.logradouro, excluded.logradouro),
     numero = coalesce(public.clientes.numero, excluded.numero),
     complemento = coalesce(public.clientes.complemento, excluded.complemento),
     bairro = coalesce(public.clientes.bairro, excluded.bairro),
     cidade = coalesce(public.clientes.cidade, excluded.cidade),
     uf = coalesce(public.clientes.uf, excluded.uf)
  returning id into v_cliente;

  insert into public.pedidos (cliente_id, origem, status, prazo_tipo, entrega_tipo, endereco_entrega,
                              local_entrega, cidade, pagamento, pagamento_quando, pagamento_status, observacoes)
  values (v_cliente, 'site', 'novo', 'flexivel', v_entrega, v_endereco,
          case when translate(lower(coalesce(v_cidade, '')), 'áàâãéêíóôõúç', 'aaaaeeiooouc') = 'fortaleza' then 'fortaleza' else 'fora' end,
          v_cidade, v_pag, v_quando, 'pendente', v_obs)
  returning * into v_pedido;

  for v_item in select * from jsonb_array_elements(v_itens) loop
    select * into v_prod from public.produtos where codigo = v_item->>'codigo' and ativo;
    if not found then raise exception 'Produto indisponível: %', left(coalesce(v_item->>'codigo', '?'), 40); end if;
    begin v_qtd := (v_item->>'qtd')::int; exception when others then raise exception 'Quantidade inválida.'; end;
    if v_qtd is null or v_qtd not between 1 and 50 then raise exception 'O limite é de 50 unidades por produto.'; end if;

    v_cor := left(nullif(btrim(coalesce(v_item->>'cor', '')), ''), 60);
    v_cor2 := case when v_prod.duas_cores then left(nullif(btrim(coalesce(v_item->>'cor2', '')), ''), 60) end;
    v_modelo := left(nullif(btrim(coalesce(v_item->>'modelo', '')), ''), 60);
    if v_prod.categoria = 'monte' then
      -- Monte a sua (28/12): a cliente escreve a cor que precisa (texto curto, sem símbolos perigosos)
      if v_cor is null or char_length(v_cor) not between 2 and 40 or v_cor ~ '[<>{}"`;\\]' or v_cor ~ '^[=+@-]' then
        raise exception 'Escreva a cor que você precisa para %.', v_prod.nome;
      end if;
      if v_prod.duas_cores and (v_cor2 is null or char_length(v_cor2) not between 2 and 40 or v_cor2 ~ '[<>{}"`;\\]' or v_cor2 ~ '^[=+@-]') then
        raise exception 'Escreva a segunda cor de %.', v_prod.nome;
      end if;
    elsif cardinality(v_prod.cores) > 0 then
      if v_cor is null or not (v_cor = any(v_prod.cores)) then raise exception 'Escolha uma cor válida para %.', v_prod.nome; end if;
      if v_prod.duas_cores and (v_cor2 is null or not (v_cor2 = any(v_prod.cores))) then
        raise exception 'Escolha a cor da faixa de %.', v_prod.nome;
      end if;
    else
      v_cor := null;
    end if;
    if cardinality(v_prod.modelos) > 0 then
      if v_modelo is null or not (v_modelo = any(v_prod.modelos)) then raise exception 'Escolha o modelo de %.', v_prod.nome; end if;
    else
      v_modelo := null;
    end if;

    -- preço vem do catálogo (gatilho tg_preco_item); estoque baixa no gatilho tg_estoque_itens
    insert into public.itens_pedido (pedido_id, produto_id, produto_nome, cor, cor2, modelo, qtd)
    values (v_pedido.id, v_prod.id, v_prod.nome, v_cor, v_cor2, v_modelo, v_qtd);
  end loop;
  -- com todos os itens gravados, recalcula o preço: o atacado soma as cores da mesma linha
  update public.itens_pedido set preco_unit = 0 where pedido_id = v_pedido.id;
  select * into v_pedido from public.pedidos where id = v_pedido.id;
  return jsonb_build_object(
    'numero', v_pedido.numero,
    'chave', v_pedido.chave,
    'total', v_pedido.total,
    'itens', (select jsonb_agg(jsonb_build_object('produto', produto_nome, 'cor', cor, 'cor2', cor2, 'modelo', modelo,
                                                  'qtd', qtd, 'preco_unit', preco_unit, 'subtotal', subtotal) order by criado_em)
                from public.itens_pedido where pedido_id = v_pedido.id)
  );
end $$;

-- Vitrine "Mais vendidos": só o código e a quantidade, nada de cliente.
create or replace function public.mais_vendidos(n int default 4)
returns table (codigo text, vendidos bigint)
language sql stable security definer set search_path = public as $$
  select pr.codigo, sum(i.qtd)::bigint
    from public.itens_pedido i
    join public.pedidos  p  on p.id = i.pedido_id and p.status <> 'cancelado'
                           and p.criado_em > now() - interval '120 days'
    join public.produtos pr on pr.id = i.produto_id and pr.ativo
   group by pr.codigo
   order by 2 desc
   limit least(greatest(coalesce(n, 4), 1), 12);
$$;

-- =====================================================================
-- PLANILHA AUTOMÁTICA (uma linha por item; respeita o RLS de quem lê)
-- =====================================================================
drop view if exists public.planilha_pedidos;
create view public.planilha_pedidos
with (security_invoker = true) as
select
  p.numero                 as numero_pedido,
  p.criado_em              as data_pedido,
  c.nome                   as cliente,
  i.produto_nome           as produto,
  concat_ws(' / ', i.cor, i.cor2) as cor,
  i.modelo                 as modelo,
  i.qtd                    as quantidade,
  i.preco_unit             as valor_unitario,
  i.subtotal               as valor,
  p.status,
  p.prazo_entrega,
  p.origem
from public.itens_pedido i
join public.pedidos  p on p.id = i.pedido_id
join public.clientes c on c.id = p.cliente_id;

-- Faturamento mensal conferido no banco (não conta cancelados).
create or replace function public.resumo_mensal(meses int default 12)
returns table (mes date, faturamento numeric, concluido numeric, em_aberto numeric, pedidos bigint)
language sql stable security invoker set search_path = public as $$
  with m as (
    select generate_series(
      date_trunc('month', now() at time zone 'America/Fortaleza') - make_interval(months => greatest(meses, 1) - 1),
      date_trunc('month', now() at time zone 'America/Fortaleza'),
      interval '1 month')::date as mes
  )
  select m.mes,
         coalesce(sum(p.total) filter (where p.status <> 'cancelado'), 0),
         coalesce(sum(p.total) filter (where p.status = 'concluido'), 0),
         coalesce(sum(p.total) filter (where p.status in ('novo','em_andamento','pronto','enviado')), 0),
         count(p.id) filter (where p.status <> 'cancelado')
    from m
    left join public.pedidos p
      on date_trunc('month', p.criado_em at time zone 'America/Fortaleza')::date = m.mes
   group by m.mes
   order by m.mes;
$$;

-- =====================================================================
-- RLS — TODAS AS TABELAS
-- =====================================================================
alter table public.perfis         enable row level security;
alter table public.clientes       enable row level security;
alter table public.produtos       enable row level security;
alter table public.pedidos        enable row level security;
alter table public.itens_pedido   enable row level security;
alter table public.boletos        enable row level security;
alter table public.google_conexao enable row level security;
alter table public.oauth_estados  enable row level security;

-- perfis: cada um vê o seu; admin vê e edita todos
drop policy if exists perfis_ler    on public.perfis;
drop policy if exists perfis_editar on public.perfis;
create policy perfis_ler    on public.perfis for select to authenticated
  using (id = auth.uid() or public.eh_admin());
create policy perfis_editar on public.perfis for update to authenticated
  using (id = auth.uid() or public.eh_admin())
  with check (id = auth.uid() or public.eh_admin());

-- clientes: equipe lê, cadastra e edita; só admin apaga
drop policy if exists clientes_ler     on public.clientes;
drop policy if exists clientes_criar   on public.clientes;
drop policy if exists clientes_editar  on public.clientes;
drop policy if exists clientes_apagar  on public.clientes;
create policy clientes_ler    on public.clientes for select to authenticated using (public.eh_equipe());
create policy clientes_criar  on public.clientes for insert to authenticated with check (public.eh_equipe());
create policy clientes_editar on public.clientes for update to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());
create policy clientes_apagar on public.clientes for delete to authenticated using (public.eh_admin());

-- produtos: o site (anon) lê só os ativos; equipe lê todos; admin edita
drop policy if exists produtos_site   on public.produtos;
drop policy if exists produtos_equipe on public.produtos;
drop policy if exists produtos_admin  on public.produtos;
create policy produtos_site   on public.produtos for select to anon using (ativo);
create policy produtos_equipe on public.produtos for select to authenticated using (ativo or public.eh_equipe());
create policy produtos_admin  on public.produtos for all to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

-- pedidos: admin vê tudo; vendedor só os próprios
drop policy if exists pedidos_ler    on public.pedidos;
drop policy if exists pedidos_criar  on public.pedidos;
drop policy if exists pedidos_editar on public.pedidos;
drop policy if exists pedidos_apagar on public.pedidos;
create policy pedidos_ler on public.pedidos for select to authenticated
  using (public.eh_admin() or (public.eh_equipe() and vendedor_id = auth.uid()));
create policy pedidos_criar on public.pedidos for insert to authenticated
  with check (origem = 'painel' and (public.eh_admin() or (public.eh_equipe() and vendedor_id = auth.uid())));
create policy pedidos_editar on public.pedidos for update to authenticated
  using (public.eh_admin() or (public.eh_equipe() and vendedor_id = auth.uid()))
  with check (public.eh_admin() or (public.eh_equipe() and vendedor_id = auth.uid()));
create policy pedidos_apagar on public.pedidos for delete to authenticated using (public.eh_admin());

-- itens: seguem o pedido
drop policy if exists itens_ler    on public.itens_pedido;
drop policy if exists itens_gravar on public.itens_pedido;
create policy itens_ler on public.itens_pedido for select to authenticated
  using (exists (select 1 from public.pedidos p where p.id = pedido_id));
create policy itens_gravar on public.itens_pedido for all to authenticated
  using (exists (select 1 from public.pedidos p where p.id = pedido_id))
  with check (exists (select 1 from public.pedidos p where p.id = pedido_id));

-- boletos: admin tudo; vendedor lê os boletos dos próprios pedidos
drop policy if exists boletos_ler   on public.boletos;
drop policy if exists boletos_admin on public.boletos;
create policy boletos_ler on public.boletos for select to authenticated
  using (public.eh_admin() or exists (select 1 from public.pedidos p where p.id = pedido_id));
create policy boletos_admin on public.boletos for all to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

-- google_conexao e oauth_estados: RLS ligado e NENHUMA política =
-- ninguém lê pelo navegador. Só a service_role (Edge Function) acessa.

-- Permissões de base: o site (anon) não toca nas tabelas
revoke all on public.perfis, public.clientes, public.pedidos, public.itens_pedido,
              public.boletos, public.google_conexao, public.oauth_estados,
              public.planilha_pedidos from anon;
revoke all on public.google_conexao, public.oauth_estados from authenticated;
revoke all on public.produtos from anon;
grant select (id, codigo, nome, preco, preco_atacado, atacado_min, ativo, descricao, categoria, linha, estoque, foto_url, cores, modelos, duas_cores, destaque, ordem) on public.produtos to anon;

revoke all on function public.criar_pedido_site(jsonb) from public;
grant execute on function public.criar_pedido_site(jsonb) to anon, authenticated;
revoke all on function public.mais_vendidos(int) from public;
grant execute on function public.mais_vendidos(int) to anon, authenticated;
revoke all on function public.resumo_mensal(int) from public, anon;
grant execute on function public.resumo_mensal(int) to authenticated;

-- =====================================================================
-- ACOMPANHE SEU PEDIDO (a cliente informa nº do pedido + WhatsApp)
-- Devolve só a situação, as datas das etapas e os itens. Nada de
-- endereço, e-mail ou dados de outras clientes.
-- =====================================================================
create or replace function public.acompanhar_pedido(p_numero bigint, p_whatsapp text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_zap text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
  v_p   public.pedidos%rowtype;
begin
  if char_length(v_zap) in (10, 11) then v_zap := '55' || v_zap; end if;
  if p_numero is null or v_zap !~ '^55[0-9]{10,11}$' then return null; end if;
  select p.* into v_p from public.pedidos p join public.clientes c on c.id = p.cliente_id
   where p.numero = p_numero and c.whatsapp = v_zap;
  if not found then return null; end if;   -- mesma resposta para "não existe" e "WhatsApp errado"
  return jsonb_build_object(
    'numero', v_p.numero, 'status', v_p.status, 'total', v_p.total,
    'entrega_tipo', v_p.entrega_tipo, 'codigo_rastreio', v_p.codigo_rastreio,
    'pagamento', v_p.pagamento, 'pagamento_quando', v_p.pagamento_quando, 'pagamento_status', v_p.pagamento_status,
    'criado_em', v_p.criado_em, 'producao_em', v_p.producao_em, 'pronto_em', v_p.pronto_em,
    'enviado_em', v_p.enviado_em, 'concluido_em', v_p.concluido_em, 'prazo_entrega', v_p.prazo_entrega,
    'itens', (select jsonb_agg(jsonb_build_object('produto', produto_nome, 'qtd', qtd, 'cor', cor, 'cor2', cor2, 'modelo', modelo) order by criado_em)
                from public.itens_pedido where pedido_id = v_p.id)
  );
end $$;
revoke all on function public.acompanhar_pedido(bigint, text) from public;
grant execute on function public.acompanhar_pedido(bigint, text) to anon, authenticated;

-- =====================================================================
-- OPINIÕES DAS CLIENTES (enviadas pelo site, aparecem na hora;
-- o admin esconde pelo painel se precisar)
-- =====================================================================
create table if not exists public.avaliacoes_loja (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (char_length(nome) between 2 and 60),
  cidade      text check (char_length(cidade) <= 60),
  nota        smallint not null check (nota between 1 and 5),
  comentario  text not null check (char_length(comentario) between 10 and 600),
  produto     text check (char_length(produto) <= 80),
  publicado   boolean not null default true,
  criado_em   timestamptz not null default now()
);
create index if not exists idx_avaliacoes_loja_criado on public.avaliacoes_loja (criado_em desc);
alter table public.avaliacoes_loja enable row level security;
revoke all on public.avaliacoes_loja from anon;
drop policy if exists avaliacoes_equipe on public.avaliacoes_loja;
drop policy if exists avaliacoes_admin  on public.avaliacoes_loja;
create policy avaliacoes_equipe on public.avaliacoes_loja for select to authenticated using (public.eh_equipe());
create policy avaliacoes_admin  on public.avaliacoes_loja for all to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

create or replace function public.enviar_avaliacao(dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_nome text := btrim(coalesce(dados->>'nome', ''));
  v_cid  text := nullif(btrim(coalesce(dados->>'cidade', '')), '');
  v_com  text := btrim(coalesce(dados->>'comentario', ''));
  v_prod text := nullif(btrim(coalesce(dados->>'produto', '')), '');
  v_nota int;
  v_id   uuid;
begin
  if coalesce(dados->>'site', '') <> '' then raise exception 'Opinião recusada.'; end if;  -- honeypot
  begin v_nota := (dados->>'nota')::int; exception when others then v_nota := null; end;
  if v_nota is null or v_nota not between 1 and 5 then raise exception 'Escolha de 1 a 5 estrelas.'; end if;
  if char_length(v_nome) not between 2 and 60 then raise exception 'Escreva seu nome.'; end if;
  if char_length(v_com) not between 10 and 600 then raise exception 'Conte um pouco mais (10 a 600 letras).'; end if;
  if v_com ~* '(https?://|www\.)' then raise exception 'Não use links na opinião.'; end if;
  if (select count(*) from public.avaliacoes_loja where criado_em > now() - interval '10 minutes') >= 10 then
    raise exception 'Muitas opiniões agora. Tente de novo em alguns minutos.';
  end if;
  insert into public.avaliacoes_loja (nome, cidade, nota, comentario, produto)
  values (v_nome, left(v_cid, 60), v_nota, v_com, left(v_prod, 80)) returning id into v_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.enviar_avaliacao(jsonb) from public;
grant execute on function public.enviar_avaliacao(jsonb) to anon, authenticated;

-- Opiniões publicadas para a vitrine: primeiro nome, cidade, nota, texto
create or replace function public.avaliacoes_publicas(n int default 9)
returns table (nome text, cidade text, nota smallint, comentario text, produto text, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select split_part(a.nome, ' ', 1), a.cidade, a.nota, a.comentario, a.produto, a.criado_em
    from public.avaliacoes_loja a
   where a.publicado
   order by a.criado_em desc
   limit least(greatest(coalesce(n, 9), 1), 30);
$$;
revoke all on function public.avaliacoes_publicas(int) from public;
grant execute on function public.avaliacoes_publicas(int) to anon, authenticated;

-- Pedido novo aparece na hora no painel (Realtime respeita o RLS)
do $$ begin
  alter publication supabase_realtime add table public.pedidos;
exception when duplicate_object or undefined_object then null;
end $$;

-- =====================================================================
-- FOTOS DOS PRODUTOS (Supabase Storage)
-- Bucket público "produtos": qualquer um vê a foto, só admin envia,
-- troca ou apaga. Limite de 2 MB por foto, só imagens.
-- =====================================================================
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('produtos', 'produtos', true, 2097152, array['image/webp','image/jpeg','image/png'])
    on conflict (id) do update set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/webp','image/jpeg','image/png'];

    drop policy if exists "produtos fotos admin envia"  on storage.objects;
    drop policy if exists "produtos fotos admin troca"  on storage.objects;
    drop policy if exists "produtos fotos admin apaga"  on storage.objects;
    create policy "produtos fotos admin envia" on storage.objects for insert to authenticated
      with check (bucket_id = 'produtos' and public.eh_admin());
    create policy "produtos fotos admin troca" on storage.objects for update to authenticated
      using (bucket_id = 'produtos' and public.eh_admin()) with check (bucket_id = 'produtos' and public.eh_admin());
    create policy "produtos fotos admin apaga" on storage.objects for delete to authenticated
      using (bucket_id = 'produtos' and public.eh_admin());
  end if;
end $$;

-- =====================================================================
-- 27/12 (8): PAINEL NUVELLA
--  - histórico de cada pedido (acompanhamento por cliente, no painel e no site)
--  - só a administradora muda a situação do pedido
--  - Google Planilhas (id da planilha criada pelo painel)
-- =====================================================================
create table if not exists public.pedidos_historico (
  id          bigint generated always as identity primary key,
  pedido_id   uuid not null references public.pedidos(id) on delete cascade,
  status      text,
  pagamento_status text,
  entrega_em  timestamptz,
  por         uuid references public.perfis(id) on delete set null,
  criado_em   timestamptz not null default now()
);
create index if not exists pedidos_historico_pedido on public.pedidos_historico (pedido_id, criado_em);
alter table public.pedidos_historico enable row level security;
revoke all on public.pedidos_historico from anon;
drop policy if exists historico_ler on public.pedidos_historico;
create policy historico_ler on public.pedidos_historico for select to authenticated
  using (public.eh_admin() or exists (select 1 from public.pedidos p where p.id = pedido_id and p.vendedor_id = auth.uid()));
-- ninguém grava direto: só o gatilho abaixo (security definer)

create or replace function public.registrar_historico()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or new.status is distinct from old.status
     or new.pagamento_status is distinct from old.pagamento_status
     or new.entrega_em is distinct from old.entrega_em then
    insert into public.pedidos_historico (pedido_id, status, pagamento_status, entrega_em, por)
    values (new.id, new.status, new.pagamento_status, new.entrega_em,
            (select id from public.perfis where id = auth.uid()));
  end if;
  return null;
end $$;
revoke all on function public.registrar_historico() from public, anon, authenticated;
drop trigger if exists tg_historico on public.pedidos;
create trigger tg_historico after insert or update of status, pagamento_status, entrega_em on public.pedidos
  for each row execute function public.registrar_historico();

-- pedidos antigos ganham um ponto de partida no histórico
insert into public.pedidos_historico (pedido_id, status, pagamento_status, entrega_em, criado_em)
select p.id, p.status, p.pagamento_status, p.entrega_em, p.criado_em from public.pedidos p
 where not exists (select 1 from public.pedidos_historico h where h.pedido_id = p.id);

-- Situação do pedido: só admin muda pelo painel. O banco (pagamento confirmado,
-- pedido expirado) roda sem login e continua podendo mudar.
create or replace function public.proteger_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.eh_admin()
     and new.status is distinct from old.status then
    raise exception 'Só a administradora pode mudar a situação do pedido.';
  end if;
  return new;
end $$;
drop trigger if exists tg_proteger_status on public.pedidos;
create trigger tg_proteger_status before update on public.pedidos
  for each row execute function public.proteger_status();

-- Acompanhamento do site: inclui o dia marcado para a entrega e o histórico
create or replace function public.acompanhar_pedido(p_numero bigint, p_whatsapp text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_zap text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
  v_p   public.pedidos%rowtype;
begin
  if char_length(v_zap) in (10, 11) then v_zap := '55' || v_zap; end if;
  if p_numero is null or v_zap !~ '^55[0-9]{10,11}$' then return null; end if;
  select p.* into v_p from public.pedidos p join public.clientes c on c.id = p.cliente_id
   where p.numero = p_numero and c.whatsapp = v_zap;
  if not found then return null; end if;
  return jsonb_build_object(
    'numero', v_p.numero, 'status', v_p.status, 'total', v_p.total,
    'entrega_tipo', v_p.entrega_tipo, 'codigo_rastreio', v_p.codigo_rastreio,
    'pagamento', v_p.pagamento, 'pagamento_quando', v_p.pagamento_quando, 'pagamento_status', v_p.pagamento_status,
    'criado_em', v_p.criado_em, 'producao_em', v_p.producao_em, 'pronto_em', v_p.pronto_em,
    'enviado_em', v_p.enviado_em, 'concluido_em', v_p.concluido_em, 'prazo_entrega', v_p.prazo_entrega,
    'entrega_em', v_p.entrega_em, 'pago_em', v_p.pago_em,
    'itens', (select jsonb_agg(jsonb_build_object('produto', produto_nome, 'qtd', qtd, 'cor', cor, 'cor2', cor2, 'modelo', modelo) order by criado_em)
                from public.itens_pedido where pedido_id = v_p.id)
  );
end $$;
revoke all on function public.acompanhar_pedido(bigint, text) from public;
grant execute on function public.acompanhar_pedido(bigint, text) to anon, authenticated;

-- Google Planilhas: a planilha "Nuvella — Pedidos" criada pelo painel
alter table public.google_conexao add column if not exists planilha_id text;

-- Instagram: a parte de respostas automáticas saiu do painel (pedido do Kaleb, 28/12)
drop table if exists public.ig_eventos;
drop table if exists public.ig_automacoes;

-- Faturamento só conta pedido que vale: pago pelo site (Inter) ou lançado no
-- painel. Pedido do site que ainda espera o Pix/boleto, ou que expirou, fica fora.
create or replace function public.resumo_mensal(meses int default 12)
returns table (mes date, faturamento numeric, concluido numeric, em_aberto numeric, pedidos bigint)
language sql stable security invoker set search_path = public as $$
  with m as (
    select generate_series(
      date_trunc('month', now() at time zone 'America/Fortaleza') - make_interval(months => greatest(meses, 1) - 1),
      date_trunc('month', now() at time zone 'America/Fortaleza'),
      interval '1 month')::date as mes
  ), v as (
    select * from public.pedidos
     where status <> 'cancelado' and (pagamento_status is null or pagamento_status = 'aprovado')
  )
  select m.mes,
         coalesce(sum(v.total), 0),
         coalesce(sum(v.total) filter (where v.status = 'concluido'), 0),
         coalesce(sum(v.total) filter (where v.status in ('novo','em_andamento','pronto','enviado')), 0),
         count(v.id)
    from m
    left join v on date_trunc('month', v.criado_em at time zone 'America/Fortaleza')::date = m.mes
   group by m.mes
   order by m.mes;
$$;

-- =====================================================================
-- 27/12 (9): FUNIL DE TRÁFEGO
-- O site grava cada etapa UMA vez por visita (código aleatório, sem dado
-- pessoal): visita → produto → carrinho → checkout → pedido. "Pago" vem do
-- próprio pedido (pagamento_status = aprovado). Ninguém lê direto: o painel
-- usa funil_trafego(), só para admin.
-- =====================================================================
create table if not exists public.site_eventos (
  id         bigint generated always as identity primary key,
  sessao     text not null check (sessao ~ '^[a-f0-9]{24}$'),
  etapa      text not null check (etapa in ('visita','produto','carrinho','checkout','pedido')),
  origem     text not null default 'direto' check (char_length(origem) <= 40),
  midia      text check (char_length(midia) <= 40),
  campanha   text check (char_length(campanha) <= 40),
  pedido_numero int,
  criado_em  timestamptz not null default now(),
  unique (sessao, etapa)
);
create index if not exists site_eventos_data on public.site_eventos (criado_em);
alter table public.site_eventos enable row level security;
revoke all on public.site_eventos from anon, authenticated;
-- sem políticas: só as funções abaixo (security definer) mexem aqui

create or replace function public.registrar_visita(p_sessao text, p_etapa text, p_origem text default 'direto',
  p_midia text default null, p_campanha text default null, p_pedido int default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_limpa text := '[^a-z0-9_.-]';
begin
  if p_sessao !~ '^[a-f0-9]{24}$' or p_etapa not in ('visita','produto','carrinho','checkout','pedido') then return; end if;
  -- trava contra robô: no máximo 3000 gravações a cada 10 minutos no total
  if (select count(*) from public.site_eventos where criado_em > now() - interval '10 minutes') >= 3000 then return; end if;
  -- "pedido" só vale se o número existe, veio do site e foi feito agora
  if p_etapa = 'pedido' and not exists (select 1 from public.pedidos where numero = p_pedido and origem = 'site' and criado_em > now() - interval '2 hours') then return; end if;
  insert into public.site_eventos (sessao, etapa, origem, midia, campanha, pedido_numero)
  values (p_sessao, p_etapa,
          coalesce(nullif(left(regexp_replace(lower(coalesce(p_origem, '')), v_limpa, '', 'g'), 40), ''), 'direto'),
          nullif(left(regexp_replace(lower(coalesce(p_midia, '')), v_limpa, '', 'g'), 40), ''),
          nullif(left(regexp_replace(lower(coalesce(p_campanha, '')), v_limpa, '', 'g'), 40), ''),
          case when p_etapa = 'pedido' then p_pedido end)
  on conflict (sessao, etapa) do nothing;
  -- limpeza: guarda 13 meses
  if random() < 0.002 then delete from public.site_eventos where criado_em < now() - interval '13 months'; end if;
end $$;
revoke all on function public.registrar_visita(text, text, text, text, text, int) from public;
grant execute on function public.registrar_visita(text, text, text, text, text, int) to anon, authenticated;

-- Funil por período: total e por origem (só admin)
create or replace function public.funil_trafego(p_de timestamptz, p_ate timestamptz)
returns table (origem text, campanha text, visitas bigint, produto bigint, carrinho bigint, checkout bigint, pedidos bigint, pagos bigint, faturamento numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Só a administradora vê o funil.'; end if;
  return query
  with s as (
    select e.sessao, max(e.origem) as origem, max(e.campanha) as campanha,
           bool_or(e.etapa = 'visita') v, bool_or(e.etapa = 'produto') pr, bool_or(e.etapa = 'carrinho') ca,
           bool_or(e.etapa = 'checkout') ck, max(e.pedido_numero) as num
      from public.site_eventos e
     where e.criado_em >= p_de and e.criado_em < p_ate
     group by e.sessao
  )
  select s.origem, coalesce(s.campanha, ''),
         count(*) filter (where s.v), count(*) filter (where s.pr or s.ca or s.ck or s.num is not null),
         count(*) filter (where s.ca or s.ck or s.num is not null), count(*) filter (where s.ck or s.num is not null),
         count(*) filter (where s.num is not null),
         count(p.id) filter (where p.pagamento_status = 'aprovado'),
         coalesce(sum(p.total) filter (where p.pagamento_status = 'aprovado'), 0)
    from s left join public.pedidos p on p.numero = s.num
   group by s.origem, coalesce(s.campanha, '')
   order by 3 desc;
end $$;
revoke all on function public.funil_trafego(timestamptz, timestamptz) from public, anon;
grant execute on function public.funil_trafego(timestamptz, timestamptz) to authenticated;

-- Trava extra: funções de gatilho e de apoio não podem ser chamadas pela API
-- (o Supabase dá EXECUTE para anon/authenticated em toda função nova).
revoke execute on function public.estoque_itens(), public.estoque_status(), public.proteger_pagamento(), public.ajustar_pedido(),
  public.criar_perfil_novo_usuario(), public.proteger_papel(), public.definir_preco_item(), public.itens_mudaram(),
  public.proteger_vendedor(), public.proteger_status(), public.registrar_historico()
  from public, anon, authenticated;
revoke execute on function public.eh_admin(), public.eh_equipe() from public, anon;
grant execute on function public.eh_admin(), public.eh_equipe() to authenticated;

-- =====================================================================
-- 28/12: OPINIÕES COM FOTO OU VÍDEO e AVISOS DO PEDIDO NO CELULAR
--  - a cliente pode mandar até 4 arquivos (fotos ou 1 vídeo de até 30 MB)
--  - opinião com foto/vídeo só aparece no site depois que a admin aprovar
--  - os arquivos ficam num bucket PRIVADO; o site só consegue abrir os de
--    opiniões aprovadas (link temporário)
--  - avisos: o navegador da cliente guarda uma "assinatura" de notificação;
--    o servidor (função aviso-pedido) manda o aviso quando o pedido muda
-- =====================================================================
alter table public.avaliacoes_loja add column if not exists tem_midia boolean not null default false;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('opinioes', 'opinioes', false, 31457280,
        array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- pode subir arquivo? só na pasta de uma opinião com foto/vídeo enviada há menos de 30 min, no máximo 4 arquivos
create or replace function public.opiniao_pode_receber(p_nome text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_pasta text := split_part(coalesce(p_nome, ''), '/', 1);
begin
  if p_nome is null or p_nome !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]\.(jpg|png|webp|mp4|mov|webm)$' then
    return false;
  end if;
  if not exists (select 1 from public.avaliacoes_loja
                  where id = v_pasta::uuid and tem_midia and criado_em > now() - interval '30 minutes') then
    return false;
  end if;
  return (select count(*) from storage.objects where bucket_id = 'opinioes' and name like v_pasta || '/%') < 4;
end $$;

-- pode ver o arquivo? só de opinião aprovada (publicada), ou a equipe logada
create or replace function public.opiniao_pode_ver(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.avaliacoes_loja a
                  where a.publicado and a.id::text = split_part(coalesce(p_nome, ''), '/', 1))
      or public.eh_equipe();
$$;
revoke all on function public.opiniao_pode_receber(text), public.opiniao_pode_ver(text) from public;
grant execute on function public.opiniao_pode_receber(text), public.opiniao_pode_ver(text) to anon, authenticated;

drop policy if exists opinioes_enviar on storage.objects;
drop policy if exists opinioes_ver on storage.objects;
drop policy if exists opinioes_apagar on storage.objects;
create policy opinioes_enviar on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'opinioes' and public.opiniao_pode_receber(name));
create policy opinioes_ver on storage.objects for select to anon, authenticated
  using (bucket_id = 'opinioes' and public.opiniao_pode_ver(name));
create policy opinioes_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'opinioes' and public.eh_admin());

-- enviar opinião: com foto/vídeo fica esperando aprovação e devolve o id (nome da pasta dos arquivos)
create or replace function public.enviar_avaliacao(dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_nome text := btrim(coalesce(dados->>'nome', ''));
  v_cid  text := nullif(btrim(coalesce(dados->>'cidade', '')), '');
  v_com  text := btrim(coalesce(dados->>'comentario', ''));
  v_prod text := nullif(btrim(coalesce(dados->>'produto', '')), '');
  v_midia boolean := coalesce(dados->>'com_midia', '') = 'true';
  v_nota int;
  v_id   uuid;
begin
  if coalesce(dados->>'site', '') <> '' then raise exception 'Opinião recusada.'; end if;  -- honeypot
  begin v_nota := (dados->>'nota')::int; exception when others then v_nota := null; end;
  if v_nota is null or v_nota not between 1 and 5 then raise exception 'Escolha de 1 a 5 estrelas.'; end if;
  if char_length(v_nome) not between 2 and 60 then raise exception 'Escreva seu nome.'; end if;
  if char_length(v_com) not between 10 and 600 then raise exception 'Conte um pouco mais (10 a 600 letras).'; end if;
  if v_com ~* '(https?://|www\.)' then raise exception 'Não use links na opinião.'; end if;
  if (select count(*) from public.avaliacoes_loja where criado_em > now() - interval '10 minutes') >= 10 then
    raise exception 'Muitas opiniões agora. Tente de novo em alguns minutos.';
  end if;
  insert into public.avaliacoes_loja (nome, cidade, nota, comentario, produto, tem_midia, publicado)
  values (v_nome, left(v_cid, 60), v_nota, v_com, left(v_prod, 80), v_midia, not v_midia) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'aguardando', v_midia);
end $$;
revoke all on function public.enviar_avaliacao(jsonb) from public;
grant execute on function public.enviar_avaliacao(jsonb) to anon, authenticated;

-- vitrine: agora devolve também os arquivos (caminho + tipo) de cada opinião aprovada
drop function if exists public.avaliacoes_publicas(int);
create function public.avaliacoes_publicas(n int default 9)
returns table (nome text, cidade text, nota smallint, comentario text, produto text, criado_em timestamptz, midias jsonb)
language sql stable security definer set search_path = public as $$
  select split_part(a.nome, ' ', 1), a.cidade, a.nota, a.comentario, a.produto, a.criado_em,
         coalesce((select jsonb_agg(jsonb_build_object('path', o.name, 'tipo', o.metadata->>'mimetype') order by o.name)
                     from storage.objects o
                    where a.tem_midia and o.bucket_id = 'opinioes' and o.name like a.id::text || '/%'), '[]'::jsonb)
    from public.avaliacoes_loja a
   where a.publicado
   order by a.tem_midia desc, a.criado_em desc
   limit least(greatest(coalesce(n, 9), 1), 30);
$$;
revoke all on function public.avaliacoes_publicas(int) from public;
grant execute on function public.avaliacoes_publicas(int) to anon, authenticated;

-- Avisos no celular (Web Push). Só o servidor lê e escreve estas tabelas.
create table if not exists public.push_assinaturas (
  id         bigint generated always as identity primary key,
  pedido_id  uuid not null references public.pedidos(id) on delete cascade,
  endpoint   text not null check (char_length(endpoint) <= 800),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  criado_em  timestamptz not null default now(),
  unique (pedido_id, endpoint)
);
create table if not exists public.push_estado (
  pedido_id  uuid primary key references public.pedidos(id) on delete cascade,
  ultimo     text,
  avisado_em timestamptz not null default now()
);
-- par de chaves VAPID criado pelo próprio servidor na 1ª vez (a privada nunca sai do banco/servidor)
create table if not exists public.push_config (
  id        int primary key default 1 check (id = 1),
  publica   text not null,
  privada   text not null,
  criado_em timestamptz not null default now()
);
alter table public.push_assinaturas enable row level security;
alter table public.push_estado enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_assinaturas, public.push_estado, public.push_config from anon, authenticated;

-- 28/12: os kits levam DUAS xuxinhas; o nome e a descrição dizem isso (site e painel).
update public.produtos set
  nome = replace(nome, '+ Xuxinha', '+ 2 Xuxinhas'),
  descricao = replace(replace(descricao, ' e xuxinhas ', ' e 2 xuxinhas '), 'com xuxinhas combinando', 'com 2 xuxinhas combinando'),
  atualizado_em = now()
where linha like 'kit%' and (nome like '%+ Xuxinha%' or descricao like '% xuxinhas %') and nome not like '%2 Xuxinhas%';

-- 29/12: modelador de cachos por cor vem com 2 xuxinhas da mesma cor (pedido do Kaleb).
update public.produtos set
  nome = regexp_replace(nome, '( \+ 2 Xuxinhas)?$', ' + 2 Xuxinhas'),
  descricao = replace(descricao, '. Enrole', ' + 2 xuxinhas da mesma cor. Enrole')
where codigo like 'modelador-%' and nome not like '%+ 2 Xuxinhas';
update public.produtos set foto_url = 'img/criativos/c-modelador-solo.webp' where codigo = 'modelador';

-- 29/12 (2): cores oficiais do Kaleb no Monte a sua (14) e faixa sempre na cor de fora.
update public.produtos set cores = array['Marrom','Chocolate','Preto','Vinho','Lilás','Roxo','Rosa bebê','Rosa chiclete','Goiaba','Bege','Dourado','Verde','Azul petróleo','Verde petróleo']::text[]
where categoria = 'monte';
update public.produtos set descricao = 'Touca dupla face com faixa larga: a faixa é sempre da mesma cor de fora, e por dentro vai a segunda cor. Você escolhe as duas cores e monta do seu jeito. Acabamento reforçado e elástico confortável.'
where codigo = 'dupla';
update public.produtos set descricao = replace(descricao, '. Dá para usar', ', com a faixa sempre da mesma cor de fora. Dá para usar')
where categoria = 'duplas' and descricao not like '%mesma cor de fora%';

-- 30/12: produtos prontos só nas 14 cores oficiais (pedido do Kaleb). Fotos recoloridas com o mesmo nome de arquivo.
update public.produtos set nome='Touca simples Chocolate ou Dourado', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Chocolate ou Dourado.', cores=array['Chocolate','Dourado']::text[] where codigo='simples-chocolate-champanhe';
update public.produtos set nome='Touca simples Verde ou Preto', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Verde ou Preto.', cores=array['Verde','Preto']::text[] where codigo='simples-esmeralda-preto';
update public.produtos set nome='Touca simples Azul petróleo ou Rosa bebê', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Azul petróleo ou Rosa bebê.', cores=array['Azul petróleo','Rosa bebê']::text[] where codigo='simples-marinho-azul-ceu';
update public.produtos set nome='Touca simples Vinho ou Rosa bebê', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Vinho ou Rosa bebê.', cores=array['Vinho','Rosa bebê']::text[] where codigo='simples-vinho-rosa';
update public.produtos set nome='Touca simples Rosa chiclete ou Bege', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Rosa chiclete ou Bege.', cores=array['Rosa chiclete','Bege']::text[] where codigo='simples-pink-perola';
update public.produtos set nome='Touca simples Chocolate ou Marrom', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Chocolate ou Marrom.', cores=array['Chocolate','Marrom']::text[] where codigo='simples-chocolate-caramelo';
update public.produtos set nome='Touca simples Verde petróleo ou Goiaba', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Verde petróleo ou Goiaba.', cores=array['Verde petróleo','Goiaba']::text[] where codigo='simples-turquesa-pessego';
update public.produtos set nome='Touca simples Preto ou Bege', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Preto ou Bege.', cores=array['Preto','Bege']::text[] where codigo='simples-preto-prata';
update public.produtos set nome='Touca simples Roxo ou Rosa chiclete', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Roxo ou Rosa chiclete.', cores=array['Roxo','Rosa chiclete']::text[] where codigo='simples-marinho-azul-ceu-2';
update public.produtos set nome='Touca simples Verde ou Dourado', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Verde ou Dourado.', cores=array['Verde','Dourado']::text[] where codigo='simples-esmeralda-champanhe';
update public.produtos set nome='Touca simples Lilás ou Rosa bebê', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Lilás ou Rosa bebê.', cores=array['Lilás','Rosa bebê']::text[] where codigo='simples-lilas-rosa';
update public.produtos set nome='Touca simples Vinho ou Bege', descricao='Touca simples de cetim, costurada à mão, com elástico macio que não marca a testa. Protege os fios durante a noite e evita o frizz. Escolha a cor: Vinho ou Bege.', cores=array['Vinho','Bege']::text[] where codigo='simples-vinho-nude';
update public.produtos set nome='Kit Touca Simples + 2 Xuxinhas Dourado', descricao='Kit com touca simples de cetim e 2 xuxinhas na cor dourado. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', cores='{}'::text[] where codigo='kit-simples-champanhe';
update public.produtos set nome='Kit Touca Simples + 2 Xuxinhas Verde', descricao='Kit com touca simples de cetim e 2 xuxinhas na cor verde. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', cores='{}'::text[] where codigo='kit-simples-esmeralda';
update public.produtos set nome='Kit Touca Simples + 2 Xuxinhas Goiaba', descricao='Kit com touca simples de cetim e 2 xuxinhas na cor goiaba. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', cores='{}'::text[] where codigo='kit-simples-azul-ceu';
update public.produtos set nome='Kit Touca Simples + 2 Xuxinhas Rosa bebê', descricao='Kit com touca simples de cetim e 2 xuxinhas na cor rosa bebê. Protege os fios à noite e prende o cabelo sem marcar durante o dia.', cores='{}'::text[] where codigo='kit-simples-rosa';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Azul petróleo e Bege', descricao='Kit com touca dupla face com cordão regulador (azul petróleo e bege) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-petroleo-prata';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Chocolate e Bege', descricao='Kit com touca dupla face com cordão regulador (chocolate e bege) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-chocolate-nude';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Rosa chiclete e Bege', descricao='Kit com touca dupla face com cordão regulador (rosa chiclete e bege) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-pink-perola';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Verde e Goiaba', descricao='Kit com touca dupla face com cordão regulador (verde e goiaba) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-esmeralda-pessego';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Preto e Dourado', descricao='Kit com touca dupla face com cordão regulador (preto e dourado) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-preto-champanhe';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Vinho e Bege', descricao='Kit com touca dupla face com cordão regulador (vinho e bege) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-vinho-nude';
update public.produtos set nome='Kit Dupla com Reguladora + 2 Xuxinhas Azul petróleo e Rosa bebê', descricao='Kit com touca dupla face com cordão regulador (azul petróleo e rosa bebê) e 2 xuxinhas nas duas cores. Ajuste na medida certa e cetim macio.', cores='{}'::text[] where codigo='kit-reg-marinho-azul-ceu';
update public.produtos set nome='Touca com faixa Azul petróleo ou Preto', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Azul petróleo ou Preto.', cores=array['Azul petróleo','Preto']::text[] where codigo='faixa-petroleo-preto';
update public.produtos set nome='Touca com faixa Chocolate ou Bege', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Chocolate ou Bege.', cores=array['Chocolate','Bege']::text[] where codigo='faixa-chocolate-nude';
update public.produtos set nome='Touca com faixa Vinho ou Rosa bebê', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Vinho ou Rosa bebê.', cores=array['Vinho','Rosa bebê']::text[] where codigo='faixa-vinho-rosa';
update public.produtos set nome='Touca com faixa Verde ou Dourado', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Verde ou Dourado.', cores=array['Verde','Dourado']::text[] where codigo='faixa-esmeralda-champanhe';
update public.produtos set nome='Touca com faixa Azul petróleo ou Rosa bebê', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Azul petróleo ou Rosa bebê.', cores=array['Azul petróleo','Rosa bebê']::text[] where codigo='faixa-marinho-azul-ceu';
update public.produtos set nome='Touca com faixa Rosa chiclete ou Bege', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Rosa chiclete ou Bege.', cores=array['Rosa chiclete','Bege']::text[] where codigo='faixa-pink-perola';
update public.produtos set nome='Touca com faixa Preto ou Bege', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Preto ou Bege.', cores=array['Preto','Bege']::text[] where codigo='faixa-preto-prata';
update public.produtos set nome='Touca com faixa Marrom ou Goiaba', descricao='Touca de cetim com faixa larga da mesma cor, que segura melhor e não aperta. Protege os fios a noite inteira. Escolha a cor: Marrom ou Goiaba.', cores=array['Marrom','Goiaba']::text[] where codigo='faixa-caramelo-pessego';
update public.produtos set nome='Touca dupla com faixa Rosa chiclete e Bege', descricao='Touca dupla face com faixa larga: um lado rosa chiclete e o outro bege, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-pink-perola';
update public.produtos set nome='Touca dupla com faixa Azul petróleo e Bege', descricao='Touca dupla face com faixa larga: um lado azul petróleo e o outro bege, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-marinho-prata';
update public.produtos set nome='Touca dupla com faixa Verde e Bege', descricao='Touca dupla face com faixa larga: um lado verde e o outro bege, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-esmeralda-perola';
update public.produtos set nome='Touca dupla com faixa Vinho e Bege', descricao='Touca dupla face com faixa larga: um lado vinho e o outro bege, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-vinho-nude';
update public.produtos set nome='Touca dupla com faixa Chocolate e Goiaba', descricao='Touca dupla face com faixa larga: um lado chocolate e o outro goiaba, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-chocolate-pessego';
update public.produtos set nome='Touca dupla com faixa Vinho e Rosa bebê', descricao='Touca dupla face com faixa larga: um lado vinho e o outro rosa bebê, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-vinho-rosa';
update public.produtos set nome='Touca dupla com faixa Preto e Dourado', descricao='Touca dupla face com faixa larga: um lado preto e o outro dourado, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-preto-champanhe';
update public.produtos set nome='Touca dupla com faixa Azul petróleo e Rosa bebê', descricao='Touca dupla face com faixa larga: um lado azul petróleo e o outro rosa bebê, com a faixa sempre da mesma cor de fora. Dá para usar dos dois lados.', cores='{}'::text[] where codigo='dupla-faixa-petroleo-azul-ceu';
update public.produtos set nome='Touca dupla com reguladora Preto e Dourado', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado preto e o outro dourado. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-preto-champanhe';
update public.produtos set nome='Touca dupla com reguladora Azul petróleo e Rosa bebê', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado azul petróleo e o outro rosa bebê. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-marinho-azul-ceu';
update public.produtos set nome='Touca dupla com reguladora Vinho e Rosa bebê', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado vinho e o outro rosa bebê. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-vinho-rosa';
update public.produtos set nome='Touca dupla com reguladora Rosa chiclete e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado rosa chiclete e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-pink-perola';
update public.produtos set nome='Touca dupla com reguladora Azul petróleo e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado azul petróleo e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-petroleo-prata';
update public.produtos set nome='Touca dupla com reguladora Verde e Goiaba', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado verde e o outro goiaba. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-esmeralda-pessego';
update public.produtos set nome='Touca dupla com reguladora Chocolate e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado chocolate e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-chocolate-nude';
update public.produtos set nome='Touca dupla com reguladora Marrom e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado marrom e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-caramelo-perola';
update public.produtos set nome='Touca dupla com reguladora Lilás e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado lilás e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-lilas-prata';
update public.produtos set nome='Touca dupla com reguladora Preto e Rosa bebê', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado preto e o outro rosa bebê. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-preto-rosa';
update public.produtos set nome='Touca dupla com reguladora Vinho e Bege', descricao='Touca dupla face com cordão regulador: você ajusta na medida da sua cabeça. Um lado vinho e o outro bege. Cetim macio que protege os fios.', cores='{}'::text[] where codigo='reguladora-vinho-nude';
update public.produtos set nome='Modelador de cachos Rosa bebê + 2 Xuxinhas', descricao='Modelador de cachos de cetim na cor rosa bebê + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.', cores='{}'::text[] where codigo='modelador-rosa';
update public.produtos set nome='Modelador de cachos Dourado + 2 Xuxinhas', descricao='Modelador de cachos de cetim na cor dourado + 2 xuxinhas da mesma cor. Enrole o cabelo úmido, durma e acorde com cachos definidos, sem calor.', cores='{}'::text[] where codigo='modelador-champanhe';
update public.produtos set nome='Xuxinha de cetim Marrom, Preto ou Chocolate', descricao='Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: marrom, preto ou chocolate.', cores=array['Marrom','Preto','Chocolate']::text[] where codigo='xux-caramelo-preto-chocolate';
update public.produtos set nome='Xuxinha de cetim Rosa bebê, Vinho ou Bege', descricao='Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: rosa bebê, vinho ou bege.', cores=array['Rosa bebê','Vinho','Bege']::text[] where codigo='xux-rosa-vinho-nude';
update public.produtos set nome='Xuxinha de cetim Lilás, Rosa chiclete ou Goiaba', descricao='Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: lilás, rosa chiclete ou goiaba.', cores=array['Lilás','Rosa chiclete','Goiaba']::text[] where codigo='xux-lilas-pink-pessego';
update public.produtos set nome='Xuxinha de cetim Verde, Dourado ou Bege', descricao='Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: verde, dourado ou bege.', cores=array['Verde','Dourado','Bege']::text[] where codigo='xux-esmeralda-champanhe-perola';
update public.produtos set nome='Xuxinha de cetim Rosa bebê, Azul petróleo ou Bege', descricao='Xuxinha média de cetim que prende o cabelo sem marcar nem quebrar os fios. Escolha a cor: rosa bebê, azul petróleo ou bege.', cores=array['Rosa bebê','Azul petróleo','Bege']::text[] where codigo='xux-azul-ceu-marinho-prata';

-- 30/12: categoria das capas de barbearia
alter table public.produtos drop constraint if exists produtos_categoria_check;
alter table public.produtos add constraint produtos_categoria_check
  check (categoria = any (array['simples','premium','faixa','duplas','reguladora','acessorios','kits','monte','barbearia']));
-- 30/12: capas de barbearia (pedido do Kaleb): M R$ 30, G R$ 40, sem atacado
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-ornamentada-m','Capa de barbearia Barbershop Clássica — Tamanho M',30,null,10,true,'Capa de corte preta com poste listrado entre duas navalhas, o nome Barbershop em arco e a faixa Corte & Barba, em estilo de gravura antiga. Tamanho M.','barbearia','capa-ornamentada',100,'img/barbearia/capa-ornamentada.webp','{}','{}',false,false,900) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-ornamentada-g','Capa de barbearia Barbershop Clássica — Tamanho G',40,null,10,true,'Capa de corte preta com poste listrado entre duas navalhas, o nome Barbershop em arco e a faixa Corte & Barba, em estilo de gravura antiga. Tamanho G.','barbearia','capa-ornamentada',100,'img/barbearia/capa-ornamentada.webp','{}','{}',false,false,901) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-oculos-m','Capa de barbearia Barbeiro de Óculos — Tamanho M',30,null,10,true,'Capa de corte preta com barbeiro de terno e óculos escuros em moldura dourada, dois postes listrados e a faixa Barber, em estilo de gravura antiga. Tamanho M.','barbearia','capa-oculos',100,'img/barbearia/capa-oculos.webp','{}','{}',false,false,902) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-oculos-g','Capa de barbearia Barbeiro de Óculos — Tamanho G',40,null,10,true,'Capa de corte preta com barbeiro de terno e óculos escuros em moldura dourada, dois postes listrados e a faixa Barber, em estilo de gravura antiga. Tamanho G.','barbearia','capa-oculos',100,'img/barbearia/capa-oculos.webp','{}','{}',false,false,903) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-barbeiro-m','Capa de barbearia Barber Navalhas — Tamanho M',30,null,10,true,'Capa de corte preta com barbeiro barbudo de óculos escuros sobre duas navalhas cruzadas e o nome Barber, em estilo de gravura antiga. Tamanho M.','barbearia','capa-barbeiro',100,'img/barbearia/capa-barbeiro.webp','{}','{}',false,false,904) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-barbeiro-g','Capa de barbearia Barber Navalhas — Tamanho G',40,null,10,true,'Capa de corte preta com barbeiro barbudo de óculos escuros sobre duas navalhas cruzadas e o nome Barber, em estilo de gravura antiga. Tamanho G.','barbearia','capa-barbeiro',100,'img/barbearia/capa-barbeiro.webp','{}','{}',false,false,905) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-caveira-m','Capa de barbearia Caveira Barbershop — Tamanho M',30,null,10,true,'Capa de corte preta com caveira de bigode sobre duas navalhas cruzadas e o nome Barbershop em arco, em estilo de gravura antiga. Tamanho M.','barbearia','capa-caveira',100,'img/barbearia/capa-caveira.webp','{}','{}',false,false,906) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-caveira-g','Capa de barbearia Caveira Barbershop — Tamanho G',40,null,10,true,'Capa de corte preta com caveira de bigode sobre duas navalhas cruzadas e o nome Barbershop em arco, em estilo de gravura antiga. Tamanho G.','barbearia','capa-caveira',100,'img/barbearia/capa-caveira.webp','{}','{}',false,false,907) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-rei-m','Capa de barbearia Rei do Corte — Tamanho M',30,null,10,true,'Capa de corte preta com coroa dourada, bigode e ramos de louro com o nome Rei do Corte, em estilo de gravura antiga. Tamanho M.','barbearia','capa-rei',100,'img/barbearia/capa-rei.webp','{}','{}',false,false,908) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-rei-g','Capa de barbearia Rei do Corte — Tamanho G',40,null,10,true,'Capa de corte preta com coroa dourada, bigode e ramos de louro com o nome Rei do Corte, em estilo de gravura antiga. Tamanho G.','barbearia','capa-rei',100,'img/barbearia/capa-rei.webp','{}','{}',false,false,909) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-fade-m','Capa de barbearia Fade Master — Tamanho M',30,null,10,true,'Capa de corte preta com escudo com duas máquinas de corte cruzadas e o nome Fade Master, em estilo de gravura antiga. Tamanho M.','barbearia','capa-fade',100,'img/barbearia/capa-fade.webp','{}','{}',false,false,910) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-fade-g','Capa de barbearia Fade Master — Tamanho G',40,null,10,true,'Capa de corte preta com escudo com duas máquinas de corte cruzadas e o nome Fade Master, em estilo de gravura antiga. Tamanho G.','barbearia','capa-fade',100,'img/barbearia/capa-fade.webp','{}','{}',false,false,911) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-club-m','Capa de barbearia Barber Club — Tamanho M',30,null,10,true,'Capa de corte preta com selo redondo com tesoura, pente e navalha e o nome Barber Club, em estilo de gravura antiga. Tamanho M.','barbearia','capa-club',100,'img/barbearia/capa-club.webp','{}','{}',false,false,912) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-club-g','Capa de barbearia Barber Club — Tamanho G',40,null,10,true,'Capa de corte preta com selo redondo com tesoura, pente e navalha e o nome Barber Club, em estilo de gravura antiga. Tamanho G.','barbearia','capa-club',100,'img/barbearia/capa-club.webp','{}','{}',false,false,913) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-poste-m','Capa de barbearia Poste Clássico — Tamanho M',30,null,10,true,'Capa de corte preta com poste listrado entre ramos de louro e a faixa Barbershop, em estilo de gravura antiga. Tamanho M.','barbearia','capa-poste',100,'img/barbearia/capa-poste.webp','{}','{}',false,false,914) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-poste-g','Capa de barbearia Poste Clássico — Tamanho G',40,null,10,true,'Capa de corte preta com poste listrado entre ramos de louro e a faixa Barbershop, em estilo de gravura antiga. Tamanho G.','barbearia','capa-poste',100,'img/barbearia/capa-poste.webp','{}','{}',false,false,915) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-gentleman-m','Capa de barbearia Gentleman — Tamanho M',30,null,10,true,'Capa de corte preta com moldura com pincel de barbear, navalha e bigode e o nome Gentleman, em estilo de gravura antiga. Tamanho M.','barbearia','capa-gentleman',100,'img/barbearia/capa-gentleman.webp','{}','{}',false,false,916) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-gentleman-g','Capa de barbearia Gentleman — Tamanho G',40,null,10,true,'Capa de corte preta com moldura com pincel de barbear, navalha e bigode e o nome Gentleman, em estilo de gravura antiga. Tamanho G.','barbearia','capa-gentleman',100,'img/barbearia/capa-gentleman.webp','{}','{}',false,false,917) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-fresh-m','Capa de barbearia Fresh Cut — Tamanho M',30,null,10,true,'Capa de corte preta com tesoura aberta entre ramos de louro e o nome Fresh Cut, em estilo de gravura antiga. Tamanho M.','barbearia','capa-fresh',100,'img/barbearia/capa-fresh.webp','{}','{}',false,false,918) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;
insert into public.produtos (codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem) values ('capa-fresh-g','Capa de barbearia Fresh Cut — Tamanho G',40,null,10,true,'Capa de corte preta com tesoura aberta entre ramos de louro e o nome Fresh Cut, em estilo de gravura antiga. Tamanho G.','barbearia','capa-fresh',100,'img/barbearia/capa-fresh.webp','{}','{}',false,false,919) on conflict (codigo) do update set nome=excluded.nome,preco=excluded.preco,preco_atacado=null,descricao=excluded.descricao,categoria=excluded.categoria,linha=excluded.linha,foto_url=excluded.foto_url,ordem=excluded.ordem,ativo=true;

-- Para virar admin manualmente (se precisar):
--   update public.perfis set papel = 'admin' where id =
--     (select id from auth.users where email = 'SEU-EMAIL-AQUI');
-- =====================================================================
