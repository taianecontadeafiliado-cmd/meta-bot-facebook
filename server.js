const express = require('express');
const bodyParser = require('body-parser');
const config = require('./config');
const { addToQueue, addInstagramToQueue, getQueueLength, getQueueStats } = require('./queueManager');
const { loadPagesFromUniversalToken, subscribeAllPages } = require('./pageLoader');

const app = express();
app.use(bodyParser.json());

// Rota de Teste para garantir que o servidor está online
app.get('/', (req, res) => {
  res.send('Bot da Meta está online e rodando!');
});

// Rota para consultar a fila de cada página
app.get('/fila', (req, res) => {
  const total = getQueueLength ? getQueueLength() : 0;
  res.json({
    status: 'online',
    total_na_fila: total,
    paginas: getQueueStats ? getQueueStats() : {},
    timestamp: new Date().toISOString()
  });
});

// Rota para consultar quais páginas e contas IG foram carregadas (sem expor tokens)
app.get('/paginas', (req, res) => {
  const lista = Object.entries(config.pages).map(([id, p]) => ({
    id,
    name: p.name,
    lang: p.lang,
    regiao: p.regiao,
    linkParameter: p.linkParameter
  }));
  const listaIg = Object.entries(config.instagramAccounts || {}).map(([id, ig]) => ({
    id,
    username: ig.username,
    name: ig.name,
    pageId: ig.pageId,
    lang: ig.lang,
    regiao: ig.regiao,
    linkParameter: ig.linkParameter
  }));
  res.json({
    status: 'online',
    total_paginas: lista.length,
    paginas: lista,
    total_instagram: listaIg.length,
    instagram: listaIg,
    timestamp: new Date().toISOString()
  });
});

/**
 * GET /webhook
 * O Facebook chama essa rota uma vez para verificar se o seu servidor é legítimo.
 */
app.get('/webhook', (req, res) => {
  const VERIFY_TOKEN = config.VERIFY_TOKEN;

  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      console.log('[WEBHOOK] Verificado com sucesso pelo Facebook!');
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  } else {
    res.sendStatus(400);
  }
});

/**
 * POST /webhook
 * O Facebook chama essa rota toda vez que há uma interação (ex: um comentário) na sua página.
 */
app.post('/webhook', (req, res) => {
  const body = req.body;
  console.log("\n[NOVO POST NO WEBHOOK RECEBIDO]:", JSON.stringify(body, null, 2));

  // Verifica se o evento veio de uma Página
  if (body.object === 'page') {
    body.entry.forEach(function(entry) {
      // Pega o ID da Página que recebeu o comentário
      const pageId = entry.id;

      // Itera sobre as mudanças (comentários)
      if (entry.changes) {
        entry.changes.forEach(function(change) {
          if (change.field === 'feed' && change.value.item === 'comment') {
            
            // Ignora se for nós mesmos comentando/respondendo
            if (change.value.from.id === pageId) return;

            const commentId = change.value.comment_id;
            const postId = change.value.post_id || change.value.video_id || change.value.parent_id || '';
            const message = change.value.message ? change.value.message.toLowerCase() : '';

            console.log(`[NOVO COMENTÁRIO] Página: ${pageId} | Post: ${postId} | Texto: "${message}"`);

            // MODO DE PRODUÇÃO:
            // O robô vai responder a TODOS os comentários
            // Pega apenas o primeiro nome da pessoa (com fallback no idioma da página)
            const pageCfg = config.pages[pageId];
            const fallbackName = pageCfg && pageCfg.lang === 'es' ? "hermosa" : pageCfg && pageCfg.lang === 'en' ? "lovely" : "linda";
            const fullName = change.value.from.name || fallbackName;
            const firstName = fullName.split(' ')[0];

            // Manda pra fila de processamento (para aplicar o atraso humano)
            addToQueue(pageId, commentId, firstName, postId);
          }
        });
      }

      // Itera sobre mensagens/recibos de leitura caso a página esteja inscrita em messaging
      if (entry.messaging) {
        entry.messaging.forEach(function(msgEvent) {
          if (msgEvent.read) {
            const senderId = msgEvent.sender ? msgEvent.sender.id : '';
            console.log(`[MSG LIDA/ABERTA] Usuário ${senderId} leu a mensagem da página ${pageId}!`);
            const { logBotEvent } = require('./supabaseLogger');
            const pageCfg = config.pages[pageId];
            logBotEvent('msg_lida', {
              sessionId: `bot_read_${senderId}_${msgEvent.read.watermark || Date.now()}`,
              canal: pageCfg ? pageCfg.name : 'pagina',
              idioma: pageCfg && pageCfg.lang ? pageCfg.lang : 'pt',
              regiao: pageCfg && pageCfg.regiao ? pageCfg.regiao : 'brasil',
              pageId: pageId,
              metadata: {
                user_id: senderId,
                watermark: msgEvent.read.watermark
              }
            }).catch(() => {});
          }
        });
      }
    });

    // Retorna 200 OK rapidamente para o Facebook não achar que o servidor travou
    res.status(200).send('EVENT_RECEIVED');
  } else if (body.object === 'instagram') {
    (body.entry || []).forEach(function(entry) {
      const igId = entry.id;
      if (entry.changes) {
        entry.changes.forEach(function(change) {
          if (change.field === 'comments' && change.value) {
            const val = change.value;
            const fromId = val.from && val.from.id ? String(val.from.id) : '';
            // Ignora se for a própria conta do Instagram comentando/respondendo
            if (fromId === String(igId)) return;

            const commentId = val.id;
            const mediaId = (val.media && val.media.id) || '';
            const message = val.text ? String(val.text).toLowerCase() : '';

            console.log(`[NOVO COMENTÁRIO IG] Conta: ${igId} | Mídia: ${mediaId} | Texto: "${message}"`);

            const igCfg = config.instagramAccounts && config.instagramAccounts[igId];
            const fallbackName = igCfg && igCfg.lang === 'es' ? 'hermosa' : igCfg && igCfg.lang === 'en' ? 'lovely' : 'linda';
            const senderName = (val.from && val.from.username) || fallbackName;

            addInstagramToQueue(igId, commentId, senderName, mediaId);
          }
        });
      }
    });

    res.status(200).send('EVENT_RECEIVED');
  } else {
    res.sendStatus(404);
  }
});

// Inicia o servidor na porta 3000 (ou PORT do Render) e carrega as páginas do Token Universal
const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);
  console.log(`Seu Token de Verificação é: ${config.VERIFY_TOKEN}`);

  const total = await loadPagesFromUniversalToken();
  if (total > 0 && String(process.env.AUTO_SUBSCRIBE).toLowerCase() === 'true') {
    await subscribeAllPages();
  }

  // Atualiza automaticamente a lista de páginas a cada 6 horas
  setInterval(async () => {
    const count = await loadPagesFromUniversalToken();
    if (count > 0 && String(process.env.AUTO_SUBSCRIBE).toLowerCase() === 'true') {
      await subscribeAllPages();
    }
  }, 6 * 60 * 60 * 1000);
});
