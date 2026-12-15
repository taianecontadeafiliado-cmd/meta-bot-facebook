const axios = require('axios');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || '';

/**
 * Opcional: envia um evento de rastreamento do robô para o Supabase,
 * caso SUPABASE_URL e SUPABASE_ANON_KEY estejam configurados no .env.
 * @param {'msg_enviada' | 'msg_lida' | 'msg_falhou'} evento
 * @param {Object} data
 */
async function logBotEvent(evento, data = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return;
  }

  const payload = {
    session_id: data.sessionId || `bot_${data.commentId || Date.now()}`,
    evento,
    idioma: data.idioma || 'pt',
    regiao: data.regiao || 'brasil',
    origem_canal: data.canal || 'pagina',
    video_id: data.videoId ? String(data.videoId) : '',
    video_legenda: data.videoLegenda || '',
    metadata: {
      recipient_name: data.recipientName || '',
      comment_id: data.commentId || '',
      page_id: data.pageId || '',
      video_url: data.videoUrl || '',
      timestamp: Math.floor(Date.now() / 1000),
      ...(data.metadata || {})
    }
  };

  try {
    await axios.post(`${SUPABASE_URL}/rest/v1/eventos`, payload, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      timeout: 4000
    });
    console.log(`[SUPABASE BOT] Evento '${evento}' registrado para: "${data.videoLegenda || data.videoId || 'Geral'}"`);
  } catch (error) {
    console.warn(`[SUPABASE BOT WARN] Falha ao registrar '${evento}':`, error.response ? error.response.status : error.message);
  }
}

module.exports = {
  logBotEvent
};
