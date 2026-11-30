const axios = require('axios');
const CACHE_TTL = 10 * 60 * 1000, CATEGORY_TTL = 60 * 60 * 1000;
const cache = globalThis.__pirataHypeCache || (globalThis.__pirataHypeCache = new Map());
function config() {
  const base=(process.env.HYPETV_BASE_URL||'https://hypetvbr.com/api/x/k').replace(/\/+$/,'');
  const key=process.env.HYPETV_KEY||'',list=process.env.HYPETV_LIST||'';
  return {base,key,list,ready:!!(key&&list)};
}
function upstreamUrl(cfg,params) {
  return cfg.base+'/'+encodeURIComponent(cfg.key)+'/'+encodeURIComponent(cfg.list)+'/player_api.php?'+
    new URLSearchParams(Object.assign({username:'-',password:'-'},params)).toString();
}
async function fetchAction(cfg,action,extra) {
  const params=Object.assign({action},extra||{}),key=action+':'+(params.category_id||params.vod_id||params.series_id||'');
  const now=Date.now(),hit=cache.get(key),ttl=action.indexOf('categories')>=0?CATEGORY_TTL:CACHE_TTL;
  if(hit&&now-hit.time<ttl)return hit.data;
  const response=await axios.get(upstreamUrl(cfg,params),{timeout:25000,maxRedirects:3,
    headers:{Accept:'application/json'},maxContentLength:40*1024*1024});
  if(!Array.isArray(response.data)&&(!response.data||typeof response.data!=='object'))throw Error('Invalid HypeTV response');
  cache.set(key,{time:now,data:response.data});return response.data;
}
function norm(v){return String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
function rate(x){const n=parseFloat(String(x.rating||'').replace(',','.'));return isFinite(n)?n:0;}
function added(x){const n=parseInt(x.added||x.last_modified||0,10);return isFinite(n)?n:0;}
module.exports=async function(req,res){
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS')return res.status(204).end();
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const cfg=config(),action=String(req.query.action||'');
  if(action==='status')return res.status(200).json({configured:cfg.ready});
  if(!cfg.ready)return res.status(200).json({error:'HYPETV_NOT_CONFIGURED'});
  try{
    if(action==='home'){
      const lists=await Promise.all([fetchAction(cfg,'get_vod_streams'),fetchAction(cfg,'get_series')]),ranked=[];
      lists[0].forEach(item=>ranked.push({type:'filmes',item}));
      lists[1].forEach(item=>ranked.push({type:'series',item}));
      ranked.sort((x,y)=>rate(y.item)-rate(x.item)||added(y.item)-added(x.item));
      return res.status(200).json({top10:ranked.slice(0,10)});
    }
    if(action==='search'){
      const q=norm(req.query.q||'').trim();if(q.length<2)return res.status(200).json({results:[]});
      const lists=await Promise.all([fetchAction(cfg,'get_vod_streams'),fetchAction(cfg,'get_series'),fetchAction(cfg,'get_live_streams')]);
      const found=[],sources=[{type:'filmes',items:lists[0]},{type:'series',items:lists[1]},{type:'tv',items:lists[2]}];
      sources.forEach(source=>source.items.forEach(item=>{if(norm(item.name||'').indexOf(q)>=0)found.push({type:source.type,item});}));
      found.sort((x,y)=>{
        const xn=norm(x.item.name||''),yn=norm(y.item.name||'');
        return (yn.indexOf(q)===0?1:0)-(xn.indexOf(q)===0?1:0)||rate(y.item)-rate(x.item)||added(y.item)-added(x.item);
      });
      return res.status(200).json({results:found.slice(0,100)});
    }
    const allowed=new Set(['get_vod_categories','get_vod_streams','get_vod_info','get_series_categories','get_series',
      'get_series_info','get_live_categories','get_live_streams']);
    if(!allowed.has(action))return res.status(400).json({error:'Unsupported action'});
    const params={};['category_id','vod_id','series_id'].forEach(k=>{if(req.query[k]!==undefined&&/^\d+$/.test(String(req.query[k])))params[k]=String(req.query[k]);});
    return res.status(200).json(await fetchAction(cfg,action,params));
  }catch(error){return res.status(502).json({error:'HypeTV request failed',upstream_status:error.response&&error.response.status||null});}
};