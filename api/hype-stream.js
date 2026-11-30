/**
 * Pirataflix — proxy de reprodução HypeTV.
 * A chave HypeTV permanece no servidor e não é enviada ao navegador da TV.
 */
const axios = require('axios');
const { URL } = require('url');

function config() {
  return {
    base: (process.env.HYPETV_BASE_URL || 'https://hypetvbr.com/api/x/k').replace(/\/+$/, ''),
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
  if (!['movie', 'series', 'live'].includes(type) || !/^\d+$/.test(id) ||
      !/^(mp4|mkv|avi|ts|m3u8|mov|webm)$/.test(ext)) {
    return res.status(400).send('Invalid stream');
  }

  const folder = type === 'movie' ? 'movie' : type === 'series' ? 'series' : 'live';
  const upstream = cfg.base + '/' + encodeURIComponent(cfg.key) + '/' + encodeURIComponent(cfg.list) +
    '/' + folder + '/-/-/' + encodeURIComponent(id) + '.' + ext;

  try {
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    if (req.headers['user-agent']) headers['User-Agent'] = req.headers['user-agent'];
    const response = await axios.get(upstream, {
      responseType: 'stream',
      timeout: 30000,
      maxRedirects: 5,
      headers,
      validateStatus: (status) => status >= 200 && status < 400
    });
    res.status(response.status);
    ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified'].forEach((name) => {
      if (response.headers[name]) res.setHeader(name, response.headers[name]);
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    response.data.on('error', () => { if (!res.headersSent) res.status(502); res.end(); });
    response.data.pipe(res);
  } catch (error) {
    const status = error.response && error.response.status;
    if (status) return res.status(status).send('HypeTV stream unavailable');
    return res.status(502).send('HypeTV stream error');
  }
};
