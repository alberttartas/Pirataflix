/**
 * Pirataflix — redirecionamento de reprodução HypeTV.
 *
 * A Vercel valida os parâmetros e entrega apenas um HTTP redirect.
 * O manifesto, os segmentos HLS e os bytes de vídeo são baixados
 * diretamente da HypeTV pelo player, sem retransmissão pela Vercel.
 *
 * A URL de destino contém a credencial HypeTV. Ela não fica gravada
 * no frontend nem no repositório, mas será visível na resposta Location
 * e nas ferramentas de rede do dispositivo que reproduz o conteúdo.
 */
function config() {
  return {
    base: (process.env.HYPETV_BASE_URL || 'https://hypetvbr.com/api/x/k').replace(/\\/+$/, ''),
    key: process.env.HYPETV_KEY || '',
    list: process.env.HYPETV_LIST || ''
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();

  const cfg = config();
  if (!cfg.key || !cfg.list) return res.status(503).send('HypeTV não configurada');

  const type = String(req.query.type || '');
  const id = String(req.query.id || '');
  const ext = String(req.query.ext || (type === 'live' ? 'm3u8' : 'mp4')).toLowerCase();

  if (!['movie', 'series', 'live'].includes(type) || !/^\\d+$/.test(id) ||
      !/^(mp4|mkv|avi|ts|m3u8|mov|webm)$/.test(ext)) {
    return res.status(400).send('Invalid stream');
  }

  const folder = type === 'movie' ? 'movie' : type === 'series' ? 'series' : 'live';
  const destination = cfg.base + '/' + encodeURIComponent(cfg.key) + '/' +
    encodeURIComponent(cfg.list) + '/' + folder + '/-/-/' +
    encodeURIComponent(id) + '.' + ext;

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Access-Control-Allow-Origin', '*');

  return res.redirect(302, destination);
};
