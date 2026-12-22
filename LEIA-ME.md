# BrabusBurg — Catálogo online com pedidos

Cardápio online em que o cliente escolhe os itens, informa o endereço e paga por **Pix, cartão ou conta Mercado Pago**, ou escolhe **pagar na entrega** (dinheiro com ou sem troco, maquininha ou Pix). O pedido chega no **WhatsApp da loja, de graça**, enviado pelo próprio cliente: assim que o pedido fica garantido, o site abre o WhatsApp dele com a mensagem completa já escrita (itens, endereço, valores, pagamento e troco), e ele só toca em **Enviar**. Os pedidos online só liberam a mensagem depois que o Mercado Pago aprova o pagamento.

## Painel da loja (para a dona)

Fica em `https://SEU-USUARIO.github.io/brabusburg/admin.html` (também tem o link **Área da loja** no rodapé do cardápio). Ela entra com e-mail e senha e tem 3 abas:

- **Pedidos:** os pedidos chegam sozinhos (atualiza a cada 20 segundos). Um botão grande avança o pedido: *Começar preparo → Saiu para entrega → Marcar como entregue*. O botão **Avisar cliente no WhatsApp** já abre a mensagem pronta para o cliente. Pedido online que ainda não foi pago aparece com o aviso "Não prepare".
- **Cardápio:** mudar preço, nome, descrição e foto (tirada na hora pelo celular); ligar e desligar **Disponível** quando algo acaba; criar produtos e **combos**, escolhendo os itens que vão dentro (o painel mostra quanto o cliente economiza). O botão **Categorias** cria, renomeia, esconde, reordena e apaga categorias.
- **Loja:** abrir e fechar a loja, taxa de entrega, pedido mínimo, horário e o WhatsApp que recebe os pedidos.

**Combos:** um combo fica numa categoria marcada como "categoria de combos". Se algum item de dentro acabar, o combo some sozinho do cardápio até o item voltar.

## Como as peças se ligam

| Peça | Serviço (plano grátis) | Pasta |
|---|---|---|
| Site do cardápio | GitHub Pages | `docs/` |
| Cardápio e pedidos | Supabase (banco de dados) | `supabase/schema.sql` |
| Servidor de pedidos e pagamentos | Cloudflare Workers | `worker/` |
| Pedido no WhatsApp da loja | Link do WhatsApp (grátis) | `docs/js/mensagem.js` |
| Aviso extra (opcional) | Bot do Telegram | (configurado no Worker) |
| Pagamento online | Mercado Pago Checkout Pro | (configurado no Worker) |

Como funciona um pedido:
1. O cliente monta a sacola no site e finaliza.
2. O site envia o pedido ao Worker. O Worker confere os preços no banco (o navegador nunca define o preço) e salva o pedido.
3. **Pagar na entrega:** o pedido já fica garantido e o cliente vai para a página `pedido.html`.
   **Pagar online:** o cliente vai para o Mercado Pago. Quando o pagamento é aprovado, o Mercado Pago avisa o Worker, que marca o pedido como pago, e o cliente volta para `pedido.html`.
4. Assim que o pedido está garantido, a página **abre o WhatsApp do cliente sozinha** com o pedido escrito para o número da loja. Ele toca em **Enviar** e a loja recebe. Se voltar para a página, o botão grande **Enviar pedido** continua lá (o WhatsApp abre sozinho só uma vez por pedido).
5. Todo pedido fica salvo no Supabase, mesmo que o cliente não envie a mensagem.

> **Pedido pago online:** antes de preparar, confira se o pagamento aparece no app do Mercado Pago (ou na tabela `pedidos` com status `pago`). A mensagem é escrita pelo site, mas é enviada do celular do cliente, então quem quiser poderia editá-la.

> **Modo demonstração:** enquanto `docs/js/config.js` não estiver preenchido, o site funciona com o cardápio de exemplo e não envia pedidos. Dá para mostrar à cliente antes de configurar tudo.

---

## Passo 1 — Supabase (banco de dados)

1. Crie uma conta em supabase.com e um **New project** (região: São Paulo).
2. Abra `supabase/schema.sql`, troque `EMAIL-DA-DONA@exemplo.com` (última linha) pelo e-mail da dona, cole tudo em **SQL Editor → New query** e clique em **Run**. É um arquivo só: cria cardápio, combos, categorias, pedidos, fotos e permissões.
3. **Crie o login da dona:** em **Authentication → Users → Add user → Create new user**, use o mesmo e-mail e marque **Auto Confirm User**. Ela mesma digita a senha que quiser.
4. **Bloqueie cadastros de estranhos:** em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. (Mesmo que alguém crie conta, só o e-mail da dona entra no painel.)
5. Em **Authentication → URL Configuration**, coloque em *Site URL* o endereço do site (passo 5). Isso faz o "Esqueci minha senha" funcionar.
6. Em **Project Settings → API Keys**, anote:
   - **Project URL** (em Settings → Data API ou na página inicial do projeto) → vai em `SUPABASE_URL`
   - **Publishable key** (`sb_publishable_...`) → vai em `SUPABASE_ANON_KEY` no site (pode ficar pública)
   - **Secret key** (`sb_secret_...`) → vai em `SUPABASE_SERVICE_KEY` no Worker (**secreta**: nunca no site)

Depois disso, **tudo do dia a dia se faz pelo painel da loja**: não precisa mais abrir o Supabase. Os produtos e preços que vêm no arquivo são **exemplos**: troque pelo painel.

## Passo 2 — Bot do Telegram (OPCIONAL)

Não é obrigatório: os pedidos já chegam pelo WhatsApp enviado pelo cliente. Use o Telegram só se quiser um aviso automático extra, que chega mesmo se o cliente não tocar em Enviar. Se pular este passo, deixe `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` sem cadastrar.

1. No Telegram, fale com **@BotFather**, mande `/newbot` e siga os passos. Anote o **token**: ele vai em `TELEGRAM_BOT_TOKEN`.
2. Mande qualquer mensagem para o seu bot. Se quiser avisar várias pessoas, crie um grupo e adicione o bot.
3. Abra no navegador `https://api.telegram.org/botSEU_TOKEN/getUpdates` e copie o número em `"chat":{"id": ...}`. Ele vai em `TELEGRAM_CHAT_ID` (em grupos, o número começa com `-`).

## Passo 3 — Mercado Pago

1. Entre em mercadopago.com.br/developers com a conta da loja → **Suas integrações → Criar aplicação**, escolhendo pagamentos online com **Checkout Pro**.
2. Em **Credenciais de produção**, copie o **Access Token**: ele vai em `MP_ACCESS_TOKEN` (**secreto**).
3. Depois de publicar o Worker (passo 4), volte em **Webhooks → Configurar notificações**:
   - URL de produção: `https://SEU-WORKER.workers.dev/webhook/mercadopago`
   - Evento: **Pagamentos**
   - Salve e copie a **assinatura secreta**: ela vai em `MP_WEBHOOK_SECRET`.
4. Para receber por Pix, a conta Mercado Pago precisa ter uma **chave Pix cadastrada**.

> Para testar sem dinheiro de verdade, use as **credenciais de teste** e os usuários de teste do painel. Depois troque pelo Access Token de produção.

## Passo 4 — Cloudflare Worker (servidor de pedidos)

**Pelo painel (sem instalar nada):**
1. Em dash.cloudflare.com, vá em **Workers & Pages → Create → Create Worker**, dê o nome `brabusburg-api` e clique em **Deploy**.
2. Clique em **Edit code**, apague o código de exemplo, cole todo o conteúdo de `worker/src/index.js` e clique em **Deploy**.
3. Em **Settings → Variables and Secrets**, adicione:

| Nome | Tipo | Valor |
|---|---|---|
| `SITE_URL` | Text | `https://SEU-USUARIO.github.io/brabusburg` |
| `ALLOWED_ORIGIN` | Text | `https://SEU-USUARIO.github.io` |
| `SUPABASE_URL` | Text | Project URL do Supabase |
| `TAXA_ENTREGA` | Text | reserva, ex.: `5.00` (vale a do painel) |
| `PEDIDO_MINIMO` | Text | reserva, ex.: `0` (vale a do painel) |
| `SUPABASE_SERVICE_KEY` | **Secret** | secret key (`sb_secret_...`) |
| `MP_ACCESS_TOKEN` | **Secret** | Access Token do Mercado Pago |
| `MP_WEBHOOK_SECRET` | **Secret** | assinatura secreta do webhook |
| `TELEGRAM_BOT_TOKEN` | **Secret** | token do bot (opcional) |
| `TELEGRAM_CHAT_ID` | **Secret** | id do chat ou grupo (opcional) |

4. Anote o endereço do Worker (`https://brabusburg-api.SEU-NOME.workers.dev`).

*Alternativa pelo terminal:* dentro de `worker/`, rode `npm install`, depois `npx wrangler login`, edite `wrangler.toml`, cadastre cada segredo com `npx wrangler secret put NOME` e publique com `npx wrangler deploy`.

## Passo 5 — Site no GitHub Pages

1. Edite `docs/js/config.js` com `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `API_URL` (endereço do Worker). O resto (WhatsApp, taxa, horário, loja aberta) a dona ajusta no **painel → Loja**.
2. Crie um repositório **público** chamado `brabusburg` no GitHub e envie todos os arquivos desta pasta.
3. Em **Settings → Pages**: *Source* = **Deploy from a branch**, *Branch* = `main`, pasta **`/docs`** → **Save**.
4. Em alguns minutos o site fica em `https://SEU-USUARIO.github.io/brabusburg/`.
5. *(Recomendado)* Em **Settings → Secrets and variables → Actions**, crie `SUPABASE_URL` e `SUPABASE_ANON_KEY`. O robô em `.github/workflows/manter-supabase-ativo.yml` consulta o banco a cada 3 dias para ele não ser pausado.

## Passo 6 — Teste completo

0. Entre no painel (`admin.html`) com o e-mail da dona, vá em **Loja** e salve o **WhatsApp que recebe os pedidos**.
1. Faça um pedido **pagando na entrega**, com dinheiro e troco. O WhatsApp deve abrir sozinho com o pedido e o troco calculado. Envie e confira se chegou no WhatsApp da loja.
2. Faça um pedido **com Pix** (com credenciais de teste ou um valor baixo). Depois de pagar, a página deve mostrar "Pagamento confirmado!" e abrir o WhatsApp com a mensagem **PAGO ONLINE**.
3. Se algo não chegar: Cloudflare → seu Worker → **Logs** mostra os erros.

---

## Custos e limites

- **GitHub Pages, Cloudflare Workers, Supabase, WhatsApp (pelo link) e Telegram:** gratuitos no uso de uma hamburgueria.
- **Mercado Pago:** não é gratuito. Ele cobra uma **taxa sobre cada venda online**, que varia conforme o meio de pagamento e o prazo de recebimento escolhido na conta. Pedidos pagos na entrega não passam pelo Mercado Pago.
- **Supabase grátis:** pausa o projeto depois de cerca de uma semana sem uso. Os próprios pedidos e o robô do passo 5 mantêm o banco ativo. Se pausar, basta clicar em **Resume project** no painel, e nenhum dado se perde.

## Segurança

- Nenhuma chave secreta fica no site. A publishable key e a URL do Supabase podem ser públicas, porque o banco só deixa ler o cardápio.
- Os preços são sempre calculados no servidor a partir do banco.
- O pagamento só é marcado como pago depois que o Worker confere direto na API do Mercado Pago. Se o valor pago for diferente do total, a loja recebe um alerta.
