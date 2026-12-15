# Robô de Comentários e DM para Páginas do Facebook

Este robô escuta comentários novos nas suas Páginas do Facebook via Webhook da Meta e:
1. Envia uma **mensagem privada (DM)** com o nome da pessoa e um botão com o seu link.
2. Responde **publicamente no comentário** (com variações naturais em `replies.json`) avisando para olhar as mensagens.
3. Controla automaticamente a **fila e o limite da Meta** por página (até 700 DMs/hora por página) para evitar bloqueios.

---

## Passo 1 — Instalar as dependências

Você precisa ter o **Node.js** instalado no computador (ou subir direto em um servidor como Render / Railway).

No terminal, dentro desta pasta, rode:

```bash
npm install
```

---

## Passo 2 — Colocar os seus tokens

1. Copie o arquivo `.env.example` e renomeie a cópia para `.env`.
2. Abra o `.env` e preencha:
   - `VERIFY_TOKEN`: crie uma senha qualquer (você vai colar essa mesma senha no Webhook da Meta).
   - `TOKEN_PAGINA_1`: cole o **Page Access Token** da sua Página do Facebook.
   - `BASE_URL_PT`: cole o link para onde o botão da DM deve levar.

> **Importante:** Nunca compartilhe o arquivo `.env` nem envie ele para o GitHub. Se hospedar no **Render** ou **Railway**, cadastre essas mesmas chaves na aba **Environment Variables** do painel.

---

## Passo 3 — Descobrir o ID da sua Página e configurar o `config.js`

1. Com o token já colocado no `.env`, rode no terminal:

```bash
node getIds.js
```

Ele vai mostrar o **Nome** e o **ID numérico** da sua página.

2. Abra o arquivo `config.js` e atualize:
   - Em `pages`, troque `"COLE_O_ID_DA_PAGINA_1_AQUI"` pelo ID numérico da sua página e ajuste o `name` e o `linkParameter`.
   - Em `languages.pt`, edite `messageText` (texto da DM) e `buttonTitle` (texto do botão). Use `{{first_name}}` onde quiser que apareça o primeiro nome da pessoa.
   - Se quiser mudar as respostas públicas nos comentários, edite `replies.json` (PT), `replies_es.json` (ES) ou `replies_en.json` (EN).

---

## Passo 4 — Subir o servidor

Para rodar localmente:

```bash
npm start
```

Para rodar 24h na internet (recomendado), suba este projeto no **Render**, **Railway** ou VPS:
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- Cadastre as variáveis do `.env` nas **Environment Variables** da hospedagem.

Você pode testar se o servidor está no ar abrindo a URL dele no navegador (aparece `Bot da Meta está online e rodando!`) e acompanhar a fila em `/fila`.

---

## Passo 5 — Conectar no Meta for Developers

1. No seu App do **Meta for Developers** → **Webhooks** → selecione **Page**:
   - **URL de retorno de chamada:** `https://SUA-URL-DO-SERVIDOR/webhook`
   - **Token de verificação:** a mesma senha que você colocou em `VERIFY_TOKEN`
   - Assine o campo **`feed`** (para comentários).
2. Por fim, inscreva sua página no App rodando uma vez:

```bash
node subscribe.js
```

Pronto! A partir daí, todo comentário novo na página receberá a DM e a resposta pública automaticamente.
