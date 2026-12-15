require('dotenv').config();
const axios = require('axios');

/**
 * Descobre automaticamente o Nome e o ID das Páginas a partir do Token Universal
 * (META_SYSTEM_TOKEN) ou dos tokens individuais (TOKEN_*).
 */
async function getIds() {
  const cliToken = process.argv[2];
  const universalToken = cliToken || (process.env.META_SYSTEM_TOKEN || '').trim();

  if (universalToken && !universalToken.startsWith('COLE_AQUI')) {
    try {
      const res = await axios.get('https://graph.facebook.com/v18.0/me/accounts', {
        params: {
          fields: 'id,name',
          limit: 100,
          access_token: universalToken
        }
      });
      const pages = (res.data && res.data.data) || [];
      if (pages.length > 0) {
        console.log(`[META_SYSTEM_TOKEN] ${pages.length} página(s) encontrada(s):`);
        for (const p of pages) {
          console.log(`  • ${p.name} | ID: ${p.id}`);
        }
        return;
      }
    } catch (e) {
      // Se não for token de usuário/sistema, tenta como token de página individual abaixo
    }
  }

  const entries = [];
  if (cliToken) {
    entries.push({ envName: 'ARGUMENTO', token: cliToken });
  } else {
    for (const [key, value] of Object.entries(process.env)) {
      if (key.startsWith('TOKEN_') && value && !value.startsWith('COLE_AQUI')) {
        entries.push({ envName: key, token: value.trim() });
      }
    }
  }

  if (entries.length === 0) {
    console.log('Nenhum token encontrado.');
    console.log('Preencha META_SYSTEM_TOKEN ou TOKEN_PAGINA_1 no arquivo .env.');
    return;
  }

  for (const { envName, token } of entries) {
    try {
      const res = await axios.get('https://graph.facebook.com/v18.0/me', {
        params: { access_token: token }
      });
      console.log(`[${envName}] Página: ${res.data.name} | ID: ${res.data.id}`);
    } catch (e) {
      const msg = e.response && e.response.data && e.response.data.error
        ? e.response.data.error.message
        : e.message;
      console.log(`[${envName}] Erro ao consultar token: ${msg}`);
    }
  }
}

getIds();
