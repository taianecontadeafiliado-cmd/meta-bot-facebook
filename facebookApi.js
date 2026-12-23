const axios = require('axios');
const repliesPt = require('./replies.json');
const repliesEs = require('./replies_es.json');
const repliesEn = require('./replies_en.json');

const GRAPH_API_VERSION = 'v18.0';
const BASE_URL = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

// Códigos de erro da Meta que significam "limite de uso atingido" (vale tentar de novo depois)
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80001, 80006]);
const RATE_LIMIT_SUBCODES = new Set([2446079]);

function describeError(error) {
  const status = error.response ? error.response.status : null;
  const fbError = error.response && error.response.data && error.response.data.error ? error.response.data.error : null;
  const code = fbError ? fbError.code : null;
  const subcode = fbError ? fbError.error_subcode : null;
  const message = fbError ? fbError.message : error.message;
  const rateLimited =
    status === 429 ||
    RATE_LIMIT_CODES.has(code) ||
    RATE_LIMIT_SUBCODES.has(subcode) ||
    /rate limit|too many calls|limit.*reached/i.test(message || '');
  return { status, code, subcode, message, rateLimited, isApiError: !!fbError };
}

/**
 * Envia uma mensagem privada (Direct) em resposta a um comentário.
 * Inclui o botão clicável.
 *
 * Retorna: { ok, rateLimited, calls, errorCode, errorSubcode, errorMessage }
 *  - calls: quantas chamadas à API da Meta foram feitas (conta para o limite por hora)
 */
async function sendDirectMessage(pageToken, commentId, messageText, buttonTitle, linkUrl, lang = 'pt') {
  const url = `${BASE_URL}/me/messages`;
  let calls = 0;
  try {
    const payload = {
      recipient: {
        comment_id: commentId
      },
      message: {
        attachment: {
          type: "template",
          payload: {
            template_type: "button",
            text: messageText,
            buttons: [
              {
                type: "web_url",
                url: linkUrl,
                title: buttonTitle
              }
            ]
          }
        }
      }
    };

    calls++;
    await axios.post(url, payload, {
      params: { access_token: pageToken }
    });
    console.log(`[API] DM enviada com sucesso para o comentário: ${commentId}`);
    return { ok: true, rateLimited: false, calls };
  } catch (error) {
    const err = describeError(error);
    console.error(`[API ERROR] Falha ao enviar DM:`, error.response ? JSON.stringify(error.response.data) : error.message);

    // Limite da Meta atingido: NÃO tenta o fallback (seria mais uma chamada recusada).
    // A fila guarda a mensagem e tenta de novo mais tarde.
    if (err.rateLimited) {
      return { ok: false, rateLimited: true, calls, errorCode: err.code, errorSubcode: err.subcode, errorMessage: err.message };
    }

    // Tenta fallback com texto simples caso a API recuse o botão para private_replies
    if (err.isApiError) {
      console.log(`[API] Tentando enviar como texto simples (Fallback)...`);
      try {
        calls++;
        const fallbackLabel = lang === 'es' ? 'Accede aquí' : lang === 'en' ? 'Tap here' : 'Acesse aqui';
        await axios.post(url, {
          recipient: { comment_id: commentId },
          message: { text: `${messageText}\n\n${fallbackLabel}: ${linkUrl}` }
        }, {
          params: { access_token: pageToken }
        });
        console.log(`[API] DM (Fallback) enviada com sucesso!`);
        return { ok: true, rateLimited: false, calls };
      } catch (fallbackError) {
        const fbErr = describeError(fallbackError);
        console.error(`[API ERROR] Falha no Fallback:`, fallbackError.response ? fallbackError.response.data : fallbackError.message);
        return { ok: false, rateLimited: fbErr.rateLimited, calls, errorCode: fbErr.code, errorSubcode: fbErr.subcode, errorMessage: fbErr.message };
      }
    }
    return { ok: false, rateLimited: false, calls, errorCode: err.code, errorSubcode: err.subcode, errorMessage: err.message };
  }
}

const replyIndexByLang = {
  pt: 0,
  es: 0,
  en: 0
};

/**
 * Responde publicamente o comentário do usuário (no idioma da página)
 */
async function replyToComment(pageToken, commentId, lang = 'pt') {
  try {
    const list = lang === 'es' ? repliesEs : lang === 'en' ? repliesEn : repliesPt;
    const currentIndex = replyIndexByLang[lang] || 0;
    const reply = list[currentIndex % list.length];
    replyIndexByLang[lang] = (currentIndex + 1) % list.length;
    
    const url = `${BASE_URL}/${commentId}/comments`;
    const payload = {
      message: reply
    };

    await axios.post(url, payload, {
      params: { access_token: pageToken }
    });
    console.log(`[API ${lang.toUpperCase()}] Comentário público respondido: "${reply}"`);
    return true;
  } catch (error) {
    console.error(`[API ERROR] Falha ao responder comentário público:`, error.response ? JSON.stringify(error.response.data) : error.message);
    return false;
  }
}

const postCache = {};

/**
 * Consulta a legenda e o link do vídeo na Graph API da Meta
 */
async function getPostDetails(pageToken, postId) {
  if (!postId) return { title: 'Vídeo Geral', slug: 'video', permalink: '' };
  if (postCache[postId]) return postCache[postId];

  try {
    const url = `${BASE_URL}/${postId}`;
    const res = await axios.get(url, {
      params: {
        access_token: pageToken,
        fields: 'message,permalink_url,created_time'
      }
    });

    const rawMessage = res.data.message || res.data.description || `Vídeo ${postId}`;
    const permalink = res.data.permalink_url || '';

    // Pega a primeira linha da legenda (até 50 caracteres)
    const firstLine = rawMessage.split('\n')[0].trim().slice(0, 50);

    // Gera um slug amigável para a URL
    const slug = firstLine
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/gi, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase();

    postCache[postId] = {
      title: firstLine,
      slug: slug || postId,
      permalink
    };

    console.log(`[API] Detalhes do vídeo obtidos: "${firstLine}" | Link: ${permalink}`);
    return postCache[postId];
  } catch (error) {
    console.warn(`[API WARN] Não foi possível carregar detalhes do post ${postId}:`, error.message);
    const fallback = {
      title: `Vídeo ${postId}`,
      slug: `video-${postId}`,
      permalink: ''
    };
    postCache[postId] = fallback;
    return fallback;
  }
}

/**
 * Envia uma mensagem privada (Direct) no Instagram em resposta a um comentário.
 * Tenta primeiro o botão clicável limpo (template_type: "button", igual ao Facebook),
 * depois card com botão ("generic"), e só usa texto com link em último caso.
 */
async function sendInstagramDirectMessage(pageId, pageToken, commentId, messageText, buttonTitle, linkUrl, lang = 'pt') {
  const url = `${BASE_URL}/${pageId}/messages`;
  let calls = 0;

  // 1. Tenta template "button" (mensagem completa + botão clicável limpo, sem URL gigante!)
  try {
    const buttonPayload = {
      recipient: { comment_id: commentId },
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: messageText,
            buttons: [
              {
                type: 'web_url',
                url: linkUrl,
                title: buttonTitle
              }
            ]
          }
        }
      }
    };
    calls++;
    await axios.post(url, buttonPayload, { params: { access_token: pageToken } });
    console.log(`[IG API] DM com BOTÃO enviada com sucesso para o comentário IG: ${commentId}`);
    return { ok: true, rateLimited: false, calls };
  } catch (error) {
    const err = describeError(error);
    console.warn(`[IG API] Template button recusado (${err.code}/${err.subcode}: ${err.message}). Tentando card generic...`);
    if (err.rateLimited) {
      return { ok: false, rateLimited: true, calls, errorCode: err.code, errorSubcode: err.subcode, errorMessage: err.message };
    }
  }

  // 2. Tenta template "generic" (card limpo com botão clicável — 100% nativo do Instagram!)
  try {
    const cardTitle = lang === 'es'
      ? '✨ Tus looks listos para copiar'
      : lang === 'en'
        ? '✨ Your ready-to-wear outfits'
        : '✨ Seus looks prontos para copiar';
    const cardSubtitle = lang === 'es'
      ? 'Toca el botón de abajo para abrir tus ideas de looks 👇'
      : lang === 'en'
        ? 'Tap the button below to see your outfit ideas 👇'
        : 'Toque no botão abaixo para ver seus looks 👇';

    const genericPayload = {
      recipient: { comment_id: commentId },
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'generic',
            elements: [
              {
                title: cardTitle,
                subtitle: cardSubtitle,
                buttons: [
                  {
                    type: 'web_url',
                    url: linkUrl,
                    title: buttonTitle
                  }
                ]
              }
            ]
          }
        }
      }
    };
    calls++;
    await axios.post(url, genericPayload, { params: { access_token: pageToken } });
    console.log(`[IG API] DM com CARD + BOTÃO (generic) enviada com sucesso para: ${commentId}`);
    return { ok: true, rateLimited: false, calls };
  } catch (error) {
    const err = describeError(error);
    console.warn(`[IG API] Template generic recusado (${err.code}/${err.subcode}: ${err.message}). Tentando fallback texto...`);
    if (err.rateLimited) {
      return { ok: false, rateLimited: true, calls, errorCode: err.code, errorSubcode: err.subcode, errorMessage: err.message };
    }
  }

  // 3. Último fallback: texto simples
  try {
    const label = lang === 'es' ? 'Accede aquí' : lang === 'en' ? 'Tap here' : 'Acesse aqui';
    calls++;
    await axios.post(url, {
      recipient: { comment_id: commentId },
      message: { text: `${messageText}\n\n${label}: ${linkUrl}` }
    }, {
      params: { access_token: pageToken }
    });
    console.log(`[IG API] DM (Fallback texto) enviada com sucesso para: ${commentId}`);
    return { ok: true, rateLimited: false, calls };
  } catch (error) {
    const err = describeError(error);
    console.error(`[IG API ERROR] Falha total ao enviar DM no Instagram:`, error.response ? JSON.stringify(error.response.data) : error.message);
    return { ok: false, rateLimited: err.rateLimited, calls, errorCode: err.code, errorSubcode: err.subcode, errorMessage: err.message };
  }
}

/**
 * Responde publicamente um comentário no Instagram (POST /{commentId}/replies)
 */
async function replyToInstagramComment(pageToken, commentId, lang = 'pt') {
  try {
    const list = lang === 'es' ? repliesEs : lang === 'en' ? repliesEn : repliesPt;
    const currentIndex = replyIndexByLang[lang] || 0;
    const reply = list[currentIndex % list.length];
    replyIndexByLang[lang] = (currentIndex + 1) % list.length;

    const url = `${BASE_URL}/${commentId}/replies`;
    await axios.post(url, { message: reply }, {
      params: { access_token: pageToken }
    });
    console.log(`[IG API ${lang.toUpperCase()}] Comentário público IG respondido: "${reply}"`);
    return true;
  } catch (error) {
    console.error(`[IG API ERROR] Falha ao responder comentário público IG:`, error.response ? JSON.stringify(error.response.data) : error.message);
    return false;
  }
}

const igMediaCache = {};

/**
 * Consulta legenda e permalink de um Reel/Post do Instagram na Graph API
 */
async function getInstagramMediaDetails(pageToken, mediaId) {
  if (!mediaId) return { title: 'Reel IG Geral', slug: 'ig-reel', permalink: '' };
  if (igMediaCache[mediaId]) return igMediaCache[mediaId];

  try {
    const url = `${BASE_URL}/${mediaId}`;
    const res = await axios.get(url, {
      params: {
        access_token: pageToken,
        fields: 'caption,permalink,timestamp'
      }
    });

    const rawCaption = res.data.caption || `Reel IG ${mediaId}`;
    const permalink = res.data.permalink || '';
    const firstLine = rawCaption.split('\n')[0].trim().slice(0, 50);

    const slug = firstLine
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/gi, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase();

    igMediaCache[mediaId] = {
      title: firstLine,
      slug: slug || `ig-${mediaId}`,
      permalink
    };

    console.log(`[IG API] Detalhes do Reel obtidos: "${firstLine}" | Link: ${permalink}`);
    return igMediaCache[mediaId];
  } catch (error) {
    console.warn(`[IG API WARN] Não foi possível carregar detalhes da mídia IG ${mediaId}:`, error.message);
    const fallback = {
      title: `Reel IG ${mediaId}`,
      slug: `ig-${mediaId}`,
      permalink: ''
    };
    igMediaCache[mediaId] = fallback;
    return fallback;
  }
}

module.exports = {
  sendDirectMessage,
  replyToComment,
  getPostDetails,
  sendInstagramDirectMessage,
  replyToInstagramComment,
  getInstagramMediaDetails
};
