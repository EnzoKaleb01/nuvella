> Este painel faz parte da loja Nuvella. Veja também o `LEIA-ME.md` da pasta principal (site, pagamento pelo Inter, produtos).

# Painel Nuvella

Painel interno da loja. O pedido feito no site é gravado no banco na hora, mas **só vale quando o Pix ou o boleto cai na conta do Inter**. Nesse momento ele aparece no painel como **Pago**, toca um aviso e a cliente já vê no acompanhamento do site.

Endereço: `https://enzokaleb01.github.io/nuvella/painel/` (para conhecer sem banco, abra com `?demo` no fim).

## O que tem no painel

| Aba | O que faz |
|---|---|
| **Visão geral** | Faixa com os pedidos pagos para começar e os que ainda esperam pagamento, faturamento do mês (só pedidos pagos, ▲/▼ vs mês passado), pedidos no mês, ticket médio, atrasados, gráfico de 12 meses, situação dos pedidos e próximas entregas |
| **Pedidos** | Filtro padrão *Pagos e em dia*; chips por situação, *Atrasados*, *Aguardando pagamento* e *Todos*; busca, período, CSV, pedido manual. Detalhe do pedido com dia e hora da entrega, prazo, observações, **linha do tempo** e mensagem pronta de WhatsApp com o link de acompanhamento |
| **Clientes e acompanhamento** | Cada cliente com o pedido em andamento, a etapa (barra de 5 passos) e o dia da entrega. Ao abrir a cliente: todos os pedidos com a etapa de cada um |
| **Planilha** | Planilha dos pedidos pagos por mês, PDF, impressão, CSV e botão **Google Planilhas** (cria e atualiza a planilha “Nuvella — Pedidos” na conta Google da loja) |
| **Agenda de entregas** | Calendário do mês (setas e "Hoje"): entregas, prazos, atrasos e os compromissos da sua Google Agenda no mesmo quadro. Clique num dia para ver tudo dele, criar um compromisso (vai direto para o Google) ou apagar um compromisso. Embaixo, os **pedidos pagos sem dia de entrega** |
| **Funil de tráfego** (só admin) | Visitas do site → viram produto → carrinho → dados → pedido → pago, com a % de cada etapa, faturamento e uma tabela **de onde vêm as vendas** (Instagram, WhatsApp, anúncio, campanha). Tem um gerador de **link rastreado** para cada post ou anúncio |
| **Produtos** | Nomes, fotos, preços (varejo e atacado) e estoque. **O site lê daqui** |
| **Instagram** *(só admin)* | Conta conectada, últimas 24 postagens com curtidas e comentários, **respostas automáticas** estilo ManyChat (palavra-chave no comentário ou no direct → resposta sozinha) e as últimas mensagens recebidas |
| **Opiniões** | Opiniões que as clientes deixam no site; esconda as que não quiser mostrar |
| **Minha conta** | Dados do login, **trocar senha**, instalar o painel e ligar os avisos |

**Só a administradora muda a situação do pedido** (novo → em produção → pronto → enviado → concluído). A vendedora vê a etiqueta e pode anotar observações. Isso vale também no banco: o gatilho `proteger_status` recusa a troca feita por quem não é admin.

**Atraso:** passou do prazo máximo e o pedido não saiu, ele aparece como *Atrasado* (contador vermelho no menu, aviso na tela uma vez por dia e notificação no celular).

## Entrar

Login só com **e-mail e senha** (Supabase Auth). *Esqueci a senha* manda um link para o e-mail; o link abre o painel direto em *Minha conta* para criar a senha nova. Sai sozinho depois de 60 min sem uso (`config.js`).

Para o link de senha funcionar, em **Authentication > URL Configuration** coloque o endereço do painel em *Site URL* e em *Redirect URLs*.

## Instalar o painel (baixar como aplicativo)

O painel é um PWA. No Chrome/Edge (Android ou computador) aparece o botão **Instalar o painel** no menu. No iPhone: Safari > Compartilhar > *Adicionar à Tela de Início*. Abre com o ícone da Nuvella, em tela cheia. Os dados nunca ficam guardados no aparelho: só a “casca” do painel.

## Avisos no celular

1. **Com o painel aberto ou instalado:** menu > *Avisos no celular* > *Ligar avisos neste aparelho*. Avisa quando um pedido é pago e mostra os atrasados do dia.
2. **Mesmo com o painel fechado (app ntfy):** crie o segredo `NTFY_TOPICO` no Supabase com um nome difícil de adivinhar (12 a 64 letras/números, ex.: `nuvella-pedidos-8kq3m2x7`) e assine esse tópico no app **ntfy**. Chega um aviso a cada pagamento confirmado. Para o resumo diário de atrasos, publique a função `avisos` e agende no SQL Editor:
   ```sql
   select cron.schedule('avisos-nuvella', '0 11 * * *', $$
     select net.http_post('https://lwczufewpptvcxyyybcp.supabase.co/functions/v1/avisos',
       headers => jsonb_build_object('x-webhook-secret', 'O-MESMO-WEBHOOK_SECRET'));
   $$);
   ```
   (11h UTC = 8h em Fortaleza. Precisa das extensões `pg_cron` e `pg_net`, em Database > Extensions.)

O tópico antigo das avaliações saiu do site, porque estava público no GitHub. Use um tópico **novo**. O aviso leva só o número e o valor do pedido, nenhum dado da cliente.

## Como colocar no ar

**1. Banco.** No SQL Editor do Supabase, cole todo o `../supabase/loja-toque-de-mae.sql` e clique em **Run**. Pode rodar de novo sem quebrar.

**2. Usuária admin.** Em **Authentication > Users > Add user**, crie o e-mail e a senha da dona da loja. O primeiro usuário vira admin sozinho. Depois desligue *Allow new users to sign up*. Para liberar uma vendedora:
```sql
update public.perfis set papel = 'vendedor'
 where id = (select id from auth.users where email = 'EMAIL-DA-VENDEDORA');
```

**3. Funções** (com a [CLI do Supabase](https://supabase.com/docs/guides/cli), da pasta principal da loja):
```bash
supabase functions deploy google-oauth --no-verify-jwt --project-ref lwczufewpptvcxyyybcp
supabase functions deploy google       --no-verify-jwt --project-ref lwczufewpptvcxyyybcp
supabase functions deploy instagram    --no-verify-jwt --project-ref lwczufewpptvcxyyybcp
supabase functions deploy avisos       --no-verify-jwt --project-ref lwczufewpptvcxyyybcp
```
(As de pagamento estão no LEIA-ME principal. `--no-verify-jwt` porque Google, Meta e o agendador não mandam login; cada função confere o login ou a senha por dentro.)

## Google Agenda e Google Planilhas

Tudo logado na **conta Google da loja**.

1. No [Google Cloud Console](https://console.cloud.google.com/): crie um projeto e ative **Google Calendar API**, **Google Drive API** e **Google Sheets API**.
2. *Tela de consentimento OAuth*, tipo Externo, com o e-mail da loja como usuário de teste.
3. *Credenciais > ID do cliente OAuth > Aplicativo da Web*, com o redirecionamento `https://lwczufewpptvcxyyybcp.supabase.co/functions/v1/google-oauth`.
4. Em **Edge Functions > Secrets**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PAINEL_URL` (endereço do painel), `GOOGLE_CONTA` (e-mail da loja; o painel recusa outra conta) e `WEBHOOK_SECRET` (senha longa).
5. No painel: **Agenda de entregas > Conectar Google**.

Cada pedido com dia de entrega (ou prazo) entra na Google Agenda e muda junto quando você muda o pedido. O botão **Google Planilhas** (aba Planilha) cria a planilha “Nuvella — Pedidos” com as abas *Pedidos* e *Itens* e reescreve tudo a cada clique. Compromissos criados pelo calendário do painel vão para a sua agenda principal; só dá para apagar pelo painel os compromissos, nunca o evento de um pedido (esse muda junto com o pedido). O Google só deixa o painel ver os eventos da agenda e os arquivos que o próprio painel criou.

## Funil de tráfego

O site grava cada etapa da compra uma vez por visita, com um código aleatório (nenhum nome, telefone ou IP). A origem vem do link: use o **Link rastreado** da aba Funil (ex.: `https://enzokaleb01.github.io/nuvella/?utm_source=instagram&utm_medium=stories&utm_campaign=natal`). Sem link rastreado, o site tenta descobrir pelo endereço de onde a pessoa veio (Instagram, Google, Facebook…), senão marca “direto”. "Pagos" só conta pedido com pagamento aprovado pelo Inter. O banco aceita no máximo 3.000 registros a cada 10 minutos (trava contra robô) e apaga visitas com mais de 13 meses.

## Instagram (respostas automáticas)

1. A conta do Instagram precisa ser **profissional** e ligada a uma página do Facebook.
2. Em [developers.facebook.com](https://developers.facebook.com/), crie um app (tipo Empresa), adicione **Instagram** e gere um token de acesso de longa duração com as permissões `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages` e `pages_show_list`. Anote o id da conta do Instagram.
3. No Supabase, **Edge Functions > Secrets**: `IG_TOKEN` (o token), `IG_USER_ID` (o id), `META_APP_SECRET` (Configurações do app > Básico > Chave secreta) e `META_VERIFY_TOKEN` (uma senha que você inventa, 12+ caracteres).
4. No app da Meta, em **Webhooks > Instagram**, URL de retorno `https://lwczufewpptvcxyyybcp.supabase.co/functions/v1/instagram`, token de verificação = o `META_VERIFY_TOKEN`, e assine **comments** e **messages**.
5. No painel, aba **Instagram > Nova resposta**: palavras-chave, resposta no comentário e/ou mensagem no direct.

Enquanto o app da Meta estiver em modo de desenvolvimento, só responde contas marcadas como testadoras. Para responder todo mundo, a Meta pede a revisão do app. O token de longa duração vale 60 dias: quando vencer, o painel avisa e é só trocar o `IG_TOKEN`.

## Segurança verificada

- O navegador só tem a chave **publishable/anon**. Tokens do Google, do Instagram, do Inter e o tópico do ntfy ficam só nos *Secrets* do Supabase.
- **RLS em todas as tabelas**, inclusive `pedidos_historico`, `ig_automacoes` e `ig_eventos` (só admin). A troca de situação é conferida no banco (`proteger_status`), não só na tela.
- O webhook do Instagram confere a assinatura `X-Hub-Signature-256` com a chave secreta do app; a planilha é escrita como texto (sem fórmulas); textos entram na tela com `textContent`.
- “Esqueci a senha” responde igual para qualquer e-mail (não revela quem tem conta). Senha nova pede 8+ caracteres com letras e números.
- O service worker não guarda nenhum dado: só HTML, JS, fontes e ícones do painel.
