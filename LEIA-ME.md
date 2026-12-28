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

1. **Banco:** no Supabase (projeto `yvzggqzxgsxvzcvhntzk`), abra *SQL Editor*, cole `supabase/loja-toque-de-mae.sql` e rode (**rode de novo agora**, agora ele traz o pagamento pelo site e a entrega só em Fortaleza). Pode rodar de novo sem perder nada: ele atualiza o banco de novembro, troca o status "atrasado" por "em andamento" e cadastra os 17 produtos sem apagar o que você já mudou.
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
3. Ela escolhe **Pix ou boleto** (pelo Banco Inter; cartão fica para depois, porque o Inter não tem cartão para site). A função `criar_pedido_site` grava o pedido como *aguardando pagamento*, confere preço, cor, modelo e estoque e reserva o estoque.
4. Na tela **Pagamento**:
   - **Pix:** o Inter cria a cobrança na sua conta e aparece o QR Code e o código copia e cola, que valem por 1 hora.
   - **Boleto:** a cliente informa o CPF e o Inter emite o boleto na hora, com Pix junto (bolepix). Ela baixa o PDF, copia a linha digitável ou paga pelo Pix do boleto. Vence em 3 dias.
5. **O pedido só é confirmado quando o dinheiro entra.** O Inter avisa a loja (webhook), a loja confere a cobrança direto na API do Inter e só então marca o pedido como **Pago**. Se o aviso atrasar, o próprio site pergunta ao Inter a cada 20 segundos. A tela da cliente muda sozinha para *Pedido confirmado*, com o botão do WhatsApp que manda só: "Olá! Sou Maria. Finalizei o pedido no site, meu número é 1234."
6. Sem pagamento, o pedido é cancelado sozinho e o estoque volta: Pix depois de 1 hora, boleto depois de 4 dias. Se a cliente fechar a página, ao abrir o carrinho de novo ela volta para a tela de pagamento.
7. Em **Acompanhar pedido** a cliente digita o número e o WhatsApp e vê se o pagamento entrou e a linha do tempo: Pedido recebido, Em produção, Pronto, A caminho e Entregue.

No painel, cada pedido do site mostra o selo **Pago** ou **Aguardando pagamento**. Só comece a produção dos pedidos pagos. Cancelar devolve o estoque; reabrir baixa de novo.

## Pagamento pelo site (Banco Inter Empresas): como ligar

Só você consegue fazer esta parte, porque ela entra na sua conta do banco. As chaves **nunca** vão para o chat, o site ou o GitHub: só para os Secrets do Supabase.

1. No **Internet Banking do Inter Empresas** (computador), vá em *Soluções para sua empresa > Nova integração* (ou *Conta Digital > Integrações*).
   - Nome: "Nuvella site".
   - Marque as permissões: **Emissão e cancelamento de cobranças (Pix)**, **Consulta de cobranças (Pix)**, **Consulta de Pix**, **Webhook Pix (alterar e consultar)** e **Boleto com Pix / Cobrança: emitir, consultar e webhook**.
   - Confirme com o código do app. Baixe o pacote: ele traz o **certificado (.crt)**, a **chave (.key)**, o **Client ID** e o **Client Secret**. Guarde num lugar seguro.
2. Tenha uma **chave Pix** cadastrada na conta Inter Empresas (CNPJ, e-mail ou aleatória).
3. No Supabase (projeto da loja), em *Edge Functions > Secrets*, crie:

   | Nome | O que colar |
   |---|---|
   | `INTER_CLIENT_ID` | Client ID da integração |
   | `INTER_CLIENT_SECRET` | Client Secret da integração |
   | `INTER_CERT` | o texto inteiro do arquivo `.crt` (de `-----BEGIN CERTIFICATE-----` até o fim) |
   | `INTER_KEY` | o texto inteiro do arquivo `.key` (de `-----BEGIN ... PRIVATE KEY-----` até o fim) |
   | `INTER_PIX_KEY` | a sua chave Pix do Inter |
   | `INTER_WEBHOOK_SECRET` | uma senha longa e aleatória, só letras e números (mínimo 16; ex.: gere em um gerador de senhas com 40 caracteres) |
   | `INTER_CONTA` | (só se tiver mais de uma conta) o número da conta corrente, sem traço |
   | `INTER_AMBIENTE` | (opcional) `sandbox` para testar no ambiente de testes do Inter; deixe sem para usar a conta real |
   | `PAINEL_URL` | `https://enzokaleb01.github.io` (libera o site a chamar o pagamento) |

4. Publique as duas funções:
   `supabase functions deploy pagamento --no-verify-jwt`
   `supabase functions deploy pagamento-webhook --no-verify-jwt`
5. **Cadastre os avisos do Inter** (uma vez só): abra no navegador
   `https://yvzggqzxgsxvzcvhntzk.supabase.co/functions/v1/pagamento-webhook?t=SEU_INTER_WEBHOOK_SECRET&acao=registrar`
   Deve aparecer `"pix":"cadastrado","boleto":"cadastrado"`. Não compartilhe esse endereço.
6. Teste com um pedido de valor baixo pago por você mesmo (Pix). O pedido deve virar **Pago** no painel em segundos. O valor cai direto na conta Inter.

Se der "Pagamento ainda não configurado", falta algum segredo. Se der "O banco recusou", a mensagem do Inter aparece logo depois (geralmente permissão da integração não marcada ou chave Pix de outra conta).

## Monte a sua

Na página inicial, a cliente escolhe touca simples, touca com faixa ou xuxinha, pega as cores e vê um desenho da peça mudar na hora. O pedido entra no carrinho como o produto normal (`simples`, `dupla` ou `xuxinha`) com as cores escolhidas. As cores da paleta são as cores cadastradas em cada produto no painel.

## Itens para trocar [TROCAR]

- **Instagram:** o site ainda aponta para @toquedemaetoucas. Troque `INSTAGRAM` em `config.js` pelo @ da Nuvella.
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
- **Pagamento (Banco Inter):** o valor cobrado é sempre o total calculado pelo banco de dados. Certificado, chave e Client Secret do Inter ficam só nos Secrets do Supabase e toda chamada ao Inter usa o certificado (mTLS). O aviso do Inter não é assinado, então o endereço dele tem uma senha secreta e, mesmo assim, a cobrança é consultada direto na API do Inter antes de marcar como pago, conferindo que o valor pago cobre o total. O CPF do boleto vai só para o Inter e não é gravado no banco da loja. Cada pedido tem uma chave secreta: só o navegador de quem comprou consegue pagar ou consultar o status. Só o servidor ou a administradora mudam os dados de pagamento.
- Pedido do site tem honeypot, limite de 30 pedidos a cada 10 minutos e 5 por hora por WhatsApp, e validação de nome, WhatsApp, e-mail, CEP e endereço.
- Fotos vão para o bucket `produtos` do Storage: qualquer um vê, só admin envia, troca ou apaga (até 2 MB, WebP/JPG/PNG).
- Nada de `innerHTML` com dados: tudo é montado com `textContent`. Os tokens do Google ficam só na Edge Function.

## Opiniões com foto ou vídeo (28/12)

Na parte de opiniões, a cliente pode **tirar foto ou filmar na hora** ou escolher da galeria: até 4 fotos (diminuídas para 1600 px, sem a localização da câmera) ou 1 vídeo de até 1 minuto e 30 MB. Opinião só com texto aparece na hora; **com foto ou vídeo, espera a sua aprovação** na aba *Opiniões* do painel ("Aprovar e mostrar no site"). Os arquivos ficam no bucket privado `opinioes`: o site só consegue abrir os de opiniões aprovadas, com link que vale 1 hora. O banco só aceita arquivos na pasta de uma opinião enviada há menos de 30 minutos, no máximo 4.

## Avisos do pedido no celular (28/12)

Em *Acompanhar pedido* e na tela de pedido confirmado aparece **Ligar avisos**. A cliente permite as notificações e passa a receber um aviso a cada etapa (pagamento confirmado, em produção, pronto, saiu para entrega, entregue), mesmo com o site fechado, como nos apps de entrega. Funciona no Chrome/Edge/Firefox (Android e computador) e no iPhone com a Nuvella adicionada à Tela de Início (iOS 16.4+).

- Função `aviso-pedido` (`supabase functions deploy aviso-pedido --no-verify-jwt`). Não precisa de segredo novo: o servidor cria sozinho as chaves de aviso (VAPID) e guarda na tabela `push_config`, que a API não lê.
- O aviso sai quando o Inter confirma o pagamento e quando você muda a situação no painel. O aviso leva só o nº do pedido e a etapa (nenhum dado pessoal).
- Depois de mudar `_shared/`, publique de novo `pagamento` e `pagamento-webhook`.
