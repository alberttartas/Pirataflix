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
function titleKey(v){return norm(v).replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();}
function cleanTitleKey(v){
  return titleKey(String(v||'')
    .replace(/\[[^\]]*\]|\([^)]*\)/g,' ')
    .replace(/\b(19|20)\d{2}\b/g,' ')
    .replace(/\b(2160p|1080p|720p|480p|4k|uhd|fhd|hd|hdr|dublado|legendado|dual audio|dual-audio|multi audio|multi-audio|web dl|webrip|bluray|brrip)\b/gi,' ')
    .replace(/\s+/g,' '));
}
function catalogIndex(items){
  const index=Object.create(null);
  (items||[]).forEach(item=>{
    const names=[item.name,item.title,item.o_name,item.original_name,item.original_title];
    names.forEach(name=>{
      const keys=[titleKey(name),cleanTitleKey(name)];
      keys.forEach(key=>{if(key)(index[key]||(index[key]=[])).push(item);});
    });
  });
  return index;
}
function matchDiscoverTitle(entry,index){
  const keys=[titleKey(entry.title),titleKey(entry.original),cleanTitleKey(entry.title),cleanTitleKey(entry.original)].filter((key,i,all)=>key&&all.indexOf(key)===i);
  for(const key of keys){
    const matches=index[key];if(!matches||!matches.length)continue;
    const year=String(entry.year||'').slice(0,4);
    if(year){
      for(const item of matches){
        const itemYear=String(item.year||item.releaseDate||item.release_date||'').slice(0,4);
        if(itemYear===year)return item;
      }
    }
    return matches[0];
  }
  return null;
}
function topAvailable(row,items,type){
  const index=catalogIndex(items),titles=row&&Array.isArray(row.titles)?row.titles:[];
  const out=[],seen=Object.create(null);
  for(let i=0;i<titles.length&&out.length<10;i++){
    const item=matchDiscoverTitle(titles[i]||{},index);if(!item)continue;
    const id=String(type==='movie'?item.stream_id:item.series_id);
    if(!id||id==='undefined'||seen[id])continue;
    seen[id]=true;out.push(item);
  }
  return out;
}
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
    if(action==='discover'){
      const cached=cache.get('discover:top10'),now=Date.now();
      if(cached&&now-cached.time<10*60*1000)return res.status(200).json(cached.data);
      const results=await Promise.all([
        axios.get('https://hypetvbr.com/api/discover',{timeout:15000,maxRedirects:3,headers:{Accept:'application/json'}}),
        fetchAction(cfg,'get_vod_streams'),
        fetchAction(cfg,'get_series')
      ]);
      const payload=results[0].data||{},rows=Array.isArray(payload)?payload:(payload.rows||payload.data&&payload.data.rows||[]);
      const movieRow=rows.find(row=>row&&(row.id==='top-movie'||row.kind==='movie'));
      const seriesRow=rows.find(row=>row&&(row.id==='top-series'||row.kind==='series'));
      const data={
        top10:{
          filmes:topAvailable(movieRow,results[1],'movie'),
          series:topAvailable(seriesRow,results[2],'series')
        }
      };
      cache.set('discover:top10',{time:now,data});
      return res.status(200).json(data);
    }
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