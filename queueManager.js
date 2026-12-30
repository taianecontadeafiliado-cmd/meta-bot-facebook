const {
  sendDirectMessage,
  replyToComment,
  getPostDetails,
  sendInstagramDirectMessage,
  replyToInstagramComment,
  getInstagramMediaDetails
} = require('./facebookApi');
const config = require('./config');
const { logBotEvent } = require('./supabaseLogger');

/**
 * COMO A FILA FUNCIONA
 *
 * Cada página tem a SUA fila e o SEU limite (a regra da Meta é por página).
 *
 * 1. DM (resposta privada ao comentário)
 *    - Sai IMEDIATAMENTE, sem atraso artificial.
 *    - Limite: config.limits.dmPerHourPerPage por hora, por página (oficial da Meta: 750).
 *    - Se o limite encher (viralização), as DMs esperam na fila e a MAIS RECENTE sai primeiro,
 *      porque quem acabou de comentar é quem está mais quente pra comprar.
 *    - Se a Meta recusar por limite, a DM NÃO se perde: volta pra fila e tenta de novo depois.
 *
 * 2. Resposta pública no comentário
 *    - Fila separada e mais lenta, só depois que a DM saiu com sucesso.
 *    - Respostas muito antigas são descartadas (não adianta mais).
 */

const LIMITS = Object.assign({
  dmPerHourPerPage: 700,
  rateLimitPauseMs: 10 * 60 * 1000,
  dmMaxAgeMs: 7 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000,
  publicReplyDelay: { min: 6000, max: 12000 },
  publicReplyMaxAgeMs: 6 * 60 * 60 * 1000
}, config.limits || {});

const HOUR_MS = 60 * 60 * 1000;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const randomBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// Estado separado por página
const pageStates = {};

function getPageState(pageId) {
  if (!pageStates[pageId]) {
    pageStates[pageId] = {
      dmQueue: [],
      replyQueue: [],
      dmCallTimestamps: [], // horários das chamadas de DM na última hora (janela móvel)
      dmRunning: false,
      replyRunning: false,
      pausedUntil: 0,
      stats: { dmSent: 0, dmFailed: 0, dmRateLimited: 0, dmExpired: 0, repliesSent: 0, repliesSkipped: 0 }
    };
  }
  return pageStates[pageId];
}

// Evita processar o mesmo comentário duas vezes (a Meta às vezes reenvia o webhook)
const recentComments = new Set();
function alreadySeen(commentId) {
  if (recentComments.has(commentId)) return true;
  recentComments.add(commentId);
  if (recentComments.size > 20000) {
    const first = recentComments.values().next().value;
    recentComments.delete(first);
  }
  return false;
}

/**
 * Recebe um comentário novo (chamado pelo webhook)
 */
function addToQueue(pageId, commentId, senderName, postId) {
  const pageConfig = config.pages[pageId];
  if (!pageConfig) {
    console.log(`[QUEUE] Comentário ignorado. Página ${pageId} não está configurada no config.js.`);
    return;
  }
  if (alreadySeen(commentId)) {
    console.log(`[QUEUE] Comentário ${commentId} já recebido antes. Ignorando duplicado.`);
    return;
  }

  const state = getPageState(pageId);
  state.dmQueue.push({
    pageId,
    stateKey: pageId,
    platform: 'facebook',
    commentId,
    pageConfig,
    senderName,
    postId,
    receivedAt: Date.now()
  });

  console.log(`[QUEUE ${pageConfig.name}] Novo comentário. DMs na fila: ${state.dmQueue.length}`);

  if (!state.dmRunning) runDmWorker(pageId);
}

/**
 * Recebe um comentário novo do Instagram (chamado pelo webhook)
 */
function addInstagramToQueue(igId, commentId, senderName, mediaId) {
  const igConfig = config.instagramAccounts && config.instagramAccounts[igId];
  if (!igConfig) {
    console.log(`[IG QUEUE] Comentário ignorado. Conta IG ${igId} não foi carregada ainda.`);
    return;
  }
  if (alreadySeen(commentId)) {
    console.log(`[IG QUEUE] Comentário IG ${commentId} já recebido antes. Ignorando duplicado.`);
    return;
  }

  const stateKey = `ig_${igId}`;
  const state = getPageState(stateKey);
  state.dmQueue.push({
    pageId: igConfig.pageId,
    igId,
    stateKey,
    platform: 'instagram',
    commentId,
    pageConfig: igConfig,
    senderName,
    postId: mediaId,
    receivedAt: Date.now()
  });

  console.log(`[IG QUEUE ${igConfig.name}] Novo comentário IG. DMs na fila: ${state.dmQueue.length}`);

  if (!state.dmRunning) runDmWorker(stateKey);
}

/**
 * Quantas DMs ainda cabem na última hora para esta página
 */
function pruneOldCalls(state) {
  const cutoff = Date.now() - HOUR_MS;
  while (state.dmCallTimestamps.length && state.dmCallTimestamps[0] <= cutoff) {
    state.dmCallTimestamps.shift();
  }
}

/**
 * Worker de DMs de UMA página: envia na hora, respeitando o limite por hora
 */
async function runDmWorker(pageId) {
  const state = getPageState(pageId);
  state.dmRunning = true;

  try {
    while (state.dmQueue.length > 0) {
      const now = Date.now();

      // 1. Meta recusou por limite há pouco: espera a pausa acabar
      if (now < state.pausedUntil) {
        await sleep(state.pausedUntil - now);
        continue;
      }

      // 2. Limite da última hora cheio: espera liberar a vaga mais antiga
      pruneOldCalls(state);
      if (state.dmCallTimestamps.length >= LIMITS.dmPerHourPerPage) {
        const waitMs = state.dmCallTimestamps[0] + HOUR_MS - now + 100;
        console.log(`[LIMITE ${state.dmQueue[0].pageConfig.name}] ${state.dmCallTimestamps.length} DMs na última hora. Aguardando ${Math.ceil(waitMs / 1000)}s. Fila: ${state.dmQueue.length}`);
        await sleep(Math.min(waitMs, 60 * 1000));
        continue;
      }

      // 3. Pega o comentário MAIS RECENTE da fila
      const task = state.dmQueue.pop();

      // A Meta só aceita a DM até 7 dias depois do comentário
      if (now - task.receivedAt > LIMITS.dmMaxAgeMs) {
        state.stats.dmExpired++;
        console.log(`[EXPIRADO] Comentário ${task.commentId} passou do prazo de 7 dias. Descartado.`);
        continue;
      }

      await processDm(task, state);
    }
  } catch (err) {
    console.error(`[QUEUE ERROR] Worker de DM da página ${pageId} falhou:`, err.message);
  } finally {
    state.dmRunning = false;
    // Se chegou algo enquanto finalizava, reinicia
    if (state.dmQueue.length > 0) runDmWorker(pageId);
  }
}

function formatBaseUrl(rawUrl, platform = 'facebook') {
  if (!rawUrl) return '';
  let url = rawUrl;
  if (platform === 'instagram') {
    if (url.includes('s1=facebook')) {
      url = url.replace(/s1=facebook/gi, 's1=instagram');
    } else if (!url.includes('s1=')) {
      const sep = url.includes('?') ? '&' : '?';
      url = `${url}${sep}s1=instagram&`;
    }
  }
  if (url.endsWith('&') || url.endsWith('?')) return url;
  if (url.includes('s1=')) return `${url}&`;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}s1=${platform}&`;
}

function getPageCopyAndLocale(pageConfig, platform = 'facebook') {
  const lang = pageConfig.lang || 'pt';
  const regiao = pageConfig.regiao || (lang === 'es' ? 'latam' : lang === 'en' ? 'usa' : 'brasil');
  const langDefaults = (config.languages && config.languages[lang]) || {};

  const rawBaseUrl = pageConfig.baseUrl || langDefaults.baseUrl || config.baseUrl;
  const exactUrl = Boolean(pageConfig.exactUrl);
  const baseUrl = exactUrl ? rawBaseUrl : formatBaseUrl(rawBaseUrl, platform);
  const messageText = pageConfig.messageText || langDefaults.messageText || config.messageText;
  const buttonTitle = pageConfig.buttonTitle || langDefaults.buttonTitle || config.buttonTitle;

  return { lang, regiao, baseUrl, exactUrl, messageText, buttonTitle };
}

async function processDm(task, state) {
  const isInstagram = task.platform === 'instagram';
  const name = task.pageConfig.name;
  const { lang, regiao, baseUrl, exactUrl, messageText, buttonTitle } = getPageCopyAndLocale(task.pageConfig, task.platform || 'facebook');
  const waitedSec = Math.round((Date.now() - task.receivedAt) / 1000);
  console.log(`[DM ${name} (${lang.toUpperCase()})] Comentário: ${task.commentId} | Post: ${task.postId || 'N/A'} | Esperou ${waitedSec}s`);

  // Detalhes do vídeo (legenda e link) - fica em cache por post
  const videoDetails = isInstagram
    ? await getInstagramMediaDetails(task.pageConfig.accessToken, task.postId)
    : await getPostDetails(task.pageConfig.accessToken, task.postId);
  const nowTs = Math.floor(Date.now() / 1000);

  // Link com rastreamento completo (ou URL exata para afiliados Amazon)
  const trackingParams = `s2=${encodeURIComponent(videoDetails.slug)}&vid=${encodeURIComponent(task.postId || '')}&vurl=${encodeURIComponent(videoDetails.permalink || '')}&t=${nowTs}&${task.pageConfig.linkParameter}`;
  const finalLink = exactUrl ? baseUrl : `${baseUrl}${trackingParams}`;

  const dynamicMessage = messageText
    .replace(/\[Nome\]/gi, task.senderName || '')
    .replace(/\{\{first_name\}\}/gi, task.senderName || '')
    .replace(/\[first_name\]/gi, task.senderName || '');

  const result = isInstagram
    ? await sendInstagramDirectMessage(
        task.pageId,
        task.pageConfig.accessToken,
        task.commentId,
        dynamicMessage,
        buttonTitle,
        finalLink,
        lang
      )
    : await sendDirectMessage(
        task.pageConfig.accessToken,
        task.commentId,
        dynamicMessage,
        buttonTitle,
        finalLink,
        lang
      );

  // Toda chamada conta para o limite da Meta, mesmo as recusadas
  const callTime = Date.now();
  for (let i = 0; i < (result.calls || 1); i++) state.dmCallTimestamps.push(callTime);

  const baseLog = {
    sessionId: `bot_${task.commentId}`,
    canal: name || 'pagina',
    idioma: lang,
    regiao,
    videoId: task.postId,
    videoLegenda: videoDetails.title,
    videoUrl: videoDetails.permalink,
    recipientName: task.senderName,
    commentId: task.commentId,
    pageId: task.pageId
  };

  if (result.ok) {
    state.stats.dmSent++;
    // Registro no Supabase sem travar a fila
    logBotEvent('msg_enviada', {
      ...baseLog,
      metadata: { espera_segundos: waitedSec }
    }).catch(() => {});

    // Só responde publicamente se a DM realmente chegou
    const replyKey = task.stateKey || task.pageId;
    state.replyQueue.push({ ...task, dmSentAt: Date.now() });
    if (!state.replyRunning) runReplyWorker(replyKey);
    return;
  }

  if (result.rateLimited) {
    // Meta recusou por limite: devolve pra fila e pausa esta página
    state.stats.dmRateLimited++;
    state.dmQueue.push(task);
    state.pausedUntil = Date.now() + LIMITS.rateLimitPauseMs;
    console.warn(`[META LIMITE ${name}] Meta recusou por limite (código ${result.errorCode}). Pausando ${LIMITS.rateLimitPauseMs / 60000} min. Fila: ${state.dmQueue.length}`);
    logBotEvent('msg_falhou', {
      sessionId: `bot_fail_${task.commentId}_${Date.now()}`,
      canal: name,
      idioma: lang,
      regiao,
      videoId: task.postId,
      videoLegenda: videoDetails.title,
      commentId: task.commentId,
      pageId: task.pageId,
      metadata: {
        motivo: 'limite_meta',
        erro_codigo: result.errorCode,
        erro_subcodigo: result.errorSubcode,
        erro_mensagem: result.errorMessage,
        dms_ultima_hora: state.dmCallTimestamps.length,
        fila: state.dmQueue.length
      }
    }).catch(() => {});
    return;
  }

  // Outro erro (ex.: comentário apagado, já respondido): não adianta tentar de novo
  state.stats.dmFailed++;
  logBotEvent('msg_falhou', {
    sessionId: `bot_fail_${task.commentId}_${Date.now()}`,
    canal: name,
    idioma: lang,
    regiao,
    videoId: task.postId,
    videoLegenda: videoDetails.title,
    commentId: task.commentId,
    pageId: task.pageId,
    metadata: {
      motivo: 'erro',
      erro_codigo: result.errorCode,
      erro_subcodigo: result.errorSubcode,
      erro_mensagem: result.errorMessage
    }
  }).catch(() => {});
}

/**
 * Worker de respostas públicas de UMA página: mais lento, separado das DMs
 */
async function runReplyWorker(pageId) {
  const state = getPageState(pageId);
  state.replyRunning = true;

  try {
    while (state.replyQueue.length > 0) {
      // Mais recente primeiro
      const task = state.replyQueue.pop();

      if (Date.now() - task.receivedAt > LIMITS.publicReplyMaxAgeMs) {
        state.stats.repliesSkipped++;
        continue;
      }

      const lang = (task.pageConfig && task.pageConfig.lang) || 'pt';
      const ok = task.platform === 'instagram'
        ? await replyToInstagramComment(task.pageConfig.accessToken, task.commentId, lang)
        : await replyToComment(task.pageConfig.accessToken, task.commentId, lang);
      if (ok) state.stats.repliesSent++;

      const delay = randomBetween(LIMITS.publicReplyDelay.min, LIMITS.publicReplyDelay.max);
      await sleep(delay);
    }
  } catch (err) {
    console.error(`[QUEUE ERROR] Worker de respostas da página ${pageId} falhou:`, err.message);
  } finally {
    state.replyRunning = false;
    if (state.replyQueue.length > 0) runReplyWorker(pageId);
  }
}

/**
 * Total de DMs esperando (todas as páginas)
 */
function getQueueLength() {
  return Object.values(pageStates).reduce((sum, s) => sum + s.dmQueue.length, 0);
}

/**
 * Situação detalhada de cada página (rota /fila)
 */
function getQueueStats() {
  const result = {};
  for (const [pageId, state] of Object.entries(pageStates)) {
    pruneOldCalls(state);
    let name = pageId;
    if (pageId.startsWith('ig_')) {
      const igId = pageId.slice(3);
      name = (config.instagramAccounts && config.instagramAccounts[igId])
        ? config.instagramAccounts[igId].name
        : pageId;
    } else if (config.pages[pageId]) {
      name = config.pages[pageId].name;
    }
    result[name] = {
      dms_na_fila: state.dmQueue.length,
      respostas_publicas_na_fila: state.replyQueue.length,
      dms_ultima_hora: state.dmCallTimestamps.length,
      limite_por_hora: LIMITS.dmPerHourPerPage,
      pausado_ate: state.pausedUntil > Date.now() ? new Date(state.pausedUntil).toISOString() : null,
      desde_que_ligou: state.stats
    };
  }
  return result;
}

module.exports = {
  addToQueue,
  addInstagramToQueue,
  getQueueLength,
  getQueueStats
};
