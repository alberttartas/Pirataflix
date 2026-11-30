/**
 * Pirataflix — proxy seguro do catálogo HypeTV (Xtream Codes).
 * Configure HYPETV_BASE_URL, HYPETV_KEY e HYPETV_LIST no ambiente Vercel.
 */
const axios = require('axios');

const CACHE_TTL = 10 * 60 * 1000;
const cache = globalThis.__pirataHypeCache || (globalThis.__pirataHypeCache = new Map());

function config() {
  const base = (process.env.HYPETV_BASE_URL || 'https://hypetvbr.com/api/x/k').replace(/\/+$/, '');
  const key = process.env.HYPETV_KEY || '';
  const list = process.env.HYPETV_LIST || '';
  return { base, key, list, ready: !!(key && list) };
}

function upstreamUrl(cfg, params) {
  const url = cfg.base + '/' + encodeURIComponent(cfg.key) + '/' + encodeURIComponent(cfg.list) + '/player_api.php';
  const query = Object.assign({ username: '-', password: '-' }, params);
  return url + '?' + new URLSearchParams(query).toString();
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const cfg = config();
  const action = String(req.query.action || '');
  if (action === 'status') return res.status(200).json({ configured: cfg.ready });
  if (!cfg.ready) return res.status(200).json({ error: 'HYPETV_NOT_CONFIGURED' });

  const allowed = new Set([
    'get_vod_categories', 'get_vod_streams', 'get_vod_info',
    'get_series_categories', 'get_series', 'get_series_info',
    'get_live_categories', 'get_live_streams'
  ]);
  if (!allowed.has(action)) return res.status(400).json({ error: 'Unsupported action' });

  const params = { action };
  ['category_id', 'vod_id', 'series_id'].forEach((key) => {
    if (req.query[key] !== undefined && /^\d+$/.test(String(req.query[key]))) params[key] = String(req.query[key]);
  });
  const cacheKey = action + ':' + (params.category_id || params.vod_id || params.series_id || '');
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && now - cached.time < (action.indexOf('categories') >= 0 ? 60 * 60 * 1000 : CACHE_TTL)) {
    return res.status(200).json(cached.data);
  }

  try {
    const response = await axios.get(upstreamUrl(cfg, params), {
      timeout: 25000,
      maxRedirects: 3,
      headers: { Accept: 'application/json' },
      maxContentLength: 40 * 1024 * 1024
    });
    if (!Array.isArray(response.data) && (!response.data || typeof response.data !== 'object')) {
      return res.status(502).json({ error: 'Invalid HypeTV response' });
    }
    cache.set(cacheKey, { time: now, data: response.data });
    return res.status(200).json(response.data);
  } catch (error) {
    const status = error.response && error.response.status;
    return res.status(502).json({
      error: 'HypeTV request failed',
      upstream_status: status || null
    });
  }
};
