/* Pirataflix: skip, legendas WebVTT e recuperação leve para Samsung Tizen. */
(function(){
'use strict';
var API='/api/hype-media',video=document.getElementById('player');
if(!video)return;
var box=null,skip=null,cc=null,select=null,audioButton=null,audioSelect=null,segments=null,subs=[],blobUrl='',trackEl=null,key='';
var lastTime=0,lastProgress=0,lastRecovery=0,recoveries=0,userPaused=true,noticeAt=0;
function qs(o){var a=[],k;for(k in o)if(Object.prototype.hasOwnProperty.call(o,k)&&o[k]!==''&&o[k]!=null)a.push(encodeURIComponent(k)+'='+encodeURIComponent(o[k]));return a.join('&');}
function get(url,text,cb){
 var x=new XMLHttpRequest(),done=false;
 function end(err,val){if(done)return;done=true;cb(err,val);}
 x.open('GET',url,true);x.timeout=12000;
 x.onreadystatechange=function(){if(x.readyState!==4||done)return;if(x.status>=200&&x.status<300){if(text)end(null,x.responseText||'');else{try{end(null,JSON.parse(x.responseText));}catch(e){end(e,null);}}}else end(Error('HTTP '+x.status),null);};
 x.onerror=function(){end(Error('network'),null);};x.ontimeout=function(){end(Error('timeout'),null);};
 try{x.send();}catch(e){end(e,null);}
}
function message(s){
 var old=document.getElementById('pf-media-message');if(old&&old.parentNode)old.parentNode.removeChild(old);
 var el=document.createElement('div');el.id='pf-media-message';el.textContent=s;
 el.style.cssText='position:absolute;left:50%;top:42%;z-index:2300;-webkit-transform:translate(-50%,-50%);transform:translate(-50%,-50%);padding:12px 22px;background:rgba(0,0,0,.88);border-radius:24px;color:#fff;font-size:20px;pointer-events:none;';
 var wrap=document.getElementById('player-wrap');if(wrap)wrap.appendChild(el);
 setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el);},1800);
}
function clearTrack(){
 try{if(trackEl&&trackEl.track)trackEl.track.mode='disabled';if(trackEl&&trackEl.parentNode)trackEl.parentNode.removeChild(trackEl);}catch(e){}
 trackEl=null;if(blobUrl){try{window.URL.revokeObjectURL(blobUrl);}catch(e2){}blobUrl='';}
}
function controls(){
 if(box&&box.parentNode)return;
 var wrap=document.getElementById('player-wrap');if(!wrap)return;
 box=document.createElement('div');box.id='pf-media-actions';
 skip=document.createElement('button');skip.type='button';skip.id='pf-skip-button';skip.style.display='none';skip.onclick=skipSegment;
 cc=document.createElement('button');cc.type='button';cc.id='pf-subtitle-button';cc.textContent='CC Legendas';cc.style.display='none';
 cc.onclick=function(){if(!select||!subs.length)return;select.style.display=select.style.display==='none'?'inline-block':'none';if(select.style.display!=='none')select.focus();};
 select=document.createElement('select');select.id='pf-subtitle-select';select.setAttribute('aria-label','Selecionar legenda');select.style.display='none';
 select.onchange=function(){var id=select.value;if(!id){clearTrack();select.style.display='none';cc.focus();return;}for(var i=0;i<subs.length;i++)if(String(subs[i].id)===id){loadSubtitle(subs[i]);break;}};
 audioButton=document.createElement('button');audioButton.type='button';audioButton.id='pf-audio-button';audioButton.textContent='Áudio';audioButton.style.display='none';
 audioButton.onclick=function(){if(!audioSelect)return;audioSelect.style.display=audioSelect.style.display==='none'?'inline-block':'none';if(audioSelect.style.display!=='none')audioSelect.focus();};
 audioSelect=document.createElement('select');audioSelect.id='pf-audio-select';audioSelect.setAttribute('aria-label','Selecionar áudio');audioSelect.style.display='none';
 audioSelect.onchange=function(){var idx=parseInt(audioSelect.value,10);if(isNaN(idx))return;setAudioTrack(idx);audioSelect.style.display='none';audioButton.focus();};
 box.appendChild(skip);
 var bar=document.getElementById('player-bar'),controls=document.getElementById('player-controls');
 if(controls&&bar)controls.insertBefore(box,bar);else if(controls)controls.appendChild(box);else wrap.appendChild(box);
 /* CC, legendas e áudio permanecem na barra original. */
 if(bar){bar.appendChild(cc);bar.appendChild(select);bar.appendChild(audioButton);bar.appendChild(audioSelect);}
}
function audioTracks(){
 var out=[],list=null,i,t,label,hls=window.__pfHls;
 try{list=video.audioTracks;if(list&&list.length){for(i=0;i<list.length;i++){t=list[i];label=t.label||t.language||('Áudio '+(i+1));out.push({index:i,label:String(label),enabled:!!t.enabled,source:'native'});}return out;}}catch(e){}
 try{if(hls&&hls.audioTracks&&hls.audioTracks.length){list=hls.audioTracks;for(i=0;i<list.length;i++){t=list[i]||{};label=t.name||t.lang||t.language||('Áudio '+(i+1));out.push({index:i,label:String(label),enabled:i===hls.audioTrack,source:'hls'});}}}catch(e2){}
 return out;
}
function setAudioTrack(index){
 var tracks=audioTracks(),i,hls=window.__pfHls;
 for(i=0;i<tracks.length;i++)if(tracks[i].index===index){
  try{if(tracks[i].source==='native'){var list=video.audioTracks;for(var j=0;j<list.length;j++)list[j].enabled=(j===index);}
   else if(hls)hls.audioTrack=index;
   message('Áudio: '+tracks[i].label);
  }catch(e){message('Não foi possível trocar o áudio neste vídeo');}
  refreshAudio();return;
 }
}
function refreshAudio(){
 if(!audioButton||!audioSelect)return;
 var tracks=audioTracks();
 while(audioSelect.firstChild)audioSelect.removeChild(audioSelect.firstChild);
 var opt=document.createElement('option');opt.value='';opt.textContent='Selecionar áudio';audioSelect.appendChild(opt);
 for(var i=0;i<tracks.length;i++){var o=document.createElement('option');o.value=String(tracks[i].index);o.textContent=tracks[i].label;audioSelect.appendChild(o);if(tracks[i].enabled)audioSelect.value=String(tracks[i].index);}
 audioButton.style.display=tracks.length>1?'inline-block':'none';
 if(tracks.length<2)audioSelect.style.display='none';
}
window.PirataflixRefreshMediaTracks=refreshAudio;
function active(time){
 if(!segments)return null;
 var order=[['recap','Pular resumo'],['intro','Pular abertura'],['credits','Pular créditos'],['post','Pular pós-créditos']];
 for(var i=0;i<order.length;i++){var s=segments[order[i][0]];if(!s)continue;var a=Number(s.start),b=Number(s.end);if(isFinite(a)&&isFinite(b)&&b>a&&time>=a&&time<=b)return{end:b,label:order[i][1]};}
 return null;
}
function updateSkip(){if(!skip)return;var s=active(Number(video.currentTime)||0);if(s){skip.textContent=s.label;skip.style.display='block';}else skip.style.display='none';}
function skipSegment(){var s=active(Number(video.currentTime)||0);if(!s)return;var t=s.end+.2;if(isFinite(video.duration)&&video.duration>0)t=Math.min(t,video.duration-.1);try{video.currentTime=Math.max(0,t);skip.style.display='none';}catch(e){message('Não foi possível pular este trecho');}}
function session(){
 var kind=video.getAttribute('data-pf-kind')||'',name=video.getAttribute('data-pf-name')||'';
 if(!kind||kind==='live'||!name||video.style.display==='none')return;
 var year=video.getAttribute('data-pf-year')||'',s=video.getAttribute('data-pf-season')||'',e=video.getAttribute('data-pf-episode')||'';
 var src=video.currentSrc||video.getAttribute('src')||'',d=isFinite(video.duration)&&video.duration>0?Math.round(video.duration):'';
 var next=[kind,name,year,s,e,src,d].join('|');if(next===key)return;key=next;segments=null;subs=[];if(skip)skip.style.display='none';if(cc)cc.style.display='none';if(select)select.style.display='none';if(audioSelect)audioSelect.style.display='none';refreshAudio();clearTrack();
 var p={action:'skip',kind:kind,name:name,year:year,d:d};if(kind==='series'){p.s=s;p.e=e;}
 get(API+'?'+qs(p),false,function(err,data){if(!err&&key===next&&data&&data.segments){segments=data.segments;updateSkip();}});
 var sp={action:'subtitles',kind:kind,name:name,year:year};if(kind==='series'){if(!s||!e)return;sp.s=s;sp.e=e;}
 get(API+'?'+qs(sp),false,function(err,data){if(err||key!==next||!data||!data.subtitles||!data.subtitles.length)return;subs=data.subtitles;while(select.firstChild)select.removeChild(select.firstChild);var off=document.createElement('option');off.value='';off.textContent='Legendas desligadas';select.appendChild(off);for(var i=0;i<subs.length;i++){var o=document.createElement('option');o.value=String(subs[i].id||'');o.textContent=String(subs[i].label||'Legenda')+(subs[i].release?' — '+String(subs[i].release).slice(0,38):'');select.appendChild(o);}cc.style.display='block';});
}
function loadSubtitle(item){
 var p={action:'subtitle',id:item.id};if(video.getAttribute('data-pf-kind')==='series'){p.s=video.getAttribute('data-pf-season')||'';p.e=video.getAttribute('data-pf-episode')||'';}
 var activeKey=key;
 get(API+'?'+qs(p),true,function(err,body){
  if(err||key!==activeKey||!body||body.replace(/^\uFEFF/,'').slice(0,6).toUpperCase()!=='WEBVTT'){message('Não foi possível carregar a legenda');return;}
  clearTrack();
  try{blobUrl=window.URL.createObjectURL(new Blob([body],{type:'text/vtt'}));var t=document.createElement('track');t.kind='subtitles';t.label=item.label||'Legenda';t.srclang=/portugu[eê]s/i.test(item.label||'')?'pt-BR':'und';t.src=blobUrl;t.setAttribute('default','default');video.appendChild(t);trackEl=t;t.onload=function(){try{if(t.track)t.track.mode='showing';}catch(e){}};setTimeout(function(){try{if(t.track)t.track.mode='showing';}catch(e2){}},700);select.style.display='none';cc.focus();message('Legenda carregada');}catch(e3){message('Legendas não suportadas neste navegador');}
 });
}
function ahead(){
 try{var b=video.buffered,t=video.currentTime;for(var i=0;i<b.length;i++)if(b.start(i)<=t+.5&&b.end(i)>=t)return b.end(i)-t;}catch(e){}return 0;
}
function progress(){
 var t=Number(video.currentTime)||0;if(Math.abs(t-lastTime)>.12){lastTime=t;lastProgress=new Date().getTime();recoveries=0;updateSkip();}
}
function recover(){
 if(video.paused||video.ended||video.seeking||userPaused||video.style.display==='none')return;
 var now=new Date().getTime();if(now-lastProgress<12000||now-lastRecovery<45000||recoveries>=2)return;
 if(ahead()<1.5){if(now-noticeAt>30000){noticeAt=now;message('Aguardando carregamento do vídeo...');}return;}
 var target=video.currentTime+.15;if(isFinite(video.duration)&&video.duration>0)target=Math.min(target,video.duration-.2);if(target<=video.currentTime)return;
 lastRecovery=now;recoveries++;try{video.currentTime=target;message('Tentando recuperar a reprodução...');}catch(e){}
}
function styles(){
 var st=document.createElement('style');st.id='pf-media-style';
 st.appendChild(document.createTextNode('#pf-media-actions{position:static;z-index:2200;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center;gap:8px;max-width:100%;margin:0 0 12px 0;-webkit-flex-shrink:0;flex-shrink:0;-webkit-flex-wrap:wrap;flex-wrap:wrap;}#pf-media-actions button{min-height:48px;padding:10px 16px;border:1px solid #e50914;border-radius:6px;background:#e50914;color:#fff;font-size:18px;font-weight:700;white-space:nowrap;}#pf-media-actions button:focus,#player-bar button:focus,#player-bar select:focus{outline:4px solid #fff;outline-offset:2px;}#player-bar #pf-subtitle-button,#player-bar #pf-audio-button,#player-bar #pf-subtitle-select,#player-bar #pf-audio-select{min-height:42px;padding:8px 12px;border:1px solid rgba(255,255,255,.7);border-radius:6px;background:rgba(18,18,18,.95);color:#fff;font-size:16px;font-weight:700;}#player-bar #pf-subtitle-select{max-width:420px;}@media(max-width:900px){#pf-media-actions{gap:5px;}#pf-media-actions button,#player-bar #pf-subtitle-button,#player-bar #pf-audio-button,#player-bar #pf-subtitle-select,#player-bar #pf-audio-select{font-size:14px;padding:8px 9px;}}'));
 document.head.appendChild(st);
}
controls();styles();lastTime=Number(video.currentTime)||0;lastProgress=new Date().getTime();
video.addEventListener('loadedmetadata',function(){session();refreshAudio();});video.addEventListener('durationchange',function(){session();refreshAudio();});video.addEventListener('canplay',refreshAudio);video.addEventListener('play',refreshAudio);
video.addEventListener('playing',function(){userPaused=false;lastProgress=new Date().getTime();lastTime=Number(video.currentTime)||0;session();});
video.addEventListener('play',function(){userPaused=false;});video.addEventListener('pause',function(){userPaused=true;});
video.addEventListener('timeupdate',function(){progress();updateSkip();});
video.addEventListener('seeked',function(){lastTime=Number(video.currentTime)||0;lastProgress=new Date().getTime();updateSkip();});
video.addEventListener('loadstart',function(){key='';segments=null;if(skip)skip.style.display='none';if(cc)cc.style.display='none';if(select)select.style.display='none';if(audioButton)audioButton.style.display='none';if(audioSelect)audioSelect.style.display='none';clearTrack();});
video.addEventListener('waiting',function(){if(!video.paused)lastProgress=Math.min(lastProgress,new Date().getTime()-12000);});
video.addEventListener('stalled',function(){if(!video.paused)lastProgress=Math.min(lastProgress,new Date().getTime()-12000);});
video.addEventListener('error',function(){if(skip)skip.style.display='none';if(cc)cc.style.display='none';if(audioButton)audioButton.style.display='none';if(audioSelect)audioSelect.style.display='none';});
window.setInterval(recover,4000);window.setInterval(refreshAudio,2500);
})();
