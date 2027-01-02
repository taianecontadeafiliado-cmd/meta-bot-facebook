require('dotenv').config();

module.exports = {
  // Senha criada para o Facebook validar o Webhook (vem do .env / Render)
  VERIFY_TOKEN: process.env.VERIFY_TOKEN || "BotFacebook2026Seguro",

  // ============================================================
  // CONFIGURAÇÃO DAS PÁGINAS (IDIOMA E REGIÃO)
  // ============================================================
  // Os tokens de acesso de cada página são carregados AUTOMATICAMENTE
  // pelo META_SYSTEM_TOKEN (Token Universal) ao iniciar o servidor!
  pages: {
    "1464435590077732": {
      name: "Dressed Together",
      linkParameter: "s3=dressedtogether",
      lang: "en",
      regiao: "usa"
    },
    "1307486105775506": {
      name: "Curvy Fashion Guide",
      linkParameter: "s3=curvyfashionguide",
      lang: "en",
      regiao: "usa"
    },
    "1395600230298490": {
      name: "Looks que Inspiran",
      linkParameter: "s3=looksqueinspiran",
      lang: "es",
      regiao: "latam"
    },
        "1155260147669586": {
      name: "Vestir Bien Hoy",
      linkParameter: "s3=vestirbienhoy",
      lang: "es",
      regiao: "latam"
    },
    "1376638282207953": {
      name: "Así Me Visto",
      linkParameter: "s3=asimevisto",
      lang: "es",
      regiao: "latam"
    },
    "1475457575658524": {
      name: "Home with Chloe",
      linkParameter: "s3=homewithchloe",
      lang: "en",
      regiao: "usa",
      exactUrl: true,
      baseUrl: "https://www.amazon.com/shop/thebestpickguide/list/10NDRMEI07HMA?linkCode=spc&tag=taianemende07-20",
      messageText: "Hi, {{first_name}}! ✨\n\nHere’s the link to all the Amazon kitchen & home finds from my videos — tap below to shop my curated list! 🤍\n\n#ad As an Amazon Associate I earn from qualifying purchases.",
      buttonTitle: "SHOP ON AMAZON"
    }
  },

  // Contas do Instagram Business vinculadas às Páginas acima
  // (carregadas automaticamente pelo META_SYSTEM_TOKEN ao iniciar o servidor)
  instagramAccounts: {},

  // Limites e ritmo (valem SEPARADAMENTE para cada página)
  limits: {
    // DM (resposta privada ao comentário): sai na hora, até este máximo por hora POR PÁGINA.
    // Limite oficial da Meta: 750 por hora por página. Deixamos margem de segurança.
    dmPerHourPerPage: 700,

    // Se a Meta recusar por limite, espera esse tempo antes de tentar de novo (ms)
    rateLimitPauseMs: 10 * 60 * 1000, // 10 minutos

    // A Meta só aceita a DM até 7 dias depois do comentário
    dmMaxAgeMs: 7 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000, // 6 dias e 23 horas

    // Resposta pública no comentário: fila separada, mais lenta, só depois que a DM saiu
    publicReplyDelay: {
      min: 6000,  // 6 segundos
      max: 12000  // 12 segundos
    },

    // Resposta pública mais velha que isso é descartada (não adianta mais)
    publicReplyMaxAgeMs: 6 * 60 * 60 * 1000 // 6 horas
  },

  // ============================================================
  // MENSAGEM DA DM E LINK POR IDIOMA
  // ============================================================
  // Use {{first_name}} onde quiser que apareça o primeiro nome de quem comentou.
  languages: {
    pt: {
      baseUrl: process.env.BASE_URL_PT || "https://myfashionlibrary.com/pv?s1=facebook&",
      messageText: process.env.DM_MESSAGE_PT || "Oii, {{first_name}}! ✨\n\nColoque aqui a mensagem que você quer enviar no privado para quem comentou no seu post!\n\nÉ só tocar no botão abaixo 👇",
      buttonTitle: process.env.DM_BUTTON_PT || "QUERO VER"
    },
    es: {
      baseUrl: process.env.BASE_URL_ES || "https://es.myfashionlibrary.com/pv?s1=facebook&",
      messageText: process.env.DM_MESSAGE_ES || "¡Hola, {{first_name}}! ✨\n\n¡Aquí te muestro cómo tener en tu celular looks perfectos para cada ocasión de tu vida — para que solo tengas que abrir, elegir a dónde vas y copiar un look ya listo!\n\nSolo toca el botón de abajo 👇",
      buttonTitle: process.env.DM_BUTTON_ES || "YO QUIERO"
    },
    en: {
      baseUrl: process.env.BASE_URL_EN || "https://myfashionlibrary.com/pv?s1=facebook&",
      messageText: process.env.DM_MESSAGE_EN || "Hi, {{first_name}}! ✨\n\nHere I’ll show you how to have perfect outfits for every occasion in your life right on your phone — so all you have to do is open it, pick where you’re going, and copy a ready-to-wear outfit!\n\nJust tap the button below 👇",
      buttonTitle: process.env.DM_BUTTON_EN || "I WANT THIS"
    }
  },

  // Configurações Globais (fallback)
  baseUrl: process.env.BASE_URL_EN || "https://myfashionlibrary.com/pv?s1=facebook&",
  messageText: process.env.DM_MESSAGE_EN || "Hi, {{first_name}}! ✨\n\nHere I’ll show you how to have perfect outfits for every occasion in your life right on your phone — so all you have to do is open it, pick where you’re going, and copy a ready-to-wear outfit!\n\nJust tap the button below 👇",
  buttonTitle: process.env.DM_BUTTON_EN || "I WANT THIS"
};
