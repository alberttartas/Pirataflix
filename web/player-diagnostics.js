/* Pirataflix — diagnóstico leve do player para TVs Samsung/Tizen. */
(function () {
  'use strict';
  var video = document.getElementById('player');
  var wrap = document.getElementById('player-wrap');
  var bar = document.getElementById('player-bar');
  if (!video || !wrap || !bar) return;

  var events = [], limit = 60, panel = null, output = null, hlsBound = null;
  var lastSuspendLog = 0, suspendCount = 0, lastTime = Number(video.currentTime) || 0;
  var lastAdvanceAt = Date.now ? Date.now() : new Date().getTime();
  var stallReported = false, lastAction = 'nenhuma ação do usuário registrada';
  var originalPlay = video.play, playWrapped = false;
  var button = document.createElement('button');
  button.type = 'button';
  button.id = 'pf-diagnostics-button';
  button.textContent = 'Diagnóstico';
  button.style.cssText = 'min-height:42px;padding:8px 12px;border:1px solid rgba(255,255,255,.7);border-radius:6px;background:#242424;color:#fff;font-size:15px;font-weight:700;';
  bar.appendChild(button);

  function nowMs() { return Date.now ? Date.now() : new Date().getTime(); }
  function sourceName() {
    var src = video.currentSrc || video.getAttribute('src') || '';
    try { return src ? (new URL(src, window.location.href)).hostname : 'sem fonte'; }
    catch (e) { return src ? 'fonte definida' : 'sem fonte'; }
  }
  function playbackMode() {
    if (window.__pfHls) return 'HLS.js';
    try {
      if (video.canPlayType && video.canPlayType('application/vnd.apple.mpegurl')) return 'HLS nativo';
    } catch (e) {}
    return 'direto/indeterminado';
  }
  function snapshot() {
    var ahead = 0, ranges = video.buffered;
    try {
      for (var i = 0; i < ranges.length; i++) {
        if (ranges.start(i) <= video.currentTime + 0.5 && ranges.end(i) >= video.currentTime) {
          ahead = Math.max(0, ranges.end(i) - video.currentTime); break;
        }
      }
    } catch (e) {}
    var err = video.error;
    return 'fonte=' + sourceName() + ' | modo=' + playbackMode() +
      ' | tempo=' + (isFinite(video.currentTime) ? video.currentTime.toFixed(1) : '?') +
      ' | duração=' + (isFinite(video.duration) ? video.duration.toFixed(1) : '?') +
      ' | buffer à frente=' + ahead.toFixed(1) + 's' +
      ' | readyState=' + video.readyState + ' | networkState=' + video.networkState +
      ' | paused=' + video.paused + ' | seeking=' + video.seeking +
      ' | erro=' + (err ? err.code + (err.message ? ':' + err.message : '') : 'nenhum');
  }
  function report() {
    return 'PIRATAFLIX — DIAGNÓSTICO DO PLAYER\n' + snapshot() +
      '\nÚltima ação: ' + lastAction +
      '\nSUSPEND agrupados: ' + suspendCount +
      '\n\nÚLTIMOS EVENTOS (' + events.length + ')\n' + events.join('\n\n');
  }
  function add(type, detail, auto, priority) {
    var now = new Date();
    var stamp = ('0' + now.getHours()).slice(-2) + ':' +
      ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
    var entry = stamp + ' ' + type + (detail ? ' — ' + String(detail).slice(0, 260) : '') + '\n  ' + snapshot();
    if (priority && events.length >= limit) {
      var removeAt = -1;
      for (var j = 0; j < events.length; j++) {
        if (events[j].indexOf('SUSPEND_AGRUPADO') !== -1) { removeAt = j; break; }
      }
      if (removeAt < 0) {
        for (var k = 0; k < events.length; k++) {
          if (events[k].indexOf('TIMEUPDATE') !== -1 || events[k].indexOf('PROGRESSO') !== -1) { removeAt = k; break; }
        }
      }
      if (removeAt >= 0) events.splice(removeAt, 1);
    }
    events.push(entry);
    if (events.length > limit) events.shift();
    if (output) output.textContent = report();
    if (auto) show();
  }
  function show() {
    if (!panel) buildPanel();
    panel.style.display = 'block';
    if (output) output.textContent = report();
  }
  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'pf-diagnostics-panel';
    panel.style.cssText = 'position:absolute;left:4%;right:4%;bottom:8%;z-index:5000;max-height:72%;overflow:hidden;padding:16px;background:rgba(0,0,0,.96);border:2px solid #e50914;border-radius:8px;color:#fff;font:16px Arial,sans-serif;';
    var heading = document.createElement('div');
    heading.textContent = 'Diagnóstico do player';
    heading.style.cssText = 'font-size:20px;font-weight:bold;margin-bottom:10px;';
    var close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Fechar';
    close.style.cssText = 'float:right;padding:8px 16px;background:#e50914;color:#fff;border:0;border-radius:4px;font-size:16px;';
    close.onclick = function () { panel.style.display = 'none'; };
    output = document.createElement('pre');
    output.style.cssText = 'clear:both;white-space:pre-wrap;word-wrap:break-word;overflow:auto;max-height:48vh;margin:10px 0 0;font:14px/1.4 monospace;color:#fff;';
    heading.appendChild(close); panel.appendChild(heading); panel.appendChild(output); wrap.appendChild(panel);
  }
  button.onclick = function () {
    if (panel && panel.style.display === 'block') panel.style.display = 'none';
    else show();
  };
  window.PirataflixDiagnostic = {
    record: function (type, detail, auto) { add(type, detail, !!auto, true); },
    show: show
  };

  /* suspend é informativo, mas costuma ocorrer repetidamente em players HTML5.
     Agrupa ocorrências para não expulsar eventos de falha do histórico. */
  video.addEventListener('suspend', function () {
    suspendCount++;
    var now = nowMs();
    if (!lastSuspendLog || now - lastSuspendLog >= 15000) {
      lastSuspendLog = now;
      add('SUSPEND_AGRUPADO', 'ocorrências acumuladas=' + suspendCount, false, false);
    }
  });

  var names = ['loadstart','loadedmetadata','durationchange','loadeddata','canplay','playing',
    'waiting','stalled','abort','emptied','seeking','seeked','play','pause','ended','error'];
  for (var i = 0; i < names.length; i++) (function (name) {
    video.addEventListener(name, function () {
      var detail = '';
      if (name === 'error' && video.error) detail = 'MediaError code=' + video.error.code + ' ' + (video.error.message || '');
      if (name === 'pause') detail = 'pausa observada; última ação=' + lastAction;
      if (name === 'seeking') detail = 'seek iniciado em ' + (Number(video.currentTime) || 0).toFixed(1) + 's; última ação=' + lastAction;
      if (name === 'seeked') detail = 'seek concluído em ' + (Number(video.currentTime) || 0).toFixed(1) + 's';
      if (name === 'waiting' || name === 'stalled') detail = 'reprodução aguardando dados; buffer à frente registrado no snapshot';
      add(name.toUpperCase(), detail, name === 'error', name === 'error' || name === 'pause' || name === 'seeking' || name === 'seeked');
      if (name === 'playing') { stallReported = false; lastAdvanceAt = nowMs(); lastTime = Number(video.currentTime) || 0; }
    });
  })(names[i]);

  /* Captura comandos do controle remoto e dos botões do player sem interceptá-los. */
  document.addEventListener('keydown', function (e) {
    var code = e.keyCode || e.which, target = e.target || {};
    if (code === 37 || code === 39 || code === 412 || code === 417 ||
        target.id === 'btn-back' || target.id === 'btn-fwd') {
      lastAction = 'tecla/controle de avanço ou retrocesso (' + code + ')';
      add('ACAO_SEEK_USUARIO', lastAction, false, true);
    } else if (code === 13 || code === 32 || code === 415 || code === 19 || code === 10252) {
      lastAction = 'tecla/controle Play/Pause (' + code + ')';
      add('ACAO_PLAY_PAUSE_USUARIO', lastAction, false, true);
    }
  }, true);
  document.addEventListener('click', function (e) {
    var el = e.target;
    if (!el) return;
    var id = el.id || (el.parentNode && el.parentNode.id) || '';
    if (id === 'btn-play') lastAction = 'clique no botão Play/Pause';
    else if (id === 'btn-back' || id === 'btn-fwd') lastAction = 'clique no botão de seek: ' + id;
    else return;
    add('ACAO_USUARIO', lastAction, false, true);
  }, true);

  /* Registra tentativa e resultado de play() sem alterar o retorno usado pelo player. */
  if (typeof originalPlay === 'function') {
    try {
      video.play = function () {
        var result;
        add('PLAY_TENTATIVA', 'paused=' + video.paused + '; seeking=' + video.seeking, false, true);
        try { result = originalPlay.apply(video, arguments); }
        catch (err) {
          add('PLAY_THROW', err && err.message ? err.message : String(err), true, true);
          throw err;
        }
        if (result && typeof result.then === 'function') {
          result.then(function () {
            add('PLAY_RESOLVIDO', 'a promessa de play() foi resolvida', false, true);
          }, function (err) {
            add('PLAY_REJEITADO', err && (err.name || err.message) ? (err.name + ': ' + (err.message || '')) : String(err), true, true);
          });
        } else {
          add('PLAY_SEM_PROMISE', 'navegador não retornou Promise em play()', false, true);
        }
        return result;
      };
      playWrapped = true;
    } catch (e) {}
  }

  function attachHls() {
    var hls = window.__pfHls;
    if (!hls || hls === hlsBound || !hls.on || !window.Hls || !window.Hls.Events) return;
    hlsBound = hls;
    hls.on(window.Hls.Events.ERROR, function (event, data) {
      if (!data) return;
      var detail = 'type=' + data.type + ' details=' + data.details + ' fatal=' + !!data.fatal;
      if (data.frag) detail += ' frag=' + (data.frag.sn != null ? data.frag.sn : '?');
      add('HLS_ERROR', detail, !!data.fatal, true);
    });
    add('HLS_ATTACHED', 'Hls.js conectado; player=' + playbackMode(), false, true);
  }

  /* Detecta congelamento sem waiting/stalled: só registra uma vez por episódio. */
  function monitor() {
    var now = nowMs(), current = Number(video.currentTime) || 0;
    if (Math.abs(current - lastTime) > 0.15) {
      lastTime = current;
      lastAdvanceAt = now;
      stallReported = false;
    } else if (!video.paused && !video.ended && !video.seeking && now - lastAdvanceAt >= 8000 && !stallReported) {
      stallReported = true;
      add('PLAYBACK_SEM_PROGRESSO', 'tempo não avança há pelo menos 8s; última ação=' + lastAction, true, true);
    }
    if (output && panel && panel.style.display === 'block') output.textContent = report();
  }

  window.setInterval(attachHls, 1000);
  window.setInterval(monitor, 2000);
  add('DIAGNOSTICO_INICIADO', 'buffer de ' + limit + ' eventos; suspend agrupado; play/seek monitorados; play() instrumentado=' + playWrapped, false, true);
})();