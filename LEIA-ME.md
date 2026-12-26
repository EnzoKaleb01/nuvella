# Loja Nuvella

A marca agora é **Nuvella** (antes Toque de Mãe). Os nomes de arquivos e do banco continuam como estavam para não quebrar nada.

Loja virtual completa: catálogo com fotos, cores, modelos e estoque, carrinho, finalização com entrega e pagamento, pedido gravado no banco e enviado pelo WhatsApp, e painel administrativo com login.

## O que tem em cada pasta

| Arquivo | Para que serve |
|---|---|
| `index.html` + `loja.js` | A loja: início (sobre a loja, coleções, destaques, como funciona, acompanhar pedido, opiniões, atacado, contato) e a página de produtos em `#loja` |
| `config.js` | Endereço do Supabase, chave pública, WhatsApp, Instagram, endereço e horário |
| `catalogo-base.js` | Catálogo de reserva (modo demonstração e quando o banco não responde) |
| `img/` | Fotos reais das toucas em cenário de cetim (4:5) e fotos de pessoas (`modelo-abertura`, `pessoa-*`, `cena-duo`) |
| `fontes/` | Fontes Unbounded e Manrope, servidas pelo próprio site |
| `fotos-originais/` | As fotos como vieram, para comparar ou voltar atrás |
| `painel/` | Painel administrativo (login pelo Supabase Auth) |
| `supabase/loja-toque-de-mae.sql` | Banco completo: tabelas, RLS, estoque, funções e bucket de fotos |
| `supabase/functions/` | Edge Functions do Google Agenda e Drive (as mesmas de novembro, atualizadas) |

## Como colocar no ar (5 passos)

1. **Banco:** no Supabase (projeto `lwczufewpptvcxyyybcp`), abra *SQL Editor*, cole `supabase/loja-toque-de-mae.sql` e rode (**rode de novo agora**, agora ele traz o pagamento pelo site e a entrega só em Fortaleza). Pode rodar de novo sem perder nada: ele atualiza o banco de novembro, troca o status "atrasado" por "em andamento" e cadastra os 17 produtos sem apagar o que você já mudou.
2. **Login do painel:** em *Authentication > Users* crie o seu usuário. Depois rode no SQL Editor:
   `update public.perfis set papel = 'admin' where id = (select id from auth.users where email = 'SEU-EMAIL');`
3. **Publicar no GitHub Pages:** no repositório, abra *Settings > Pages*, em *Source* escolha *Deploy from a branch*, branch `main`, pasta `/ (root)` e salve. Em 1 ou 2 minutos a loja fica em `https://enzokaleb01.github.io/nuvella/` e o painel em `/painel/`.
4. **Endereço do site no Supabase:** em *Authentication > URL Configuration*, coloque o endereço acima em *Site URL* (e o domínio próprio, se tiver), para o login do painel funcionar.
5. **Pagamento:** siga "Pagamento pelo site" mais abaixo. Sem isso, a loja não consegue cobrar e não fecha pedidos.

Domínio próprio depois: troque o endereço em `canonical`, `og:url`, `og:image` e no JSON-LD do `index.html`, e em `robots.txt` e `sitemap.xml`.

Para ver sem banco: abra `index.html?demo` e `painel/index.html?demo`.

## Como funciona um pedido

1. A cliente escolhe cor, cor da faixa (quando tem), modelo e quantidade. O carrinho limita ao estoque. Peças de cor escolhida (simples, com faixa, xuxinha) aparecem no carrinho com o desenho nas cores dela.
2. Em **Dados** ela informa nome, WhatsApp, e-mail e o endereço. **A loja entrega só em Fortaleza**: a cidade já vem fixa, o CEP precisa começar com 6 e o banco recusa outra cidade.
3. Ela escolhe **Pix, cartão (crédito ou débito) ou boleto**. A função `criar_pedido_site` grava o pedido como *aguardando pagamento*, confere preço, cor, modelo e estoque e reserva o estoque.
4. Na tela **Pagamento**:
   - **Pix:** aparece o QR Code e o código copia e cola, que valem por 1 hora.
   - **Cartão:** abre o formulário seguro do Mercado Pago (número, validade, CVV, CPF, crédito ou débito, até 3 parcelas). Os dados vão direto para o Mercado Pago e viram um token; a loja nunca vê o cartão.
   - **Boleto:** a cliente informa o CPF, o boleto é gerado na hora (link do PDF e linha digitável) e o Mercado Pago também manda por e-mail. Vence em 3 dias.
5. **O pedido só é confirmado quando o dinheiro entra.** O Mercado Pago avisa a loja (webhook), a loja confere o pagamento direto na API dele e marca o pedido como **Pago**. A tela da cliente muda sozinha para *Pedido confirmado*, com o botão do WhatsApp que manda só: "Olá! Sou Maria. Finalizei o pedido no site, meu número é 1234."
6. Sem pagamento, o pedido é cancelado sozinho e o estoque volta: Pix e cartão depois de 1 hora, boleto depois de 4 dias. Se a cliente fechar a página, ao abrir o carrinho de novo ela volta para a tela de pagamento.
7. Em **Acompanhar pedido** a cliente digita o número e o WhatsApp e vê se o pagamento entrou e a linha do tempo: Pedido recebido, Em produção, Pronto, A caminho e Entregue.

No painel, cada pedido do site mostra o selo **Pago** ou **Aguardando pagamento**. Só comece a produção dos pedidos pagos. Cancelar devolve o estoque; reabrir baixa de novo.

## Pagamento pelo site (Mercado Pago): como ligar

1. Crie (ou use) a sua conta do Mercado Pago como vendedor e cadastre uma **chave Pix** nela.
2. Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação "Nuvella" (pagamentos on-line, Checkout Transparente/Bricks).
3. Em **Credenciais de produção**:
   - copie a **Public Key** para `MP_PUBLIC_KEY` no `config.js` (ela é pública, pode ir para o GitHub);
   - copie o **Access Token** para o Supabase em *Edge Functions > Secrets* com o nome `MP_ACCESS_TOKEN`. **Nunca** coloque o Access Token no site ou no GitHub.
4. No Supabase, confira o segredo `PAINEL_URL` = `https://enzokaleb01.github.io` (libera o site a chamar o pagamento) e publique as duas funções:
   `supabase functions deploy pagamento --no-verify-jwt`
   `supabase functions deploy pagamento-webhook --no-verify-jwt`
5. No Mercado Pago, em *Webhooks*, cadastre `https://lwczufewpptvcxyyybcp.supabase.co/functions/v1/pagamento-webhook` com o evento **Pagamentos**. Copie a **assinatura secreta** para o segredo `MP_WEBHOOK_SECRET` no Supabase. Sem ela, o aviso é recusado.
6. Teste antes com as **credenciais de teste** e os cartões de teste do Mercado Pago. Depois troque pelas de produção.

Se o seu Mercado Pago usar outro código para boleto, defina o segredo `MP_BOLETO_ID` (o padrão é `bolbradesco`).

## Monte a sua

Na página inicial, a cliente escolhe touca simples, touca com faixa ou xuxinha, pega as cores e vê um desenho da peça mudar na hora. O pedido entra no carrinho como o produto normal (`simples`, `dupla` ou `xuxinha`) com as cores escolhidas. As cores da paleta são as cores cadastradas em cada produto no painel.

## Itens para trocar [TROCAR]

- **Instagram:** o site ainda aponta para @toquedemaetoucas. Troque `INSTAGRAM` em `config.js` pelo @ da Nuvella.
- **Pasta de boletos no Drive:** continua "Toque de Mãe — Boletos" (o nome está na Edge Function `google`; mude lá e publique de novo se quiser outro nome).
- **Fotos de pessoas** (`modelo-abertura`, `pessoa-marrom`, `pessoa-vinho`, `pessoa-perola`, `cena-duo`): vieram de referências do Pinterest e são só exemplo. Troque por fotos próprias, ou com licença, antes de publicar. Basta salvar por cima com o mesmo nome.
- **Preço do combo Touca + Xuxinha** (está R$ 12,00; as artes mostram touca com duas xuxinhas).
- **Estoque real** de cada produto (pus 20 nas simples e faixa, 40 nas xuxinhas, 10 nos kits e 8 em cada premium).
- **Modelos/tamanhos** (pus "Padrão" e "G (cabelo volumoso)").
- **Toucas duplas:** a categoria existe, mas está sem produto, então não aparece no site. É só cadastrar no painel.
- **WhatsApp** (85 9682-2257), **endereço do ateliê** e **horário** em `config.js`.
- **CNPJ** no rodapé (há um comentário no lugar).
- **Texto "Sobre a loja"** (a história do ateliê) e os números 100% / 15 / 10+. O lembrete fica escondido no site (classe `nota-trocar`).
- **Opiniões:** a cliente deixa nota e comentário no site; aparecem só o primeiro nome e a cidade. Na aba **Opiniões** do painel você esconde ou apaga qualquer uma. Enquanto não houver, a loja mostra um convite para a primeira opinião, nunca opiniões inventadas.
- **Pixel da Meta e Google Analytics:** há um comentário no `<head>` para colar os códigos.

## Segurança

- O front só tem a chave pública (publishable/anon). RLS ligado em todas as tabelas; a loja lê apenas as colunas públicas dos produtos e não consegue ler clientes nem pedidos.
- Preço, total, atacado e estoque são calculados no banco (triggers e função `SECURITY DEFINER`). Mexer no navegador não muda o valor gravado.
- Opinião tem honeypot, limite de 10 a cada 10 minutos, bloqueio de links e fica visível só pelo primeiro nome. O acompanhamento exige número **e** WhatsApp do pedido e não mostra nome nem endereço.
- **Pagamento:** o valor cobrado é sempre o total calculado pelo banco. O cartão é digitado no formulário do Mercado Pago e vira um token, então a loja não recebe nem guarda número, validade ou CVV (o CPF vai só para o Mercado Pago). O Access Token fica só no Supabase. O aviso do Mercado Pago tem a assinatura conferida e, mesmo assim, o pagamento é buscado direto na API antes de marcar como pago. Cada pedido tem uma chave secreta: só o navegador de quem comprou consegue pagar ou consultar o status. Só o servidor ou a administradora mudam os dados de pagamento.
- Pedido do site tem honeypot, limite de 30 pedidos a cada 10 minutos e 5 por hora por WhatsApp, e validação de nome, WhatsApp, e-mail, CEP e endereço.
- Fotos vão para o bucket `produtos` do Storage: qualquer um vê, só admin envia, troca ou apaga (até 2 MB, WebP/JPG/PNG).
- Nada de `innerHTML` com dados: tudo é montado com `textContent`. Os tokens do Google ficam só na Edge Function.
