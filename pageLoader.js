const axios = require('axios');
const config = require('./config');

const GRAPH_API_VERSION = 'v18.0';
const BASE_URL = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

function slugifyPageName(name, fallbackId) {
  const slug = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toLowerCase()
    .slice(0, 30);
  return slug || String(fallbackId);
}

/**
 * Coleta todos os tokens universais configurados nas variáveis de ambiente:
 * META_SYSTEM_TOKEN, META_SYSTEM_TOKEN_2, META_SYSTEM_TOKEN_3, ...
 */
function getUniversalTokens() {
  const tokens = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (
      (key === 'META_SYSTEM_TOKEN' || key.startsWith('META_SYSTEM_TOKEN_')) &&
      value &&
      !value.trim().startsWith('COLE_AQUI')
    ) {
      tokens.push({ envName: key, token: value.trim() });
    }
  }
  return tokens;
}

/**
 * Carrega automaticamente todas as Páginas vinculadas aos META_SYSTEM_TOKEN*
 * (Tokens Universais de Usuários do Sistema) e preenche config.pages em memória.
 */
async function loadPagesFromUniversalToken() {
  // Remove entrada de exemplo/placeholder caso ainda exista no config.js
  for (const key of Object.keys(config.pages)) {
    if (key.startsWith('COLE_O_ID')) {
      delete config.pages[key];
    }
  }

  const universalTokens = getUniversalTokens();
  if (universalTokens.length === 0) {
    const manualCount = Object.keys(config.pages).length;
    console.log(`[PAGES] Nenhum META_SYSTEM_TOKEN definido. Usando ${manualCount} página(s) manual(is) do config.js.`);
    return manualCount;
  }

  const defaultLang = (process.env.DEFAULT_LANG || 'pt').trim().toLowerCase();
  const defaultRegiao = (
    process.env.DEFAULT_REGIAO ||
    (defaultLang === 'es' ? 'latam' : defaultLang === 'en' ? 'usa' : 'brasil')
  ).trim().toLowerCase();

  let totalLoaded = 0;

  for (const { envName, token } of universalTokens) {
    let url = `${BASE_URL}/me/accounts`;
    let params = {
      fields: 'id,name,access_token,instagram_business_account{id,username}',
      limit: 100,
      access_token: token
    };

    const discovered = [];

    try {
      while (url) {
        const res = await axios.get(url, { params });
        const data = Array.isArray(res.data && res.data.data) ? res.data.data : [];
        discovered.push(...data);

        if (res.data && res.data.paging && res.data.paging.next) {
          url = res.data.paging.next;
          params = undefined;
        } else {
          url = null;
        }
      }

      for (const page of discovered) {
        if (!page.id || !page.access_token) continue;
        const existing = config.pages[page.id] || {};
        const slug = slugifyPageName(page.name, page.id);

        config.pages[page.id] = {
          name: existing.name || page.name,
          accessToken: page.access_token,
          linkParameter: existing.linkParameter || `s3=${slug}`,
          lang: existing.lang || defaultLang,
          regiao: existing.regiao || defaultRegiao,
          ...(existing.baseUrl ? { baseUrl: existing.baseUrl } : {}),
          ...(existing.exactUrl ? { exactUrl: true } : {}),
          ...(existing.messageText ? { messageText: existing.messageText } : {}),
          ...(existing.buttonTitle ? { buttonTitle: existing.buttonTitle } : {})
        };

        // Descobre automaticamente a conta do Instagram Business vinculada à Página
        if (page.instagram_business_account && page.instagram_business_account.id) {
          const ig = page.instagram_business_account;
          const igSlug = slugifyPageName(ig.username || page.name, ig.id);
          if (!config.instagramAccounts) config.instagramAccounts = {};
          config.instagramAccounts[ig.id] = {
            igId: ig.id,
            username: ig.username || igSlug,
            pageId: page.id,
            name: ig.username ? `@${ig.username} (IG)` : `${existing.name || page.name} (IG)`,
            accessToken: page.access_token,
            linkParameter: `s3=${igSlug}`,
            lang: existing.lang || defaultLang,
            regiao: existing.regiao || defaultRegiao,
            platform: 'instagram',
            ...(existing.baseUrl ? { baseUrl: existing.baseUrl } : {}),
            ...(existing.exactUrl ? { exactUrl: true } : {}),
            ...(existing.messageText ? { messageText: existing.messageText } : {}),
            ...(existing.buttonTitle ? { buttonTitle: existing.buttonTitle } : {})
          };
        }
      }

      totalLoaded += discovered.length;
      console.log(`[PAGES] ✅ [${envName}] ${discovered.length} página(s) carregada(s):`);
      for (const page of discovered) {
        const igInfo = page.instagram_business_account && page.instagram_business_account.id
          ? ` | IG: @${page.instagram_business_account.username || page.instagram_business_account.id}`
          : '';
        console.log(`        • ${page.name} (ID: ${page.id})${igInfo}`);
      }
    } catch (err) {
      const fbMsg = err.response && err.response.data && err.response.data.error
        ? err.response.data.error.message
        : err.message;
      console.error(`[PAGES ERROR] Falha ao carregar páginas de ${envName}: ${fbMsg}`);
    }
  }

  return totalLoaded;
}

/**
 * Inscreve todas as páginas carregadas no Webhook (campo "feed").
 */
async function subscribeAllPages(targetPageId) {
  const results = [];
  for (const pageId of Object.keys(config.pages)) {
    if (targetPageId && pageId !== targetPageId) continue;
    const page = config.pages[pageId];
    if (!page || !page.accessToken) {
      console.log(`[SUBSCRIBE] Pulando ${page ? page.name : pageId}: sem token.`);
      continue;
    }

    try {
      const url = `${BASE_URL}/${pageId}/subscribed_apps`;
      const res = await axios.post(
        url,
        { subscribed_fields: ['feed'] },
        { params: { access_token: page.accessToken } }
      );
      console.log(`[SUBSCRIBE] ✅ ${page.name} (${pageId}) inscrita com sucesso!`, res.data);
      results.push({ pageId, name: page.name, ok: true });
    } catch (e) {
      const errData = e.response ? e.response.data : e.message;
      console.log(`[SUBSCRIBE] ❌ Erro ao inscrever ${page.name} (${pageId}):`, errData);
      results.push({ pageId, name: page.name, ok: false, error: errData });
    }
  }
  return results;
}

module.exports = {
  loadPagesFromUniversalToken,
  subscribeAllPages,
  getUniversalTokens
};
