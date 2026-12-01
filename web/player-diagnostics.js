/* Pirataflix — diagnóstico leve do player para TVs Samsung/Tizen. */
(function () {
  'use strict';
  var video = document.getElementById('player');
  var wrap = document.getElementById('player-wrap');
  var bar = document.getElementById('player-bar');
  if (!video || !wrap || !bar) return;

  var events = [], limit = 40, panel = null, output = null, hlsBound = null;
  var button = document.createElement('button');
  button.type = 'button';
  button.id = 'pf-diagnostics-button';
  button.textContent = 'Diagnóstico';
  button.style.cssText = 'min-height:42px;padding:8px 12px;border:1px solid rgba(255,255,255,.7);border-radius:6px;background:#242424;color:#fff;font-size:15px;font-weight:700;';
  bar.appendChild(button);

  function sourceName() {
    var src = video.currentSrc || video.getAttribute('src') || '';
    try { return src ? (new URL(src, window.location.href)).hostname : 'sem fonte'; }
    catch (e) { return src ? 'fonte definida' : 'sem fonte'; }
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
    return 'fonte=' + sourceName() +
      ' | tempo=' + (isFinite(video.currentTime) ? video.currentTime.toFixed(1) : '?') +
      ' | duração=' + (isFinite(video.duration) ? video.duration.toFixed(1) : '?') +
      ' | buffer=' + ahead.toFixed(1) + 's' +
      ' | readyState=' + video.readyState +
      ' | networkState=' + video.networkState +
      ' | paused=' + video.paused +
      ' | seeking=' + video.seeking +
      ' | erro=' + (err ? err.code + (err.message ? ':' + err.message : '') : 'nenhum');
  }
  function add(type, detail, auto) {
    var now = new Date();
    var stamp = ('0' + now.getHours()).slice(-2) + ':' +
      ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
    events.push(stamp + ' ' + type + (detail ? ' — ' + String(detail).slice(0, 220) : '') + '\n  ' + snapshot());
    if (events.length > limit) events.shift();
    if (output) output.textContent = report();
    if (auto) show();
  }
  function report() {
    return 'PIRATAFLIX — DIAGNÓSTICO DO PLAYER\n' + snapshot() +
      '\n\nÚLTIMOS EVENTOS (' + events.length + ')\n' + events.join('\n\n');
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
  button.onclick = function () { if (panel && panel.style.display === 'block') panel.style.display = 'none'; else show(); };
  window.PirataflixDiagnostic = {
    record: function (type, detail, auto) { add(type, detail, !!auto); },
    show: show
  };

  var names = ['loadstart','loadedmetadata','durationchange','loadeddata','canplay','playing',
    'waiting','stalled','suspend','abort','emptied','seeking','seeked','pause','ended','error'];
  for (var i = 0; i < names.length; i++) (function (name) {
    video.addEventListener(name, function () {
      var detail = '';
      if (name === 'error' && video.error) detail = 'MediaError code=' + video.error.code + ' ' + (video.error.message || '');
      add(name, detail, name === 'error');
    });
  })(names[i]);

  function attachHls() {
    var hls = window.__pfHls;
    if (!hls || hls === hlsBound || !hls.on || !window.Hls || !window.Hls.Events) return;
    hlsBound = hls;
    hls.on(window.Hls.Events.ERROR, function (event, data) {
      if (!data) return;
      var detail = 'type=' + data.type + ' details=' + data.details + ' fatal=' + !!data.fatal;
      if (data.frag) detail += ' frag=' + (data.frag.sn != null ? data.frag.sn : '?');
      add('HLS_ERROR', detail, !!data.fatal);
    });
    add('HLS_ATTACHED', 'Hls.js conectado', false);
  }
  window.setInterval(attachHls, 1200);
  add('DIAGNOSTICO_INICIADO', 'registro em memória; últimos ' + limit + ' eventos', false);
})();
