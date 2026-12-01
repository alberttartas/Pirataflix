const axios = require('axios');
const BASE = 'https://hypetvbr.com/api';
const TTL = { skip: 21600000, subtitles: 3600000, subtitle: 86400000 };
const cache = globalThis.__pirataHypeMediaCache || (globalThis.__pirataHypeMediaCache = new Map());
function clean(v,n){return String(v==null?'':v).trim().slice(0,n||180);}
function int(v,min,max){var x=Number(v);return v!==''&&v!=null&&Number.isInteger(x)&&x>=min&&x<=max;}
function get(key,ttl){var x=cache.get(key);return x&&Date.now()-x.time<ttl?x.value:null;}
function put(key,value){if(cache.size>250)cache.delete(cache.keys().next().value);cache.set(key,{time:Date.now(),value});}
function fail(res,status,message){return res.status(status).json({error:message});}
module.exports=async function(req,res){
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS')return res.status(204).end();
  if(req.method!=='GET')return fail(res,405,'Method not allowed');
  var action=clean(req.query.action,16);
  if(['skip','subtitles','subtitle'].indexOf(action)<0)return fail(res,400,'Invalid action');
  var p={};
  if(action==='subtitle'){
    var id=clean(req.query.id,40);
    if(!/^\\d+-\\d+$/.test(id))return fail(res,400,'Invalid subtitle id');
    p.id=id;
    if(int(req.query.s,1,99))p.s=Number(req.query.s);
    if(int(req.query.e,1,999))p.e=Number(req.query.e);
  }else{
    var kind=clean(req.query.kind,8),name=clean(req.query.name,180),year=clean(req.query.year,4);
    if((kind!=='movie'&&kind!=='series')||name.length<2)return fail(res,400,'Invalid content identity');
    if(year&&!/^(19|20)\\d{2}$/.test(year))return fail(res,400,'Invalid year');
    p.kind=kind;p.name=name;if(year)p.year=year;
    if(action==='skip'){if(int(req.query.d,1,100000))p.d=Number(req.query.d);}
    else if(kind==='series'){
      if(!int(req.query.s,1,99)||!int(req.query.e,1,999))return fail(res,400,'Season and episode required');
      p.s=Number(req.query.s);p.e=Number(req.query.e);
    }
  }
  var key=action+':'+JSON.stringify(p),hit=get(key,TTL[action]);
  if(hit!==null){
    if(action==='subtitle'){res.setHeader('Content-Type','text/vtt; charset=utf-8');res.setHeader('Cache-Control','public, max-age=86400');return res.status(200).send(hit);}
    res.setHeader('Cache-Control','public, max-age=300');return res.status(200).json(hit);
  }
  try{
    var path=action==='skip'?'skip':action==='subtitles'?'legendas':'legenda';
    var response=await axios.get(BASE+'/'+path,{params:p,timeout:12000,maxRedirects:3,
      maxContentLength:action==='subtitle'?4194304:1048576,responseType:action==='subtitle'?'text':'json',
      headers:{Accept:action==='subtitle'?'text/vtt,text/plain,*/*':'application/json'}});
    if(action==='subtitle'){
      var body=String(response.data||'').replace(/^\uFEFF/,'');
      if(body.slice(0,6).toUpperCase()!=='WEBVTT')return fail(res,502,'Invalid subtitle response');
      put(key,body);res.setHeader('Content-Type','text/vtt; charset=utf-8');res.setHeader('Cache-Control','public, max-age=86400');
      return res.status(200).send(body);
    }
    var data=response.data;
    if(!data||typeof data!=='object'||(action==='subtitles'&&!Array.isArray(data.subtitles)))return fail(res,502,'Invalid provider response');
    put(key,data);res.setHeader('Cache-Control','public, max-age=300');return res.status(200).json(data);
  }catch(error){return fail(res,502,'HypeTV media provider unavailable');}
};
