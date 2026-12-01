/*
 * PIRATAFLIX — tizen-app.js  (v2.4 — diagnóstico na tela, Voltar via tizenhwkey, toast autônomo)
 */

(function () {
  'use strict';

  // ─── CONFIG ──────────────────────────────────────────────────────────────

  var RAW_BASE       = 'https://raw.githubusercontent.com/alberttartas/Pirataflix/main';
  var DEFAULT_POSTER = RAW_BASE + '/assets/Capas/default.jpg';
  var TV_POSTER      = RAW_BASE + '/assets/Capas/tv_default.jpg';

  var CATS = window.PirataCatalog.CATEGORIES;
  var CAT_LABELS = window.PirataCatalog.LABELS;

  var KEY = {
    ENTER: 13, ESC: 27, SPACE: 32, PGUP: 33, PGDN: 34,
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    BACK: 10009,
    MEDIA_PAUSE: 19, MEDIA_REWIND: 412, MEDIA_STOP: 413,
    MEDIA_PLAY: 415, MEDIA_FF: 417, MEDIA_PLAYPAUSE: 10252,
    CH_UP: 427, CH_DOWN: 428
  };

  var TIZEN_KEY_NAMES = [
    'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop',
    'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown'
  ];

  var BATCH        = 24;    // lote menor para TVs com pouca memória
  var CW_KEY       = 'pirataflix_progressos';
  var FAV_KEY      = 'pirataflix_favoritos';
  var HISTORY_KEY  = 'pirataflix_historico';
  var EXIT_WINDOW  = 2500;  // ms para confirmar saída com Voltar

  // IDs dos controles que não funcionam no modo iframe
  var BLOGGER_HIDDEN_IDS = ['progress-wrap', 'time-label', 'btn-play', 'btn-back', 'btn-fwd'];

  // ─── ESTADO ──────────────────────────────────────────────────────────────

  var vodData      = {};
  var channels     = [];
  var currentCat   = 'home';
  var searchActive = false;
  var searchTimer  = null;
  var localSubgroups = [];
  var localSelectedIndex = 0;
  var subcategoryOptions = [];
  var subcategorySelectedIndex = 0;
  var subcategoryOpen = false;
  var activeGenreFilter = '';
  var activeYearFilter = '';

  // Player
  var playerUrl      = '';
  var playerTitle    = '';
  var playerItemId   = null;
  var playerCat      = null;
  var playerEpIdx    = 0;
  var playerEnded    = false;
  var playerMode     = '';   // '' | 'direct' (link extraído do Blogger) | 'iframe'
  var playerOrig     = '';   // URL original do Blogger (para voltar ao iframe se o direto falhar)
  var resolveTok     = 0;    // invalida resoluções do Blogger em andamento
  var hlsInstance    = null;
  var hlsRecoveryCount = 0;
  var controlsTimer  = null;
  var progressInterval = null;
  var seekStreak     = 0;
  var lastSeekAt     = 0;
  var nativeStartTimer = null;

  // Player em iframe (Blogger como plano B, ou outros embeds)
  var bloggerIframe = null;
  var isBloggerMode = false;
  var bloggerMsgHandler = null;

  // Foco / saída
  var focusReturn = null;   // { el, key } — de onde o modal/player foi aberto
  var lastBackAt  = 0;
  var toastTimer  = null;
  var scrollTimer = null;
  var fsRequested = false;
  var layerPushed = false;  // há uma entrada no histórico para modal/player (Voltar do navegador)
  var ignorePop   = 0;      // popstate causado por nós mesmos

  // ─── UTILITÁRIOS ─────────────────────────────────────────────────────────

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toArray(list) {
    var arr = [];
    for (var i = 0; i < list.length; i++) arr.push(list[i]);
    return arr;
  }

  function isShown(el) { return !!el && el.style.display !== 'none'; }

  function isVisible(el) { return el.offsetWidth > 0 && el.offsetHeight > 0; }

  function fmt(s) {
    if (!s || isNaN(s) || !isFinite(s)) return '0:00';
    var m = Math.floor(s / 60);
    var sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' + sec : sec);
  }

  function normalizeStr(s) {
    return String(s || '').toLowerCase()
      .replace(/[àáâãä]/g, 'a').replace(/[èéêë]/g, 'e')
      .replace(/[ìíîï]/g, 'i').replace(/[òóôõö]/g, 'o')
      .replace(/[ùúûü]/g, 'u').replace(/ç/g, 'c').replace(/ñ/g, 'n');
  }
  function plainLabel(v) {
    return String(v||'').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,'')
      .replace(/[\u2600-\u27BF\uFE0E\uFE0F]/g,'').replace(/\s{2,}/g,' ').replace(/^\s+|\s+$/g,'');
  }


  // ─── ORIGEM HYPETV (Xtream JSON, carregamento por categoria) ─────────────
  var hypeMode = false;
  var hypeCategoryCache = {};
  var hypeAllCategoryCache = {};
  var hypeCategoryNames = {};
  var hypeRequestToken = 0;

  function hypeUrl(action, extra) {
    var query = 'action=' + encodeURIComponent(action);
    extra = extra || {};
    for (var key in extra) if (extra.hasOwnProperty(key)) {
      query += '&' + encodeURIComponent(key) + '=' + encodeURIComponent(extra[key]);
    }
    return '/api/hype-catalog?' + query;
  }

  function isMovieCategory(cat) { return cat === 'filmes' || cat === 'infantil'; }

  function categoryAction(cat) {
    if (isMovieCategory(cat)) return 'get_vod_categories';
    if (cat === 'tv') return 'get_live_categories';
    return 'get_series_categories';
  }

  function streamAction(cat) {
    if (isMovieCategory(cat)) return 'get_vod_streams';
    if (cat === 'tv') return 'get_live_streams';
    return 'get_series';
  }

  function classifySeriesCategory(name) {
    var n = normalizeStr(String(name || '')).replace(/[_-]+/g, ' ');
    if (/novel|telenovela/.test(n)) return 'novelas';
    if (/funimation|crunchyroll|anime|animes|manga|mangas|japanese animation|animacao japonesa/.test(n)) return 'animes';
    if (/especial infantil|infantil|kids|kid|children|child|cartoon|cartoons|desenho|desenhos|animacao|animacoes|animation|family|familia|crianca|criancas/.test(n)) return 'infantil';
    return 'series';
  }

  function classifyHypeSeriesItem(item) {
    item = item || {};
    var categoryName = hypeCategoryNames[String(item.category_id || '')] || item.category_name || '';
    var details = [
      categoryName, item.category, item.genre, item.genres,
      item.name, item.plot, item.description
    ].join(' ');
    return classifySeriesCategory(details);
  }

  function loadHypeFilteredSeries(cat, token) {
    ajax(hypeUrl('get_series'), function (err, raw) {
      if (token !== hypeRequestToken) return;
      if (err || !raw || raw.error || Object.prototype.toString.call(raw) !== '[object Array]') {
        $('loading').textContent = 'Não foi possível carregar os conteúdos de ' + (CAT_LABELS[cat] || cat) + '.';
        showToast('Falha ao filtrar séries da HypeTV. Verifique a origem e tente novamente.', 4500);
        return;
      }
      var filtered = [];
      for (var i = 0; i < raw.length; i++) {
        if (classifyHypeSeriesItem(raw[i]) === cat) filtered.push(raw[i]);
      }
      var items = mapHypeItems(cat, filtered, CAT_LABELS[cat] || cat);
      vodData[cat] = items;
      window.PirataCatalog.prepare(vodData);
      $('loading').style.display = 'none';
      $('catalog').style.display = 'block';
      $('no-results').style.display = items.length ? 'none' : 'block';
      $('no-results').textContent = items.length ? '' :
        (cat === 'animes' ? 'Nenhum anime foi identificado nos dados recebidos da HypeTV.' :
          'Nenhum conteúdo infantil foi identificado nos dados recebidos da HypeTV.');
      setCategoryOptions([], null);
      renderCatalog(cat);
      focusEl(activeNavLink());
    });
  }

  function categoriesFor(cat, list) {
    var filtered = [], i, classified;
    if (cat === 'filmes' || cat === 'series' || cat === 'novelas' || cat === 'animes' || cat === 'infantil') {
      for (i = 0; i < list.length; i++) {
        classified = classifySeriesCategory(list[i].category_name);
        if (cat === 'filmes') {
          if (classified !== 'infantil') filtered.push(list[i]);
        } else if (classified === cat) {
          filtered.push(list[i]);
        }
      }
      return cat === 'filmes' ? filtered : (filtered.length ? filtered : (cat === 'series' ? list : []));
    }
    return list;
  }

  function setCategoryOptions(list, selectedId) {
    var wrap = $('subcategory-wrap'), button = $('subcategory-button'), menu = $('subcategory-list');
    if (!wrap || !button || !menu) return;
    subcategoryOptions = list || [];
    subcategorySelectedIndex = 0;
    if (selectedId !== undefined && selectedId !== null) {
      for (var s = 0; s < subcategoryOptions.length; s++) {
        if (String(subcategoryOptions[s].category_id) === String(selectedId)) {
          subcategorySelectedIndex = s;
          break;
        }
      }
    }
    menu.innerHTML = '';
    if (!subcategoryOptions.length) {
      wrap.style.display = 'none';
      subcategoryOpen = false;
      return;
    }
    wrap.style.display = 'none';
    for (var i = 0; i < subcategoryOptions.length; i++) {
      (function (index) {
        var item = document.createElement('button');
        item.type = 'button';
        item.className = 'subcategory-option';
        item.setAttribute('data-subcategory-index', String(index));
        item.textContent = plainLabel(subcategoryOptions[index].category_name || ('Categoria ' + (index + 1)));
        item.onclick = function () { chooseSubcategory(index); };
        menu.appendChild(item);
      })(i);
    }
    button.textContent = plainLabel(subcategoryOptions[subcategorySelectedIndex].category_name || 'Subcategorias') + '  ▾';
    closeSubcategoryList(false);
  }

  function openSubcategoryList() {
    if (!subcategoryOptions.length) return;
    var menu = $('subcategory-list');
    if (!menu) return;
    subcategoryOpen = true;
    menu.style.display = 'block';
    $('subcategory-button').setAttribute('aria-expanded', 'true');
    var options = menu.querySelectorAll('.subcategory-option');
    for (var i = 0; i < options.length; i++) {
      options[i].className = 'subcategory-option' + (i === subcategorySelectedIndex ? ' selected' : '');
    }
    focusEl(options[subcategorySelectedIndex] || options[0]);
  }

  function closeSubcategoryList(restoreFocus) {
    var menu = $('subcategory-list');
    if (menu) menu.style.display = 'none';
    subcategoryOpen = false;
    var button = $('subcategory-button');
    if (button) button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) focusEl(button);
  }

  function chooseSubcategory(index) {
    if (index < 0 || index >= subcategoryOptions.length) return;
    subcategorySelectedIndex = index;
    var option = subcategoryOptions[index];
    var button = $('subcategory-button');
    if (button) button.textContent = plainLabel(option.category_name || 'Subcategoria') + '  ▾';
    closeSubcategoryList(true);
    activeGenreFilter = ''; activeYearFilter = '';
    if (hypeMode) {
      loadHypeStreams(currentCat, option.category_id, option.category_name || '');
    } else {
      localSelectedIndex = index;
      renderCatalog(currentCat);
      var genreSelect = $('filter-genre');
      if (genreSelect) focusEl(genreSelect);
    }
  }

  function moveSubcategorySelection(delta) {
    var options = $('subcategory-list').querySelectorAll('.subcategory-option');
    if (!options.length) return;
    var next = subcategorySelectedIndex + delta;
    if (next < 0) next = options.length - 1;
    if (next >= options.length) next = 0;
    for (var i = 0; i < options.length; i++) {
      options[i].className = 'subcategory-option' + (i === next ? ' selected' : '');
    }
    subcategorySelectedIndex = next;
    focusEl(options[next]);
  }

  function hypeStreamUrl(type, id, extension) {
    return '/api/hype-stream?type=' + encodeURIComponent(type) +
      '&id=' + encodeURIComponent(id) + '&ext=' + encodeURIComponent(extension || (type === 'live' ? 'm3u8' : 'mp4'));
  }

  function mapHypeItems(cat, raw, categoryName) {
    var out = [], i, item, id, ext;
    raw = raw || [];
    for (i = 0; i < raw.length; i++) {
      item = raw[i] || {};
      if (isMovieCategory(cat)) {
        id = item.stream_id;
        ext = item.container_extension || 'mp4';
        out.push({
          id: String(id), _hypeStreamId: String(id), _hypeExtension: ext, title: item.name || 'Filme', poster: item.stream_icon || '',
          year: item.year || '', rating: item.rating || '',
          groups: [categoryName || 'Filmes'],
          episodes: [{ episode: 1, title: item.name || 'Filme', url: hypeStreamUrl('movie', id, ext) }]
        });
      } else if (cat === 'tv') {
        id = item.stream_id;
        out.push({
          _idx: i, title: item.name || 'Canal', name: item.name || 'Canal',
          tvg_logo: item.stream_icon || '', tvg_id: item.epg_channel_id || '',
          group: categoryName || 'TV', url: hypeStreamUrl('live', id, 'm3u8')
        });
      } else {
        id = item.series_id;
        out.push({
          id: String(id), title: item.name || 'Série', poster: item.cover || '',
          year: item.year || item.releaseDate || '', rating: item.rating || '',
          groups: [categoryName || 'Séries'], _hypeSeriesId: String(id),
          _detailsLoaded: false
        });
      }
    }
    return out;
  }

  function loadHypeHome() {
    var token=++hypeRequestToken;currentCat='home';searchActive=false;setNavActive('home');
    $('subcategory-wrap').style.display='none';$('catalog').innerHTML='';$('no-results').style.display='none';
    $('loading').style.display='none';$('catalog').style.display='block';renderHome([],[],false);
    ajax(hypeUrl('discover'),function(err,data){
      if(token!==hypeRequestToken)return;
      if(err||!data||data.error){
        renderHome([],[],true);
        showToast('Não foi possível carregar os rankings HypeTV agora.',4000);return;
      }
      function prepare(cat,raw,label){
        var mapped=mapHypeItems(cat,raw||[],label),list=vodData[cat]||(vodData[cat]=[]);
        for(var i=0;i<mapped.length;i++){
          var exists=false;
          for(var j=0;j<list.length;j++)if(String(list[j].id)===String(mapped[i].id)){mapped[i]=list[j];exists=true;break;}
          if(!exists)list.push(mapped[i]);
        }
        return mapped;
      }
      var topMovies=prepare('filmes',data.top10&&data.top10.filmes,'Top 10 filmes');
      var topSeries=prepare('series',data.top10&&data.top10.series,'Top 10 séries');
      renderHome(topMovies,topSeries,true);
    });
  }
  function localTop10(){
    var all=[],cats=['filmes','series','novelas','animes','infantil'];
    for(var c=0;c<cats.length;c++){var items=vodData[cats[c]]||[];for(var i=0;i<items.length;i++)all.push({item:items[i],cat:cats[c]});}
    all.sort(function(x,y){return(parseFloat(y.item.rating)||0)-(parseFloat(x.item.rating)||0);});
    return all.slice(0,10);
  }

  function loadHypeCategory(cat) {
    var token = ++hypeRequestToken;
    currentCat = cat;
    searchActive = false;
    setNavActive(cat);
    $('subcategory-wrap').style.display = 'none';
    $('catalog').innerHTML = '';
    $('no-results').style.display = 'none';
    $('loading').style.display = 'block';
    $('loading').textContent = 'Carregando categorias...';

    var cached = hypeCategoryCache[cat];
    if (cached) {
      hypeCategoryNames = {};
      var allCached = hypeAllCategoryCache[cat] || cached;
      for (var ci = 0; ci < allCached.length; ci++) {
        hypeCategoryNames[String(allCached[ci].category_id)] = allCached[ci].category_name || '';
      }
      showHypeCategories(cat, cached, token);
      return;
    }
    ajax(hypeUrl(categoryAction(cat)), function (err, list) {
      if (token !== hypeRequestToken) return;
      if (err || !list || list.error) {
        $('loading').textContent = 'Falha ao consultar categorias HypeTV.';
        showToast('Erro HypeTV: ' + (err ? err.message : (list && list.error) || 'resposta inválida'), 4500);
        return;
      }
      hypeAllCategoryCache[cat] = list.slice(0);
      hypeCategoryNames = {};
      for (var i = 0; i < list.length; i++) {
        hypeCategoryNames[String(list[i].category_id)] = list[i].category_name || '';
      }
      list = categoriesFor(cat, list);
      hypeCategoryCache[cat] = list;
      showHypeCategories(cat, list, token);
    });
  }

  function showHypeCategories(cat, list, token) {
    if (token !== hypeRequestToken) return;
    if (!list.length) {
      if (cat === 'animes' || cat === 'infantil') {
        setCategoryOptions([], null);
        loadHypeFilteredSeries(cat, token);
        return;
      }
      $('loading').style.display = 'none';
      $('no-results').style.display = 'block';
      $('no-results').textContent = 'Nenhuma categoria disponível nesta seção.';
      setCategoryOptions([], null);
      return;
    }
    setCategoryOptions(list, list[0].category_id);
    loadHypeStreams(cat, list[0].category_id, list[0].category_name, token);
  }

  function loadHypeStreams(cat, categoryId, categoryName, parentToken) {
    var token = parentToken || ++hypeRequestToken;
    $('catalog').innerHTML = '';
    $('no-results').style.display = 'none';
    $('loading').style.display = 'block';
    $('loading').textContent = 'Carregando ' + (categoryName || 'catálogo') + '...';
    var action = streamAction(cat);
    ajax(hypeUrl(action, { category_id: categoryId }), function (err, raw) {
      if (token !== hypeRequestToken) return;
      if (err || !raw || raw.error) {
        $('loading').textContent = 'Não foi possível carregar esta categoria.';
        showToast('Falha ao carregar catálogo HypeTV.', 4000);
        return;
      }
      var items = mapHypeItems(cat, raw, categoryName);
      if (cat === 'tv') {
        channels = items;
        for (var i = 0; i < channels.length; i++) channels[i]._idx = i;
        vodData.tv = channels;
      } else {
        vodData[cat] = items;
        window.PirataCatalog.prepare(vodData);
      }
      $('loading').style.display = 'none';
      $('catalog').style.display = 'block';
      renderCatalog(cat);
      focusEl(activeNavLink());
    });
  }

  function bindCategorySelect() {
    var button = $('subcategory-button');
    if (!button) return;
    button.onclick = function () {
      if (subcategoryOpen) closeSubcategoryList(true);
      else openSubcategoryList();
    };
  }

  function loadLocalCatalog() {
    hypeMode = false;
    ajax('data.json', function (err, data) {
      if (err || !data) { $('loading').textContent = 'Erro ao carregar catálogo.'; return; }
      vodData = window.PirataCatalog.prepare(data);
      ajax('channels.json', function (err2, chs) {
        channels = (err2 || !chs) ? [] : chs;
        for (var i = 0; i < channels.length; i++) channels[i]._idx = i;
        vodData.tv = channels;
        $('loading').style.display = 'none';
        $('catalog').style.display = 'block';
        renderHome(localTop10());
      });
    });
  }

  function ajax(url, callback) {
    var xhr = new XMLHttpRequest();
    var completed = false;
    function finish(err, data) {
      if (completed) return;
      completed = true;
      callback(err, data);
    }
    xhr.open('GET', url, true);
    xhr.timeout = 15000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4 || completed) return;
      if (xhr.status === 200) {
        try { finish(null, JSON.parse(xhr.responseText)); }
        catch (e) { finish(e, null); }
      } else {
        finish(new Error('HTTP ' + xhr.status), null);
      }
    };
    xhr.onerror = function () { finish(new Error('Falha de rede'), null); };
    xhr.ontimeout = function () { finish(new Error('Tempo limite da requisição'), null); };
    try { xhr.send(); } catch (sendError) { finish(sendError, null); }
  }

  function makeImg(src, fallback) {
    var img = document.createElement('img');
    img.alt = '';
    // Navegadores recentes adiam imagens fora da tela; versões antigas ignoram o atributo.
    try { img.setAttribute('loading', 'lazy'); } catch (e) {}
    img.onerror = function () { this.onerror = null; this.src = fallback; };
    img.src = src;
    return img;
  }

  // Cria o #toast sozinho se o tizen.html não tiver (z-index acima do player)
  function showToast(msg, ms) {
    var t = $('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:60px;-webkit-transform:translateX(-50%);' +
        'transform:translateX(-50%);background:rgba(0,0,0,.88);color:#fff;padding:14px 28px;' +
        'border-radius:30px;font-size:22px;z-index:3000;display:none;max-width:80%;text-align:center;';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.display = 'block';
    t.className = 'show';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; t.style.display = 'none'; }, ms || EXIT_WINDOW);
  }

  // ─── DADOS ───────────────────────────────────────────────────────────────

  function getPoster(item, cat) {
    if (!item) return cat === 'tv' ? TV_POSTER : DEFAULT_POSTER;
    var value = cat === 'tv' ? item.tvg_logo : item.poster;
    value = String(value || '').replace(/^\s+|\s+$/g, '');
    if (/^https?:\/\//i.test(value)) return value;
    if (/^\/\//.test(value)) return 'https:' + value;
    if (cat === 'tv') return TV_POSTER;
    if (/^data:image\//i.test(value)) return value;
    var file = value ? value.split('/').pop() : 'default.jpg';
    return RAW_BASE + '/assets/Capas/' + (file || 'default.jpg');
  }

  function getSavedPoster(poster, cat) {
    poster = String(poster || '').replace(/^\s+|\s+$/g, '');
    if (!poster) return '';
    if (/^https?:\/\//i.test(poster) || /^data:image\//i.test(poster)) return poster;
    if (/^\/\//.test(poster)) return 'https:' + poster;
    if (cat === 'tv') return TV_POSTER;
    var file = poster.split('/').pop();
    return RAW_BASE + '/assets/Capas/' + (file || 'default.jpg');
  }

  function getEpList(item) {
    if (item.episodes && item.episodes.length) return item.episodes;
    if (item.seasons && item.seasons.length) {
      var seasons = item.seasons.slice().sort(function (a, b) { return a.season - b.season; });
      var list = [];
      for (var i = 0; i < seasons.length; i++) {
        var eps = seasons[i].episodes || [];
        for (var j = 0; j < eps.length; j++) list.push(eps[j]);
      }
      return list;
    }
    return [];
  }

  function findItem(cat, itemId) {
    var items = vodData[cat] || [];
    var wanted = String(itemId === null || itemId === undefined ? '' : itemId);
    if (!wanted) return null;
    for (var i = 0; i < items.length; i++) {
      if (String(items[i].id === null || items[i].id === undefined ? '' : items[i].id) === wanted ||
          String(items[i].title || '') === wanted) return items[i];
    }
    return null;
  }

  function findProgressItem(entry) {
    if (!entry) return null;
    var item = findItem(entry.category, entry.itemId);
    if (item) return item;
    var title = String(entry.seriesTitle || entry.title || '').replace(/\s+-\s+(?:epis[oó]dio|ep)\s*\d+.*$/i, '');
    return title ? findItem(entry.category, title) : null;
  }

  function isPlayable(ep) { return !!ep && !!ep.url && !ep.locked; }

  // ─── CONTINUE WATCHING (formato compatível com o site) ───────────────────

  function cwAll() {
    try {
      var data = JSON.parse(localStorage.getItem(CW_KEY)) || {};
      if (Object.prototype.toString.call(data) === '[object Array]') {
        var conv = {};
        for (var i = 0; i < data.length; i++) {
          var it = data[i];
          conv[it.videoId || (it.itemId + '_' + (it.episodeIndex || 0))] = it;
        }
        return conv;
      }
      return data;
    } catch (e) { return {}; }
  }

  function cwGet(videoId) { return cwAll()[videoId] || null; }

  function cwSave(obj) {
    if (!obj || !obj.videoId || !obj.itemId) return;
    try {
      var data = cwAll();
      var previous = data[obj.videoId] || {};
      var saved = {}, key;
      for (key in previous) if (previous.hasOwnProperty(key)) saved[key] = previous[key];
      for (key in obj) if (obj.hasOwnProperty(key) && obj[key] !== null && obj[key] !== undefined && obj[key] !== '') saved[key] = obj[key];
      saved.itemId = String(obj.itemId);
      saved.category = obj.category || previous.category || '';
      saved.timestamp = Date.now();
      saved.currentTime = isFinite(Number(saved.currentTime)) ? Number(saved.currentTime) : 0;
      saved.duration = isFinite(Number(saved.duration)) ? Number(saved.duration) : 0;
      saved.progress = saved.duration > 0 ? Math.round((saved.currentTime / saved.duration) * 100) : 0;
      if (obj.marker === undefined && saved.duration > 0) delete saved.marker;
      if (!saved.marker && saved.duration > 0 && saved.progress >= 95) {
        cwRemoveSeries(saved.itemId, saved.category, data);
      } else {
        data[obj.videoId] = saved;
      }
      localStorage.setItem(CW_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function cwRemove(videoId) {
    try {
      var data = cwAll();
      delete data[videoId];
      localStorage.setItem(CW_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function cwRemoveSeries(itemId, cat, data) {
    try {
      data = data || cwAll();
      var wanted = String(itemId);
      for (var key in data) {
        if (!data.hasOwnProperty(key)) continue;
        var entry = data[key];
        if (entry && String(entry.itemId) === wanted && (!cat || entry.category === cat)) delete data[key];
      }
      localStorage.setItem(CW_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function cwLatestFor(itemId, cat) {
    var all = cwAll();
    var best = null;
    for (var k in all) {
      if (!all.hasOwnProperty(k)) continue;
      var e = all[k];
      if (e && String(e.itemId) === String(itemId) && e.category === cat &&
          (!best || (e.timestamp || 0) > (best.timestamp || 0))) best = e;
    }
    return best;
  }

  function cwGetList(limit) {
    var raw = cwAll();
    var latest = {};
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      var entry = raw[keys[i]];
      if (!entry || !entry.itemId || !entry.category || entry.category === 'tv') continue;
      var groupKey = String(entry.itemId) + '_' + entry.category;
      if (!latest[groupKey] || (entry.timestamp || 0) > (latest[groupKey].timestamp || 0)) latest[groupKey] = entry;
    }
    var list = [];
    var groups = Object.keys(latest);
    for (var j = 0; j < groups.length; j++) {
      var current = latest[groups[j]];
      var pct = current.duration ? (Number(current.currentTime) / Number(current.duration)) * 100 : 0;
      // Primeiro escolhe o registro mais recente; só depois filtra, evitando ressuscitar episódios antigos.
      if (current.marker || (pct >= 2 && pct < 95)) list.push(current);
    }
    list.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
    return list.slice(0, limit || 10);
  }

  // ─── FAVORITOS ──────────────────────────────────────────────────────────

  function favAll() {
    try {
      var data = JSON.parse(localStorage.getItem(FAV_KEY)) || [];
      return Object.prototype.toString.call(data) === '[object Array]' ? data : [];
    } catch (e) { return []; }
  }

  function isFavorite(cat, itemId) {
    var list = favAll(), key = String(cat) + '_' + String(itemId);
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].key === key) return true;
    return false;
  }

  function toggleFavorite(item, cat) {
    if (!item) return;
    var id = item.id || item.title;
    var key = String(cat) + '_' + String(id);
    var list = favAll(), found = -1;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].key === key) { found = i; break; }
    if (found >= 0) {
      list.splice(found, 1);
      showToast('Removido dos favoritos.');
    } else {
      list.push({
        key: key, category: cat, itemId: String(id), title: item.title || '',
        poster: getPoster(item, cat), year: item.year || '', rating: item.rating || '',
        genres: item.genres || item.groups || [], overview: item.overview || '',
        backdrop: item.backdrop || '', _hypeSeriesId: item._hypeSeriesId || '',
        _hypeStreamId: item._hypeStreamId || '', timestamp: Date.now()
      });
      showToast('Adicionado aos favoritos.');
    }
    try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); }
    catch (e) { showToast('Não foi possível salvar o favorito.'); }
    if (currentCat === 'favorites') renderFavorites();
  }

  function favoriteItem(saved) {
    var item = findItem(saved.category, saved.itemId);
    if (item) return item;
    item = {
      id: saved.itemId, title: saved.title || 'Sem título', poster: saved.poster || '',
      year: saved.year || '', rating: saved.rating || '', genres: saved.genres || [],
      overview: saved.overview || '', backdrop: saved.backdrop || '',
      _hypeSeriesId: saved._hypeSeriesId || '', _hypeStreamId: saved._hypeStreamId || ''
    };
    if (!vodData[saved.category]) vodData[saved.category] = [];
    vodData[saved.category].push(item);
    return item;
  }

  function renderFavorites() {
    currentCat = 'favorites'; searchActive = false;
    setNavActive(''); $('subcategory-wrap').style.display = 'none';
    var catalog = $('catalog'), noRes = $('no-results'), list = favAll();
    catalog.innerHTML = ''; noRes.style.display = 'none';
    addSectionTitle(catalog, '★ Meus Favoritos');
    if (!list.length) {
      noRes.style.display = 'block'; noRes.textContent = 'Você ainda não adicionou favoritos.';
      return;
    }
    var items = [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || !list[i].category || !list[i].itemId) continue;
      items.push({ item: favoriteItem(list[i]), cat: list[i].category });
    }
    catalog.appendChild(makeRow(items, function (entry) { return makeCard(entry.item, entry.cat); }));
  }

  function historyAll() {
    try {
      var list = JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
      return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
    } catch (e) { return []; }
  }

  function historySave(entry) {
    if (!entry || !entry.itemId || !entry.category) return;
    try {
      var list = historyAll(), key = entry.category + '_' + String(entry.itemId) + '_' + String(entry.episodeIndex || 0);
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] && list[i].key === key) list.splice(i, 1);
      }
      entry.key = key;
      entry.timestamp = Date.now();
      list.unshift(entry);
      if (list.length > 100) list.length = 100;
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function historyRemove(key) {
    var list = historyAll(), out = [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].key !== key) out.push(list[i]);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(out)); } catch (e) {}
  }

  function makeHistoryCard(entry) {
    var item = findItem(entry.category, entry.itemId);
    var poster = entry.poster || (item ? getPoster(item, entry.category) : DEFAULT_POSTER);
    var card = document.createElement('div');
    card.className = 'card card-history';
    card.setAttribute('tabindex', '0');
    card.setAttribute('data-key', 'h:' + entry.key);
    var imageWrap = document.createElement('div');
    imageWrap.className = 'card-image-wrap';
    imageWrap.appendChild(makeImg(poster, DEFAULT_POSTER));
    var remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'cw-remove'; remove.setAttribute('tabindex', '0');
    remove.setAttribute('aria-label', 'Remover do histórico'); remove.innerHTML = '&#10005;';
    remove.onclick = function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      historyRemove(entry.key); renderHistory(); showToast('Registro removido do histórico.');
    };
    imageWrap.appendChild(remove);
    card.appendChild(imageWrap);
    var info = document.createElement('div'); info.className = 'card-info';
    var title = entry.seriesTitle || entry.title || (item && item.title) || 'Sem título';
    var date = new Date(entry.timestamp || 0);
    var dateLabel = entry.timestamp ? date.toLocaleDateString() + ' ' + date.toLocaleTimeString().slice(0, 5) : '';
    var isSeries = entry.category === 'series' || entry.category === 'novelas' || entry.category === 'animes' || entry.category === 'infantil';
    info.innerHTML = '<div class="card-title">' + esc(title) + '</div>' +
      '<div class="card-meta">' + (isSeries ? ('Ep. ' + ((entry.episodeIndex || 0) + 1) + ' · ') : '') + esc(dateLabel) + '</div>';
    card.appendChild(info);
    card.onclick = function () { resumeCw(entry); };
    return card;
  }

  function renderHistory() {
    currentCat = 'history'; searchActive = false;
    setNavActive(''); $('subcategory-wrap').style.display = 'none';
    var catalog = $('catalog'), noRes = $('no-results'), list = historyAll();
    catalog.innerHTML = ''; noRes.style.display = 'none';
    addSectionTitle(catalog, 'Histórico de Reprodução');
    if (!list.length) {
      noRes.style.display = 'block'; noRes.textContent = 'Nenhum conteúdo no histórico.';
      return;
    }
    var row = makeRow(list, function (entry) { return makeHistoryCard(entry); });
    row.className += ' history-row';
    catalog.appendChild(row);
  }

  // ─── PERFIL ÚNICO / MENU DO USUÁRIO ───────────────────────────────────────

  function isProfileMenuOpen() {
    var menu = $('profile-menu');
    return !!menu && menu.style.display !== 'none';
  }

  function openProfileMenu() {
    var menu = $('profile-menu');
    if (!menu) return;
    menu.style.display = 'block';
    $('profile-button').setAttribute('aria-expanded', 'true');
    focusEl($('profile-favorites') || $('profile-clear-history'));
  }

  function closeProfileMenu(restore) {
    var menu = $('profile-menu');
    if (!menu) return;
    menu.style.display = 'none';
    $('profile-button').setAttribute('aria-expanded', 'false');
    if (restore) focusEl($('profile-button'));
  }

  function clearWatchHistory() {
    try { localStorage.removeItem(CW_KEY); localStorage.removeItem(HISTORY_KEY); } catch (e) {}
    closeProfileMenu(true);
    refreshContinueWatching();
    if (currentCat === 'history') renderHistory();
    showToast('Histórico de reprodução limpo.');
  }

  function bindProfileMenu() {
    var button = $('profile-button');
    var clear = $('profile-clear-history');
    var favorites = $('profile-favorites');
    var historyButton = $('profile-history');
    if (!button || !clear) return;
    button.onclick = function () {
      if (isProfileMenuOpen()) closeProfileMenu(false);
      else openProfileMenu();
    };
    clear.onclick = clearWatchHistory;
    if (favorites) favorites.onclick = function () { closeProfileMenu(false); renderFavorites(); window.scrollTo(0, 0); focusEl(activeNavLink()); };
    if (historyButton) historyButton.onclick = function () { closeProfileMenu(false); renderHistory(); window.scrollTo(0, 0); focusEl(activeNavLink()); };
    var close = $('profile-close');
    if (close) close.onclick = function () { closeProfileMenu(true); };
  }

  // ─── INIT ────────────────────────────────────────────────────────────────

  function init() {
    injectStyles();
    registerTizenKeys();
    bindKeys();
    bindFullscreenTriggers();
    bindFocusTracking();
    bindScrollLoader();
    window.addEventListener('popstate', onPopState);

    bindNav();
    bindHomeLink();
    bindSearch();
    bindModal();
    bindCategorySelect();
    bindProfileMenu();
    ensurePrevButton();
    bindPlayer();

    ajax(hypeUrl('status'), function (err, status) {
      if (!err && status && status.configured) {
        hypeMode = true;
        loadHypeHome();
      } else if (!err && status && status.configured === false) {
        loadLocalCatalog();
      } else {
        var detail = err ? err.message : (status && status.error) || 'resposta inválida';
        $('loading').textContent = 'Falha ao consultar HypeTV (' + detail + '). Verifique o deploy da API /api/hype-catalog e as configurações HYPETV_KEY e HYPETV_LIST na Vercel.';
      }
    });
  }

  // CSS extra (setas do carrossel) injetado aqui para não depender de editar o tizen.css
  function injectStyles() {
    var css = [
      '.ep-carousel{position:relative}',
      '.ep-arrow{position:absolute;top:50%;margin-top:-24px;width:48px;height:48px;border-radius:50%;border:none;',
      'background:rgba(0,0,0,.75);color:#fff;font-size:32px;line-height:46px;text-align:center;padding:0;',
      'cursor:pointer;z-index:6;outline:none;-webkit-transition:background .2s;transition:background .2s}',
      '.ep-arrow:hover{background:#e50914}',
      '.ep-arrow-left{left:-6px}',
      '.ep-arrow-right{right:-6px}',
      '.ep-arrow-off{display:none}'
    ].join('\n');
    var st = document.createElement('style');
    st.id = 'pf-extra-style';
    st.appendChild(document.createTextNode(css));
    document.head.appendChild(st);
  }

  // Só existe quando empacotado como app Tizen (no navegador da TV é ignorado)
  function registerTizenKeys() {
    try {
      if (window.tizen && window.tizen.tvinputdevice) {
        for (var i = 0; i < TIZEN_KEY_NAMES.length; i++) {
          try { window.tizen.tvinputdevice.registerKey(TIZEN_KEY_NAMES[i]); } catch (e) {}
        }
      }
    } catch (e2) {}
  }

  // ─── RENDER: CATÁLOGO ────────────────────────────────────────────────────

  function setNavActive(cat) {
    var links = document.querySelectorAll('.nav-link');
    for (var i = 0; i < links.length; i++) {
      links[i].className = (links[i].getAttribute('data-cat') === cat) ? 'nav-link active' : 'nav-link';
    }
  }

  function activeNavLink() {
    return document.querySelector('.nav-link.active') || document.querySelector('.nav-link');
  }

  function addSectionTitle(parent, text) {
    var title = document.createElement('div');
    title.className = 'section-title';
    title.textContent = plainLabel(text);
    parent.appendChild(title);
  }

  // Linha de cards renderizada em lotes (BATCH por vez)
  function makeRow(items, fn) {
    var row = document.createElement('div');
    row.className = 'cards-row';
    row._items = items;
    row._fn    = fn;
    row._pos   = 0;
    appendBatch(row);
    return row;
  }

  function appendBatch(row) {
    if (!row._items || row._pos >= row._items.length) return;
    var end  = Math.min(row._pos + BATCH, row._items.length);
    var frag = document.createDocumentFragment();
    while (row._pos < end) {
      frag.appendChild(row._fn(row._items[row._pos]));
      row._pos++;
    }
    row.appendChild(frag);
  }

  function renderCatalog(cat) {
    if (currentCat !== cat) {
      localSelectedIndex = 0;
      activeGenreFilter = '';
      activeYearFilter = '';
    }
    currentCat = cat;
    searchActive = false;
    setNavActive(cat);

    var catalog = $('catalog');
    catalog.innerHTML = '';
    var catBox = document.createElement('div');
    catBox.id = 'cat-section';
    catalog.appendChild(catBox);

    var noRes = $('no-results');
    noRes.style.display = 'none';
    var selector = $('subcategory-wrap');

    if (cat === 'tv') {
      if (selector) selector.style.display = 'none';
      renderTvGrid(catBox, channels);
      return;
    }

    var items = vodData[cat] || [];
    if (!items.length) {
      if (selector) selector.style.display = 'none';
      noRes.style.display = 'block';
      return;
    }

    var groups = window.PirataCatalog.groupItems(items);
    if (!groups.length) groups = [{ label: 'Todos', items: items }];
    if (!hypeMode) {
      localSubgroups = groups;
      if (groups.length > 1) {
        if (selector) {
          var options = [];
          for (var oi = 0; oi < groups.length; oi++) options.push({ category_id: oi, category_name: groups[oi].label });
          setCategoryOptions(options, localSelectedIndex);
        }
      } else if (selector) selector.style.display = 'none';
    }

    var selected = hypeMode ? groups[0] : groups[Math.min(localSelectedIndex, groups.length - 1)];
    if (!selected) selected = groups[0];
    renderCatalogFilters(catBox, selected.items, cat);
    var visibleItems = filterCatalogItems(selected.items);
    if (!visibleItems.length) {
      noRes.style.display = 'block';
      noRes.textContent = 'Nenhum conteúdo corresponde aos filtros selecionados.';
      return;
    }
    addSectionTitle(catBox, selected.label + (visibleItems.length !== selected.items.length ? ' (' + visibleItems.length + ')' : ''));
    catBox.appendChild(makeRow(visibleItems, function (it) {
      return makeCard(it, cat);
    }));
  }

  function renderCatalogFilters(container, items, cat) {
    var genres = {}, years = {}, genreList = [], yearList = [];
    for (var i = 0; i < items.length; i++) {
      var values = metadataList(items[i].genres && items[i].genres.length ? items[i].genres : (items[i].genre || items[i].groups || []));
      for (var g = 0; g < values.length; g++) if (!genres[values[g]]) { genres[values[g]] = true; genreList.push(values[g]); }
      var match = String(items[i].year || '').match(/\d{4}/);
      if (match && !years[match[0]]) { years[match[0]] = true; yearList.push(match[0]); }
    }
    if (!genreList.length && !yearList.length && !subcategoryOptions.length) return;
    genreList.sort(); yearList.sort(function (a, b) { return Number(b) - Number(a); });
    var panel = document.createElement('div'); panel.id = 'catalog-filters'; panel.className = 'catalog-filters';
    var genre = document.createElement('select'); genre.id = 'filter-genre';
    var allGenre = document.createElement('option'); allGenre.value = ''; allGenre.textContent = 'Todos os gêneros / categorias'; genre.appendChild(allGenre);
    for (var gi = 0; gi < genreList.length; gi++) {
      var go = document.createElement('option'); go.value = genreList[gi]; go.textContent = genreList[gi]; genre.appendChild(go);
    }
    if (subcategoryOptions.length) {
      var subGroup = document.createElement('optgroup'); subGroup.label = 'Subcategorias';
      for (var si = 0; si < subcategoryOptions.length; si++) {
        var so = document.createElement('option');
        so.value = '__subcategory__' + si;
        so.textContent = plainLabel(subcategoryOptions[si].category_name || ('Categoria ' + (si + 1)));
        if (si === subcategorySelectedIndex) so.textContent = '✓ ' + so.textContent;
        subGroup.appendChild(so);
      }
      genre.appendChild(subGroup);
    }
    genre.value = activeGenreFilter || (subcategoryOptions.length ? '__subcategory__' + subcategorySelectedIndex : '');
    genre.onchange = function () {
      var selectedValue = genre.value;
      if (selectedValue.indexOf('__subcategory__') === 0) {
        chooseSubcategory(Number(selectedValue.slice(15)));
        return;
      }
      activeGenreFilter = selectedValue;
      renderCatalog(cat);
    };
    var year = document.createElement('select'); year.id = 'filter-year';
    var allYear = document.createElement('option'); allYear.value = ''; allYear.textContent = 'Todos os anos'; year.appendChild(allYear);
    for (var yi = 0; yi < yearList.length; yi++) {
      var yo = document.createElement('option'); yo.value = yearList[yi]; yo.textContent = yearList[yi]; year.appendChild(yo);
    }
    year.value = activeYearFilter;
    year.onchange = function () { activeYearFilter = year.value; renderCatalog(cat); };
    panel.appendChild(genre); panel.appendChild(year); container.appendChild(panel);
  }

  function filterCatalogItems(items) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i], year = String(item.year || '').match(/\d{4}/);
      var genres = metadataList(item.genres && item.genres.length ? item.genres : (item.genre || item.groups || []));
      if (activeYearFilter && (!year || year[0] !== activeYearFilter)) continue;
      if (activeGenreFilter && genres.indexOf(activeGenreFilter) < 0) continue;
      out.push(item);
    }
    return out;
  }

  function renderFeatured(container,item,cat){
    if(!container||!item)return;
    var banner=document.createElement('button');banner.type='button';banner.className='featured-banner';
    var content=document.createElement('span');content.className='featured-content';
    var eyebrow=document.createElement('span');eyebrow.className='featured-eyebrow';eyebrow.textContent='DESTAQUE PRINCIPAL';
    var title=document.createElement('span');title.className='featured-title';
    var facts=document.createElement('span');facts.className='featured-facts';
    var overview=document.createElement('span');overview.className='featured-overview';
    var action=document.createElement('span');action.className='featured-action';action.textContent='▶  Ver detalhes';
    content.appendChild(eyebrow);content.appendChild(title);content.appendChild(facts);content.appendChild(overview);content.appendChild(action);
    banner.appendChild(content);container.appendChild(banner);
    function update(){
      var image=item.backdrop||item.poster||'';
      if(image)banner.style.backgroundImage='linear-gradient(90deg,rgba(0,0,0,.94) 0%,rgba(0,0,0,.68) 48%,rgba(0,0,0,.12) 100%),url("'+String(image).replace(/"/g,'%22')+'")';
      title.textContent=item.title||'Destaque';
      var meta=[];if(item.year)meta.push(String(item.year).slice(0,4));if(item.rating)meta.push('★ '+item.rating);
      if(item.genres&&item.genres.length)meta.push(metadataList(item.genres).slice(0,3).join(' • '));
      facts.textContent=meta.join('  |  ');
      overview.textContent=item.overview||item.tagline||'Confira os detalhes deste conteúdo.';
    }
    update();
    banner.onclick=function(){openModal(cat,item.id||item.title);};
    if(hypeMode&&!item._detailsLoaded&&!item._featuredDetailsRequested){
      item._featuredDetailsRequested=true;
      var actionName=isMovieCategory(cat)?'get_vod_info':'get_series_info';
      var params=isMovieCategory(cat)?{vod_id:item._hypeStreamId||item.id}:{series_id:item._hypeSeriesId||item.id};
      ajax(hypeUrl(actionName,params),function(err,detail){
        if(!err&&detail&&!detail.error){applyHypeMetadata(item,detail.info||{});update();}
      });
    }
  }

  function renderHome(topMovies,topSeries,loaded){
    currentCat='home';searchActive=false;activeGenreFilter='';activeYearFilter='';setNavActive('home');$('subcategory-wrap').style.display='none';
    var catalog=$('catalog');catalog.innerHTML='';
    var featuredBox=document.createElement('div');featuredBox.id='featured-section';catalog.appendChild(featuredBox);
    var cwBox=document.createElement('div'),topBox=document.createElement('div');cwBox.id='cw-section';topBox.id='top10-section';
    catalog.appendChild(cwBox);catalog.appendChild(topBox);renderContinueWatching(cwBox);
    var noRes=$('no-results');noRes.style.display='none';
    var featured=(topMovies&&topMovies.length)?topMovies[0]:((topSeries&&topSeries.length)?topSeries[0]:null);
    renderFeatured(featuredBox,featured,(topMovies&&topMovies.length)?'filmes':'series');
    function appendRanking(title,items,cat){
      if(!items||!items.length)return;
      addSectionTitle(topBox,title);
      var row=document.createElement('div');row.className='cards-row top10-row';
      for(var i=0;i<items.length;i++){
        var card=makeCard(items[i],cat);card.className+=' top10-card';
        var rank=document.createElement('span');rank.className='top10-rank';rank.textContent=String(i+1);
        var image=card.querySelector('.card-image-wrap');if(image)image.insertBefore(rank,image.firstChild);
        row.appendChild(card);
      }
      var count=document.createElement('div');count.className='top10-count';
      count.textContent=items.length<10?(items.length+' de 10 títulos disponíveis no catálogo'):'10 títulos';
      topBox.appendChild(count);topBox.appendChild(row);
    }
    appendRanking('Top 10 filmes',topMovies,'filmes');
    appendRanking('Top 10 séries',topSeries,'series');
    if((!topMovies||!topMovies.length)&&(!topSeries||!topSeries.length)){
      noRes.style.display='block';
      noRes.textContent=loaded?'Não encontramos títulos desses rankings disponíveis no catálogo.':'Carregando Top 10...';
    }
  }

  function renderTvGrid(container, chs) {
    var noRes = $('no-results');
    if (!chs.length) {
      noRes.style.display = 'block';
      return;
    }
    noRes.style.display = 'none';

    var groups = {};
    var groupOrder = [];
    for (var i = 0; i < chs.length; i++) {
      var g = chs[i].group || 'TV';
      if (!groups[g]) { groups[g] = []; groupOrder.push(g); }
      groups[g].push(chs[i]);
    }

    for (var gi = 0; gi < groupOrder.length; gi++) {
      addSectionTitle(container, groupOrder[gi]);
      container.appendChild(makeRow(groups[groupOrder[gi]], makeTvCard));
    }
  }

  // ─── CONTINUAR ASSISTINDO ────────────────────────────────────────────────

  function renderContinueWatching(container) {
    container.innerHTML = '';
    var list = cwGetList();
    if (!list.length) return;

    addSectionTitle(container, '▶ Continuar Assistindo');

    var row = document.createElement('div');
    row.className = 'cards-row';
    for (var i = 0; i < list.length; i++) row.appendChild(makeCwCard(list[i]));
    container.appendChild(row);
  }

  // Atualiza só a fileira (sem mexer no resto do catálogo)
  function refreshContinueWatching() {
    var box = $('cw-section');
    if (box && !searchActive) renderContinueWatching(box);
  }

  function makeCwCard(entry) {
    var card = document.createElement('div');
    card.className = 'card card-cw';
    card.setAttribute('tabindex', '0');
    card.setAttribute('data-key', 'w:' + entry.category + ':' + entry.itemId);

    var item    = findProgressItem(entry);
    var catalogPoster = item ? getPoster(item, entry.category) : DEFAULT_POSTER;
    var savedPoster = getSavedPoster(entry.poster, entry.category);
    var poster  = savedPoster || catalogPoster;
    var isMarker = !!entry.marker;
    var pct     = (!isMarker && entry.duration) ? Math.round((entry.currentTime / entry.duration) * 100) : 0;
    var label   = entry.seriesTitle || entry.title || (item ? item.title : 'Sem título');
    var seriesTitle = String(label).split(' - ')[0];
    var epLabel = 'Ep ' + ((entry.episodeIndex || 0) + 1);

    var wrap = document.createElement('div');
    wrap.className = 'cw-thumb-wrap';
    wrap.appendChild(makeImg(poster, catalogPoster !== poster ? catalogPoster : DEFAULT_POSTER));
    wrap.insertAdjacentHTML('beforeend',
      '<div class="cw-progress-bar"><div class="cw-progress-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="cw-time-badge">' + (isMarker ? epLabel : fmt(entry.currentTime || 0)) + '</div>' +
      '<div class="cw-play-icon">▶</div>');
    card.appendChild(wrap);

    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cw-remove';
    remove.setAttribute('tabindex', '0');
    remove.setAttribute('aria-label', 'Remover do histórico');
    remove.innerHTML = '&#10005;';
    remove.onclick = function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      cwRemoveSeries(entry.itemId, entry.category);
      refreshContinueWatching();
      if (currentCat === 'history') renderHistory();
      showToast('Removido do histórico.');
    };
    wrap.appendChild(remove);

    var info = document.createElement('div');
    info.className = 'card-info';
    info.innerHTML =
      '<div class="card-title">' + esc(seriesTitle) + '</div>' +
      '<div class="card-meta">' + (isMarker ? epLabel : (pct + '% assistido')) + '</div>';
    card.appendChild(info);

    card.onclick = function () { resumeCw(entry); };
    return card;
  }

  function resumeCw(entry) {
    rememberFocus();

    var item = findProgressItem(entry);
    var idx = parseInt(entry.episodeIndex, 10);
    if (isNaN(idx) || idx < 0) idx = 0;
    if (!item) {
      if (entry.url) playVideo(entry.url, entry.title || entry.seriesTitle || 'Continuar assistindo', entry.itemId, entry.category, idx);
      else showToast('Este conteúdo não está disponível no catálogo.');
      return;
    }

    var epList = getEpList(item);
    var ep = epList[idx];
    var url = (ep && ep.url) || entry.url || item.url || '';
    var title = item.title + (ep ? (' - ' + (ep.title || 'Ep ' + (idx + 1))) : '');
    if (!url) { openModal(entry.category, item.id || item.title); return; }
    playVideo(url, title, entry.itemId, entry.category, idx);
  }

  // ─── CARDS ───────────────────────────────────────────────────────────────

  function makeCard(item, cat) {
    var card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('tabindex', '0');
    card.setAttribute('data-key', 'c:' + cat + ':' + (item.id || item.title));

    var imageWrap = document.createElement('div');
    imageWrap.className = 'card-image-wrap';
    imageWrap.appendChild(makeImg(getPoster(item, cat), DEFAULT_POSTER));
    var favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'favorite-toggle';
    favorite.setAttribute('tabindex', '0');
    favorite.setAttribute('aria-label', isFavorite(cat, item.id || item.title) ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    favorite.innerHTML = isFavorite(cat, item.id || item.title) ? '&#9733;' : '&#9734;';
    favorite.onclick = function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      toggleFavorite(item, cat);
      favorite.innerHTML = isFavorite(cat, item.id || item.title) ? '&#9733;' : '&#9734;';
      favorite.setAttribute('aria-label', isFavorite(cat, item.id || item.title) ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    };
    imageWrap.appendChild(favorite);
    card.appendChild(imageWrap);

    var info = document.createElement('div');
    info.className = 'card-info';
    info.innerHTML =
      '<div class="card-title">' + esc(item.title) + '</div>' +
      '<div class="card-meta">' +
        (item.year ? '<span>' + esc(item.year) + '</span> ' : '') +
        (item.rating ? '<span class="card-rating">⭐ ' + esc(item.rating) + '</span>' : '') +
      '</div>';
    card.appendChild(info);

    card.onclick = function () { openModal(cat, item.id || item.title); };
    return card;
  }

  function makeTvCard(canal) {
    var card = document.createElement('div');
    card.className = 'card card-tv';
    card.setAttribute('tabindex', '0');
    card.setAttribute('data-key', 't:' + canal._idx);

    card.appendChild(makeImg(getPoster(canal, 'tv'), TV_POSTER));

    var info = document.createElement('div');
    info.className = 'card-info';
    info.innerHTML =
      '<div class="card-title">' + esc(canal.title || canal.name || 'Canal') + '</div>' +
      '<div class="card-meta"><span class="live-dot">●</span> AO VIVO</div>';
    card.appendChild(info);

    card.onclick = function () { openTvModal(canal._idx); };
    return card;
  }

  // ─── MODAL ───────────────────────────────────────────────────────────────

  function setBackdrop(url) {
    $('modal-backdrop').style.backgroundImage = 'url("' + String(url).replace(/"/g, '%22') + '")';
  }

  function metadataList(value){
    if(!value)return[];var source=Object.prototype.toString.call(value)==='[object Array]'?value:String(value).split(/[,;|]/),out=[];
    for(var i=0;i<source.length;i++){var v=source[i]&&typeof source[i]==='object'?(source[i].name||source[i].title||''):source[i];
      v=plainLabel(v);if(v&&out.indexOf(v)<0)out.push(v);}
    return out;
  }
  function applyHypeMetadata(item,info){
    info=info||{};item.overview=info.plot||info.description||item.overview||'';
    item.genres=metadataList(info.genre||info.genres||item.genres);
    item.year=item.year||info.releaseDate||info.release_date||info.year||'';
    var y=String(item.year||'').match(/\d{4}/);if(y)item.year=y[0];
    item.rating=info.rating||item.rating||'';item.director=info.director||'';
    item.cast=info.cast||info.actors||'';item.country=info.country||info.country_name||'';
    item.duration=info.duration||info.episode_run_time||'';
    item.backdrop=info.backdrop_path||info.backdrop||info.cover_big||item.backdrop||'';
    if(Object.prototype.toString.call(item.backdrop)==='[object Array]')item.backdrop=item.backdrop[0]||'';
    item.tagline=info.tagline||'';item._detailsLoaded=true;
  }

  function openModal(cat, itemId) {
    var item = findItem(cat, itemId);
    if (!item) return;

    if(hypeMode&&cat!=='tv'&&!item._detailsLoaded&&!item._detailsLoading){
      item._detailsLoading=true;$('loading').style.display='block';
      $('loading').textContent=isMovieCategory(cat)?'Carregando informações...':'Carregando informações e episódios...';
      var action=isMovieCategory(cat)?'get_vod_info':'get_series_info';
      var params=isMovieCategory(cat)?{vod_id:item._hypeStreamId||item.id}:{series_id:item._hypeSeriesId||item.id};
      ajax(hypeUrl(action,params),function(err,detail){
        $('loading').style.display='none';item._detailsLoading=false;
        if(!err&&detail&&!detail.error){
          applyHypeMetadata(item,detail.info||{});
          if(!isMovieCategory(cat)&&detail.episodes){
            item.seasons=[];var keys=Object.keys(detail.episodes).sort(function(x,y){return Number(x)-Number(y);});
            for(var si=0;si<keys.length;si++){
              var sn=Number(keys[si])||(si+1),src=detail.episodes[keys[si]]||[],eps=[];
              for(var ei=0;ei<src.length;ei++){var ep=src[ei]||{};eps.push({
                episode:ep.episode_num||(ei+1),title:ep.title||('Episódio '+(ei+1)),
                url:hypeStreamUrl('series',ep.id,ep.container_extension||'mp4'),locked:!ep.id
              });}
              item.seasons.push({season:sn,episodes:eps});
            }
          }
        }else{item._detailsLoaded=true;showToast('Algumas informações não estão disponíveis.',3000);}
        openModal(cat,itemId);
      });return;
    }

    if (!isShown($('modal'))) rememberFocus();

    var modal = $('modal');
    var body  = $('modal-body');

    setBackdrop(item.backdrop || getPoster(item, cat));

    var epList    = getEpList(item);
    var last      = cwLatestFor(itemId, cat);
    var resumeIdx = last ? (last.episodeIndex || 0) : -1;
    if (resumeIdx >= epList.length) resumeIdx = -1;

    var html = '';
    html += '<div class="modal-title">' + esc(item.title) + '</div>';
    html += '<div class="modal-badges">';
    html += '<span class="badge badge-type">' + esc(plainLabel(CAT_LABELS[cat] || cat)) + '</span>';
    if(item.year)html+='<span class="badge">Ano '+esc(item.year)+'</span>';
    if(item.rating)html+='<span class="badge badge-rating">Nota '+esc(item.rating)+'</span>';
    if(item.duration)html+='<span class="badge">'+esc(item.duration)+'</span>';
    if(item.country)html+='<span class="badge">'+esc(item.country)+'</span>';
    html += '</div>';
    var genres=metadataList(item.genres&&item.genres.length?item.genres:item.groups||[]);
    if(genres.length){html+='<div class="modal-genres">';for(var gi=0;gi<genres.length;gi++)html+='<span class="genre-tag">'+esc(genres[gi])+'</span>';html+='</div>';}
    if(item.tagline)html+='<p class="modal-tagline">'+esc(item.tagline)+'</p>';
    if(item.overview)html+='<p class="modal-overview">'+esc(item.overview)+'</p>';
    var facts=[];
    if(item.director)facts.push('<div><strong>Direção:</strong> '+esc(item.director)+'</div>');
    if(item.cast)facts.push('<div><strong>Elenco:</strong> '+esc(item.cast)+'</div>');
    if(facts.length)html+='<div class="modal-facts">'+facts.join('')+'</div>';

    html += '<button class="modal-play-btn" id="modal-play-btn">' +
              (resumeIdx >= 0 ? '▶ Continuar (Ep ' + (resumeIdx + 1) + ')' : '▶ Assistir') +
            '</button>';

    if (item.seasons && item.seasons.length) {
      html += renderSeasons(item, cat, resumeIdx);
    } else if (item.episodes && item.episodes.length) {
      html += '<div class="modal-section-title">Episódios</div>';
      var innerMain = '';
      for (var ei = 0; ei < item.episodes.length; ei++) {
        innerMain += renderEpItem(item.episodes[ei], item.episodes[ei].episode || (ei + 1), ei, itemId, cat, resumeIdx);
      }
      html += carouselHtml('ep-main', innerMain, 'block');
    }

    body.innerHTML = html;
    modal.style.display = 'block';
    modal.scrollTop = 0;
    syncHistory();

    $('modal-play-btn').onclick = function () {
      closeModal(false);
      playFirstEpisode(cat, itemId);
      syncHistory();
    };

    bindEpClicks(body, itemId, cat, item.title);
    bindCarousels(body);

    setTimeout(function () {
      // Deixa o episódio "atual" visível no carrossel
      var cur = body.querySelector('.ep-resume');
      if (cur && isVisible(cur)) {
        var list = cur.parentNode;
        list.scrollLeft += cur.getBoundingClientRect().left - list.getBoundingClientRect().left - 24;
      }
      updateAllCarousels(body);
      focusEl($('modal-play-btn'));
    }, 60);
  }

  function openTvModal(idx) {
    var canal = channels[idx];
    if (!canal) return;

    if (!isShown($('modal'))) rememberFocus();

    var modal = $('modal');
    var body  = $('modal-body');

    setBackdrop(getPoster(canal, 'tv'));

    var html = '';
    html += '<div class="modal-title">' + esc(canal.title || canal.name) + '</div>';
    html += '<div class="modal-badges"><span class="badge badge-type">📡 TV Ao Vivo</span>';
    if (canal.group) html += '<span class="badge">' + esc(canal.group) + '</span>';
    html += '</div>';
    html += '<button class="modal-play-btn" id="modal-play-btn">▶ Assistir ao Vivo</button>';

    var grupo = canal.group || 'TV';
    var same  = [];
    for (var i = 0; i < channels.length; i++) {
      if ((channels[i].group || 'TV') === grupo) same.push(channels[i]);
    }

    if (same.length > 1) {
      html += '<div class="modal-section-title">Canais — ' + esc(grupo) + '</div>';
      html += '<div class="ep-list canal-list">';
      for (var si = 0; si < same.length; si++) {
        var ch = same[si];
        html +=
          '<div class="canal-item" tabindex="0" data-tv-idx="' + ch._idx + '">' +
            '<img src="' + esc(getPoster(ch, 'tv')) + '" class="canal-logo" onerror="this.onerror=null;this.src=\'' + TV_POSTER + '\'">' +
            '<span class="canal-name">' + esc(ch.title || ch.name || 'Canal') + '</span>' +
            (ch._idx === idx ? '<span class="live-dot">● AO VIVO</span>' : '') +
          '</div>';
      }
      html += '</div>';
    }

    body.innerHTML = html;
    modal.style.display = 'block';
    modal.scrollTop = 0;
    syncHistory();

    $('modal-play-btn').onclick = function () {
      closeModal(false);
      playTvChannel(idx);
      syncHistory();
    };

    var canalItems = body.querySelectorAll('.canal-item');
    for (var ci = 0; ci < canalItems.length; ci++) {
      (function (el) {
        var tvIdx = parseInt(el.getAttribute('data-tv-idx'), 10);
        el.onclick = function () { closeModal(false); playTvChannel(tvIdx); syncHistory(); };
      })(canalItems[ci]);
    }

    setTimeout(function () {
      var atual = body.querySelector('.canal-item[data-tv-idx="' + idx + '"]');
      if (atual && isVisible(atual)) {
        var list = atual.parentNode;
        list.scrollTop += atual.getBoundingClientRect().top - list.getBoundingClientRect().top - 40;
      }
      focusEl($('modal-play-btn'));
    }, 60);
  }

  // restore=false: o modal fecha porque um vídeo vai abrir (o foco de retorno
  // continua guardado para quando o player fechar)
  function closeModal(restore) {
    $('modal').style.display = 'none';
    if (restore !== false) { syncHistory(); restoreFocusReturn(); }
  }

  // ─── EPISÓDIOS HTML ──────────────────────────────────────────────────────

  function renderSeasons(item, cat, resumeIdx) {
    var seasons = item.seasons.slice().sort(function (a, b) { return a.season - b.season; });
    var itemId  = item.id || item.title;

    // Abre a temporada do episódio "atual"; senão, a última
    var openIdx = seasons.length - 1;
    if (resumeIdx >= 0) {
      var acc = 0;
      for (var k = 0; k < seasons.length; k++) {
        var n = (seasons[k].episodes || []).length;
        if (resumeIdx < acc + n) { openIdx = k; break; }
        acc += n;
      }
    }

    var html   = '<div>';
    var offset = 0;

    for (var si = 0; si < seasons.length; si++) {
      var s      = seasons[si];
      var sNum   = s.season || (si + 1);
      var isOpen = si === openIdx;
      var colId  = 'season-' + sNum;
      var eps    = s.episodes || [];

      html +=
        '<div class="modal-section-title season-header" tabindex="0" data-toggle="' + colId + '">' +
          '<span class="season-label">🎬 Temporada ' + sNum + '</span>' +
          '<span class="season-count">' + eps.length + ' ep.</span>' +
          '<span class="season-chevron">' + (isOpen ? '▲' : '▼') + '</span>' +
        '</div>';

      var innerEps = '';
      for (var ei = 0; ei < eps.length; ei++) {
        innerEps += renderEpItem(eps[ei], eps[ei].episode || (ei + 1), offset + ei, itemId, cat, resumeIdx);
      }
      html += carouselHtml(colId, innerEps, isOpen ? 'block' : 'none');
      offset += eps.length;
    }

    html += '</div>';
    return html;
  }

  function renderEpItem(ep, num, globalIdx, itemId, cat, resumeIdx) {
    var locked  = ep.locked || !ep.url;
    var title   = ep.title || ('Episódio ' + num);
    var airdate = ep.air_date || ep.release_iso || '';

    if (locked) {
      return '<div class="ep-item locked">' +
        '<div class="ep-num">' + num + '</div>' +
        '<div class="ep-info">' +
          '<div class="ep-title">' + esc(title) + '</div>' +
          (airdate ? '<div class="ep-date">📅 ' + esc(airdate) + '</div>' : '<div class="ep-date">Em breve</div>') +
        '</div>' +
        '<span>🔒</span>' +
      '</div>';
    }

    var isResume = globalIdx === resumeIdx;

    return '<div class="ep-item' + (isResume ? ' ep-resume' : '') + '" tabindex="0" data-ep-url="' + esc(ep.url) +
      '" data-ep-title="' + esc(title) + '" data-ep-idx="' + globalIdx +
      '" data-item-id="' + esc(itemId) + '" data-cat="' + cat + '">' +
      '<div class="ep-num">' + num + '</div>' +
      '<div class="ep-info">' +
        '<div class="ep-title">' + esc(title) + '</div>' +
        (isResume ? '<div class="ep-date ep-resume-tag">▶ Continuar daqui</div>'
                  : (airdate ? '<div class="ep-date">' + esc(airdate) + '</div>' : '')) +
      '</div>' +
      '<span class="ep-play">▶</span>' +
    '</div>';
  }

  function bindEpClicks(container, itemId, cat, itemTitle) {
    var items = container.querySelectorAll('.ep-item:not(.locked)');
    for (var i = 0; i < items.length; i++) {
      (function (el) {
        el.onclick = function () {
          var url   = el.getAttribute('data-ep-url');
          var title = itemTitle + ' - ' + el.getAttribute('data-ep-title');
          var idx   = parseInt(el.getAttribute('data-ep-idx'), 10) || 0;
          closeModal(false);
          playVideo(url, title, el.getAttribute('data-item-id'), el.getAttribute('data-cat'), idx);
          syncHistory();
        };
      })(items[i]);
    }

    var headers = container.querySelectorAll('.season-header');
    for (var si = 0; si < headers.length; si++) {
      (function (h) {
        h.onclick = function () {
          var panel   = $(h.getAttribute('data-toggle'));
          var chevron = h.querySelector('.season-chevron');
          if (!panel) return;
          var open = panel.style.display !== 'none';
          panel.style.display = open ? 'none' : 'block';
          if (chevron) chevron.textContent = open ? '▼' : '▲';
          if (!open) updateCarousel(panel);
          ensureVisible(h);
        };
      })(headers[si]);
    }
  }

  // ─── PLAY ────────────────────────────────────────────────────────────────

  // Carrossel de episódios com setas laterais (uso com cursor/ponteiro).
  // As setas têm tabindex -1: o D-pad continua navegando só pelos episódios.
  function carouselHtml(id, inner, display) {
    return '<div class="ep-carousel" id="' + id + '" style="display:' + display + '">' +
      '<button class="ep-arrow ep-arrow-left" tabindex="-1" aria-label="Anteriores">&#8249;</button>' +
      '<div class="ep-list" id="' + id + '-list">' + inner + '</div>' +
      '<button class="ep-arrow ep-arrow-right" tabindex="-1" aria-label="Próximos">&#8250;</button>' +
    '</div>';
  }

  function updateCarousel(wrapper) {
    var list = wrapper && wrapper.querySelector('.ep-list');
    if (list && list._updateArrows) list._updateArrows();
  }

  function updateAllCarousels(root) {
    var all = root.querySelectorAll('.ep-carousel');
    for (var i = 0; i < all.length; i++) updateCarousel(all[i]);
  }

  function bindCarousels(root) {
    var wraps = root.querySelectorAll('.ep-carousel');
    for (var i = 0; i < wraps.length; i++) {
      (function (wrap) {
        var list  = wrap.querySelector('.ep-list');
        var left  = wrap.querySelector('.ep-arrow-left');
        var right = wrap.querySelector('.ep-arrow-right');

        function update() {
          if (!list.clientWidth) return; // temporada recolhida
          var max = list.scrollWidth - list.clientWidth;
          left.className  = 'ep-arrow ep-arrow-left'  + (list.scrollLeft <= 2 ? ' ep-arrow-off' : '');
          right.className = 'ep-arrow ep-arrow-right' + (list.scrollLeft >= max - 2 ? ' ep-arrow-off' : '');
        }
        function step(dir) { list.scrollLeft += dir * Math.max(200, list.clientWidth * 0.8); }

        list._updateArrows = update;
        // não deixa o clique roubar o foco do D-pad
        left.onmousedown = right.onmousedown = function (e) { e.preventDefault(); };
        left.onclick  = function (e) { e.stopPropagation(); step(-1); };
        right.onclick = function (e) { e.stopPropagation(); step(1); };
        list.addEventListener('scroll', update);
        setTimeout(update, 100);
      })(wraps[i]);
    }
  }

  function firstPlayableIndex(epList, from) {
    for (var i = from; i < epList.length; i++) if (isPlayable(epList[i])) return i;
    for (var j = 0; j < from && j < epList.length; j++) if (isPlayable(epList[j])) return j;
    return -1;
  }

  // "Assistir": retoma do progresso salvo (igual à versão web)
  function playFirstEpisode(cat, itemId) {
    var item = findItem(cat, itemId);
    if (!item) return;

    var epList = getEpList(item);
    if (epList.length) {
      var idx  = 0;
      var last = cwLatestFor(itemId, cat);
      if (last) {
        idx = last.episodeIndex || 0;
        var pct = last.duration ? last.currentTime / last.duration : 0;
        if (pct > 0.95 && idx + 1 < epList.length) idx++;
      }
      if (idx >= epList.length) idx = 0;
      idx = firstPlayableIndex(epList, idx);
      if (idx < 0) { showToast('Nenhum episódio disponível ainda'); return; }

      var ep = epList[idx];
      playVideo(ep.url, item.title + ' - ' + (ep.title || 'Ep ' + (idx + 1)), itemId, cat, idx);
    } else if (item.url) {
      playVideo(item.url, item.title, itemId, cat, 0);
    }
  }

  function playTvChannel(idx) {
    var canal = channels[idx];
    if (!canal) return;
    var url = (canal.episodes && canal.episodes[0]) ? canal.episodes[0].url : canal.url;
    if (!url) return;
    playVideo(url, canal.title || 'Canal ' + (idx + 1), 'tv_' + idx, 'tv', 0);
  }

  function channelStep(delta) {
    if (!channels.length) return;
    var cur = parseInt(String(playerItemId).replace('tv_', ''), 10);
    if (isNaN(cur)) cur = 0;
    playTvChannel((cur + delta + channels.length) % channels.length);
  }

  
function safePlay(video) {
  if (!video) return;

  try {
    var result = video.play();

    if (result && typeof result.then === 'function') {
      result.catch(function (error) {
        console.warn('[Tizen Player] Falha na reprodução:', error);
        if (window.PirataflixDiagnostic) {
          window.PirataflixDiagnostic.record('PLAY_REJECTED',
            (error && error.name ? error.name + ': ' : '') + (error && error.message ? error.message : 'sem detalhes'), true);
        }

        if (error && error.name === 'NotAllowedError') {
          showOsd('▶ Pressione OK para iniciar o vídeo');

          try {
            video.focus();
          } catch (e) {}
        } else {
          showOsd('⚠ Não foi possível iniciar o vídeo');
        }
      });
    }
  } catch (error) {
    console.warn('[Tizen Player] Erro:', error);
    if (window.PirataflixDiagnostic) {
      window.PirataflixDiagnostic.record('PLAY_THROW',
        (error && error.name ? error.name + ': ' : '') + (error && error.message ? error.message : 'sem detalhes'), true);
    }
    showOsd('⚠ Erro ao iniciar reprodução');
  }
}


  // Próximo episódio reproduzível (ou null)
  function nextEpisode() {
    if (playerCat === 'tv') return null;
    var item = findItem(playerCat, playerItemId);
    if (!item) return null;
    var epList = getEpList(item);
    var next   = epList[playerEpIdx + 1];
    if (!isPlayable(next)) return null;
    return {
      url:   next.url,
      title: item.title + ' - ' + (next.title || 'Ep ' + (playerEpIdx + 2))
    };
  }

  // Episódio anterior reproduzível (ou null)
  function previousEpisode() {
    if (playerCat === 'tv' || playerEpIdx < 1) return null;
    var item = findItem(playerCat, playerItemId);
    if (!item) return null;
    var epList = getEpList(item);
    var prev   = epList[playerEpIdx - 1];
    if (!isPlayable(prev)) return null;
    return {
      url:   prev.url,
      title: item.title + ' - ' + (prev.title || 'Ep ' + playerEpIdx)
    };
  }

  // Cria o botão "Anterior" ao lado do "Próximo" (sem precisar editar o tizen.html)
  function ensurePrevButton() {
    if ($('btn-prev-ep')) return;
    var next = $('btn-next-ep');
    if (!next || !next.parentNode) return;
    var prev = document.createElement('button');
    prev.id = 'btn-prev-ep';
    prev.style.display = 'none';
    prev.innerHTML = '◀ ANTERIOR';
    next.parentNode.insertBefore(prev, next);
  }

  function saveProgress() {
    var video = $('player');
    if (!playerUrl || playerEnded || playerCat === 'tv' || !video) return;
    if (isBloggerMode) return; // iframe não expõe duration/currentTime via JS (usa marcador)
    if (!video.duration || !isFinite(video.duration) || video.currentTime < 10) return;

    var item = findItem(playerCat, playerItemId);
    cwSave({
      videoId:      playerItemId + '_' + playerEpIdx,
      itemId:       playerItemId,
      category:     playerCat,
      episodeIndex: playerEpIdx,
      title:        playerTitle,
      seriesTitle:  String(playerTitle).split(' - ')[0],
      episode:      playerEpIdx + 1,
      currentTime:  video.currentTime,
      duration:     video.duration,
      url:          playerUrl,
      poster:       item ? getPoster(item, playerCat) : ''
    });
  }

  // Marcador do iframe: guarda só QUAL episódio estava sendo assistido
  function saveBloggerMarker(url, title, itemId, cat, epIdx) {
    if (cat === 'tv') return;
    var item = findItem(cat, itemId);
    cwSave({
      videoId:      itemId + '_' + epIdx,
      itemId:       itemId,
      category:     cat,
      episodeIndex: epIdx,
      title:        title,
      seriesTitle:  String(title).split(' - ')[0],
      episode:      epIdx + 1,
      currentTime:  0,
      duration:     0,
      marker:       true,
      url:          url,
      poster:       item ? getPoster(item, cat) : ''
    });
  }

  // URL de página do Blogger (blogger.com/video.g) ou link do googlevideo.
  // A página do video.g não toca em <video src=""> (403) — precisa ser lida
  // para extrair o link direto, ou aberta em iframe.
  function isBloggerUrl(url) {
    return !!url && (url.indexOf('blogger.com/video.g') !== -1 || url.indexOf('googlevideo.com') !== -1);
  }

  // Players de terceiros que só funcionam como página (iframe)
  function isEmbedPage(url) {
    return !!url && (/redecanais[^\/]*\/player\d*\//i.test(url) || /\/server\.php/i.test(url));
  }

  // Primeiro tenta resolver na própria TV. Se CORS/rede falhar, consulta o backend.
  // URLs googlevideo podem ser vinculadas ao IP do servidor e serão validadas pelo player;
  // se a reprodução direta falhar, o evento de erro retorna ao iframe original.
  var USE_SERVER_PROXY = true;
  var BLOGGER_PROXY    = 'https://pirataflix-seven.vercel.app/api/blogger';
  var BLOGGER_BL       = 'boq_bloggeruiserver_20261007.02_p0'; // usado se a página não informar

  // Alguns servidores de MP4 recusam requisições com Referer de outro site
  // (o player original deles envia sem Referer). Para esses hosts, desliga o Referer
  // enquanto o vídeo toca; a política volta ao normal ao fechar o player.
  var NO_REFERRER_HOSTS = ['vdkix.com'];

  function needsNoReferrer(url) {
    for (var i = 0; i < NO_REFERRER_HOSTS.length; i++) {
      if (url.indexOf(NO_REFERRER_HOSTS[i]) !== -1) return true;
    }
    return false;
  }

  function setReferrerPolicy(policy) {
    var m = document.querySelector('meta[name="referrer"]');
    if (!policy) { if (m && m.parentNode) m.parentNode.removeChild(m); return; }
    if (!m) {
      m = document.createElement('meta');
      m.setAttribute('name', 'referrer');
      document.head.appendChild(m);
    }
    m.setAttribute('content', policy);
  }

  // Desfaz o escape de JSON dentro de JSON (qualquer nível de barras)
  function unescapeDeep(t) {
    return t.replace(/\\+u0026/gi, '&').replace(/\\+u003d/gi, '=')
            .replace(/\\+\//g, '/').replace(/\\+"/g, '"');
  }

  // Escolhe o melhor link do googlevideo no texto: itag 22 (720p) > 18 (360p) > outros
  function pickGoogleVideo(txt) {
    var urls = txt.match(/https?:\/\/[^"'\\\s<>\]]+googlevideo\.com\/videoplayback[^"'\\\s<>\]]*/g) || [];
    var best = null, bestScore = -1;
    for (var i = 0; i < urls.length; i++) {
      var m = /[?&]itag=(\d+)/.exec(urls[i]);
      var itag = m ? parseInt(m[1], 10) : 0;
      if (!itag) continue; // ignora o link SABR (sem itag), que não toca em <video>
      var score = itag === 22 ? 100 : (itag === 18 ? 50 : 10);
      if (score > bestScore) { bestScore = score; best = urls[i]; }
    }
    return best;
  }

  function bloggerToken(url) {
    var m = /[?&]token=([^&#]+)/.exec(url);
    if (!m) return '';
    // O token pode chegar percent-encoded no catálogo; o RPC espera o valor decodificado.
    try { return decodeURIComponent(m[1].replace(/\+/g, '%20')); }
    catch (e) { return m[1]; }
  }

  function clearNativeStartTimer() {
    if (nativeStartTimer) { clearTimeout(nativeStartTimer); nativeStartTimer = null; }
  }

  // Devolve o link direto do mp4 (ou null), chamando o mesmo RPC (WcwnYd) que o
  // player do Blogger usa. Em app Tizen empacotado, <access origin="*"> libera o CORS.
  function resolveBlogger(url, cb) {
    if (url.indexOf('googlevideo.com') !== -1) { cb(url, {}); return; }
    var tok  = resolveTok;
    var done = false;
    function finish(link, info) {
      if (done || tok !== resolveTok) return;
      done = true;
      // ambiente: de onde o app está rodando (decide se o CORS é liberado)
      try { info.env = location.protocol + '//' + (location.host || 'local') + (window.tizen ? ' tizen' : ' web'); } catch (e0) {}
      try { console.log('[Blogger resolve]', JSON.stringify(info), link ? 'ok' : 'sem link'); } catch (e) {}
      cb(link, info);
    }

    var token = bloggerToken(url);
    if (!token) { finish(null, { via: 'rpc', err: 'sem token na URL' }); return; }

    function viaServer(prev) {
      if (!USE_SERVER_PROXY) { finish(null, prev); return; }
      var x = new XMLHttpRequest();
      x.open('GET', BLOGGER_PROXY + '?src=' + encodeURIComponent(url), true);
      x.timeout = 15000;
      x.onreadystatechange = function () {
        if (x.readyState !== 4 || x.status === 0) return;
        var link = null;
        try { if (x.status === 200) link = JSON.parse(x.responseText).url || null; } catch (e) {}
        finish(link, { via: 'servidor', status: x.status, direto: prev });
      };
      x.onerror = x.ontimeout = function () { finish(null, { via: 'servidor', err: 'rede', direto: prev }); };
      x.send();
    }

    function callRpc(bl, sid) {
      var qs = 'rpcids=WcwnYd&source-path=' + encodeURIComponent('/video.g') +
               (sid ? '&f.sid=' + encodeURIComponent(sid) : '') +
               '&bl=' + encodeURIComponent(bl || BLOGGER_BL) +
               '&hl=pt-BR&_reqid=' + (10000 + Math.floor(Math.random() * 89999)) + '&rt=c';
      var body = 'f.req=' + encodeURIComponent(JSON.stringify(
                   [[['WcwnYd', JSON.stringify([token, '', 0]), null, 'generic']]])) + '&';

      var x = new XMLHttpRequest();
      x.open('POST', 'https://www.blogger.com/_/BloggerVideoPlayerUi/data/batchexecute?' + qs, true);
      x.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8');
      x.timeout = 12000;
      x.onreadystatechange = function () {
        if (x.readyState !== 4 || x.status === 0) return; // 0 → onerror/ontimeout
        var link = null;
        if (x.status === 200) link = pickGoogleVideo(unescapeDeep(x.responseText));
        var info = { via: 'rpc', status: x.status, len: (x.responseText || '').length, bl: !!bl };
        if (link) finish(link, info); else viaServer(info);
      };
      var failed = false;
      x.onerror   = function () { if (failed || done) return; failed = true; viaServer({ via: 'rpc', err: 'rede/CORS' }); };
      x.ontimeout = function () { if (failed || done) return; failed = true; viaServer({ via: 'rpc', err: 'timeout' }); };
      x.send(body);
    }

    // 1) a página traz a versão atual (bl) e o f.sid; se não der, usa o padrão
    var g = new XMLHttpRequest();
    g.open('GET', url, true);
    g.timeout = 8000;
    var started = false;
    function go(html) {
      if (started) return;
      started = true;
      var bl  = (/"cfb2h":"([^"]+)"/.exec(html || '') || [])[1] || '';
      var sid = (/"FdrFJe":"([^"]+)"/.exec(html || '') || [])[1] || '';
      callRpc(bl, sid);
    }
    g.onreadystatechange = function () { if (g.readyState === 4 && g.status !== 0) go(g.status === 200 ? g.responseText : ''); };
    g.onerror = g.ontimeout = function () { go(''); };
    g.send();
  }

  // Pede autoplay ao embed do Blogger (parâmetro extra; ignorado se não suportado)
  function withBloggerAutoplay(url) {
    if (!url || url.indexOf('blogger.com/video.g') === -1 || /[?&]autoplay=/.test(url)) return url;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + 'autoplay=1';
  }

  // Tenta reconhecer uma mensagem de "vídeo terminou" vinda do iframe.
  // O formato real do embed não é documentado: veja o console ([Blogger msg]).
  function isBloggerEnded(d) {
    try {
      if (typeof d === 'string') {
        try { d = JSON.parse(d); } catch (e0) { return /ended/i.test(d); }
      }
      if (!d || typeof d !== 'object') return false;
      if (d.event === 'ended' || d.type === 'ended' || d.state === 'ended' || d.event === 'video-ended') return true;
      if (d.event === 'onStateChange' && (d.info === 0 || d.data === 0)) return true;
      if (d.info && d.info.playerState === 0) return true;
    } catch (e1) {}
    return false;
  }

  function setBloggerControls(hidden) {
    for (var i = 0; i < BLOGGER_HIDDEN_IDS.length; i++) {
      var el = $(BLOGGER_HIDDEN_IDS[i]);
      if (el) el.style.display = hidden ? 'none' : '';
    }
  }

  // Toca a página em um iframe (plano B do Blogger e players de terceiros)
  function playBloggerVideo(url) {
    var container = $('player-video-container');
    var video     = $('player');
    if (video) video.style.display = 'none';

    var iframe = document.createElement('iframe');
    iframe.id = 'tizen-blogger-iframe';
    iframe.src = withBloggerAutoplay(url);
    iframe.style.cssText = 'width:100%;height:100%;border:none;background:#000;display:block;';
    iframe.setAttribute('tabindex', '-1'); // não deixa o iframe roubar o teclado/D-pad
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    // Players de terceiros: sem allow-top-navigation, o script deles não consegue
    // redirecionar o app inteiro (ex.: anti-DevTools do Redecanais)
    if (isEmbedPage(url)) {
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-forms');
    }
    container.appendChild(iframe);

    bloggerIframe = iframe;
    isBloggerMode = true;

    // Auto-next: se o embed avisar que terminou, passa para o próximo episódio
    var token = playerUrl;
    var fired = false;
    bloggerMsgHandler = function (ev) {
      if (!bloggerIframe || ev.source !== bloggerIframe.contentWindow) return;
      try { console.log('[Blogger msg]', ev.origin, ev.data); } catch (e0) {}
      if (fired || !isBloggerEnded(ev.data) || playerUrl !== token) return;
      if (!nextEpisode()) return;
      fired = true;
      showOsd('⏭ Próximo episódio...');
      setTimeout(function () {
        if (playerUrl !== token) return;
        var nxt = nextEpisode();
        if (nxt) playVideo(nxt.url, nxt.title, playerItemId, playerCat, playerEpIdx + 1);
      }, 1500);
    };
    window.addEventListener('message', bloggerMsgHandler);

    // Sem timeupdate/duration/seek/play-pause no embed: esconde o que depende disso
    setBloggerControls(true);

    // Devolve o foco ao documento para o Voltar/D-pad continuarem chegando
    setTimeout(function () {
      try { iframe.blur(); } catch (e) {}
      try { window.focus(); } catch (e2) {}
    }, 100);
  }

  // Destrói o iframe (se existir) e restaura os controles normais
  function destroyBloggerIframe() {
    if (bloggerMsgHandler) {
      window.removeEventListener('message', bloggerMsgHandler);
      bloggerMsgHandler = null;
    }
    if (bloggerIframe) {
      bloggerIframe.src = 'about:blank';
      if (bloggerIframe.parentNode) bloggerIframe.parentNode.removeChild(bloggerIframe);
      bloggerIframe = null;
    }
    isBloggerMode = false;

    var video = $('player');
    if (video) video.style.display = '';
    setBloggerControls(false);
  }

  // mode (interno): 'direct' = url já é o link extraído; 'iframe' = força iframe
  // orig (interno): URL original do Blogger, usada como plano B se o direto falhar
  function playVideo(url, title, itemId, cat, epIdx, mode, orig) {
    if (!url) { showToast('Vídeo indisponível'); return; }
    clearNativeStartTimer();

    if (!mode) {
      resolveTok++; // cancela qualquer resolução anterior ainda em andamento

      if (isBloggerUrl(url)) {
        // Interrompe o player anterior enquanto o novo link é resolvido.
        saveProgress();
        destroyHls();
        destroyBloggerIframe();
        if (progressInterval) { clearInterval(progressInterval); progressInterval = null; }
        playerUrl = '';
        $('player-wrap').style.display = 'block';
        $('player-title').textContent = title || 'Carregando vídeo...';
        showToast('⏳ Carregando vídeo...');
        var tok = resolveTok;
        resolveBlogger(url, function (direct, info) {
          if (tok !== resolveTok) return; // usuário trocou de vídeo / fechou
          if (direct) {
            showToast('Abrindo no player nativo...', 2000);
            playVideo(direct, title, itemId, cat, epIdx, 'direct', url);
          } else {
            var why = !info ? '?' : (info.err ? info.err
                    : ('HTTP ' + info.status + (info.len ? ', ' + info.len + ' bytes sem link' : '')));
            if (info && info.direto) why = (info.direto.err || ('HTTP ' + info.direto.status)) + ' | servidor: ' + (info.err || ('HTTP ' + info.status));
            if (info && info.env) why += ' [' + info.env + ']';
            showToast('Não foi possível extrair o vídeo (' + why + '). Abrindo player alternativo...', 7000);
            playVideo(url, title, itemId, cat, epIdx, 'iframe');
          }
        });
        return;
      }
      if (isEmbedPage(url)) mode = 'iframe';
    }

    // Guarda o progresso do vídeo anterior (troca de episódio/canal)
    saveProgress();

    playerUrl    = url;
    playerTitle  = title;
    playerItemId = itemId;
    playerCat    = cat;
    playerEpIdx  = epIdx || 0;
    playerEnded  = false;
    playerMode   = mode || '';
    playerOrig   = (mode === 'direct') ? (orig || '') : '';
    if (cat !== 'tv') {
      var historyItem = findItem(cat, itemId);
      historySave({
        itemId: String(itemId), category: cat, episodeIndex: playerEpIdx,
        title: title || '', seriesTitle: historyItem ? historyItem.title : String(title || '').split(' - ')[0],
        url: url, poster: historyItem ? getPoster(historyItem, cat) : '',
        marker: true
      });
    }

    var wrap  = $('player-wrap');
    var video = $('player');
    // Metadados estruturados para os serviços de mídia do Pirataflix.
    if (cat !== 'tv' && video) {
      var pfItem = findItem(cat, itemId);
      var pfSeries = cat === 'series' || cat === 'novelas' || cat === 'animes';
      var pfSeason = '', pfEpisode = '';
      if (pfSeries && pfItem) {
        if (pfItem.seasons && pfItem.seasons.length) {
          var pfSeasons = pfItem.seasons.slice().sort(function (x, y) { return Number(x.season || 0) - Number(y.season || 0); });
          var pfOffset = 0;
          for (var psi = 0; psi < pfSeasons.length; psi++) {
            var pfEps = pfSeasons[psi].episodes || [];
            if (playerEpIdx >= pfOffset && playerEpIdx < pfOffset + pfEps.length) {
              pfSeason = pfSeasons[psi].season || (psi + 1);
              var pfEp = pfEps[playerEpIdx - pfOffset] || {};
              pfEpisode = pfEp.episode || pfEp.episode_num || (playerEpIdx - pfOffset + 1);
              break;
            }
            pfOffset += pfEps.length;
          }
        } else {
          pfSeason = 1;
          pfEpisode = playerEpIdx + 1;
        }
      }
      video.setAttribute('data-pf-kind', pfSeries ? 'series' : 'movie');
      video.setAttribute('data-pf-name', (pfItem && pfItem.title) || String(title || '').split(' - ')[0]);
      video.setAttribute('data-pf-year', pfItem ? (pfItem.year || pfItem.releaseDate || '') : '');
      video.setAttribute('data-pf-season', pfSeason);
      video.setAttribute('data-pf-episode', pfEpisode);
    } else if (video) {
      video.setAttribute('data-pf-kind', 'live');
      video.removeAttribute('data-pf-name');
      video.removeAttribute('data-pf-year');
      video.removeAttribute('data-pf-season');
      video.removeAttribute('data-pf-episode');
    }
    $('player-title').textContent = (title || '') + (mode === 'direct' ? '  [direto]' : (mode === 'iframe' ? '  [embutido]' : ''));

    destroyHls();
    destroyBloggerIframe();
    if (progressInterval) { clearInterval(progressInterval); progressInterval = null; }
    wrap.style.display = 'block';
    setReferrerPolicy(needsNoReferrer(url) ? 'no-referrer' : '');

    if (mode === 'iframe') {
      playBloggerVideo(url);
      saveBloggerMarker(url, title, itemId, cat, playerEpIdx);
    } else {
      var isHls = url.indexOf('.m3u8') !== -1;
      var nativeHls = isHls && video.canPlayType &&
        (video.canPlayType('application/vnd.apple.mpegurl') || video.canPlayType('application/x-mpegURL'));

      // Em Samsung/Tizen, preferir o decodificador nativo quando disponível.
      if (isHls && !nativeHls && typeof Hls !== 'undefined' && Hls.isSupported()) {
        hlsRecoveryCount = 0;
        var activeHls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          backBufferLength: 15,
          maxBufferLength: 20,
          maxMaxBufferLength: 30,
          maxBufferSize: 30 * 1000 * 1000
        });
        hlsInstance = activeHls;
        activeHls.loadSource(url);
        activeHls.attachMedia(video);
        window.__pfHls = activeHls;
        activeHls.on(Hls.Events.MANIFEST_PARSED, function () {
          if (hlsInstance === activeHls) { safePlay(video); if (window.PirataflixRefreshMediaTracks) window.PirataflixRefreshMediaTracks(); }
        });
        activeHls.on(Hls.Events.ERROR, function (ev, data) {
          if (hlsInstance !== activeHls || !data || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && hlsRecoveryCount < 3) {
            hlsRecoveryCount++;
            setTimeout(function () {
              if (hlsInstance === activeHls) activeHls.startLoad();
            }, hlsRecoveryCount * 800);
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && hlsRecoveryCount < 5) {
            hlsRecoveryCount++;
            activeHls.recoverMediaError();
          } else {
            activeHls.destroy();
            if (hlsInstance === activeHls) hlsInstance = null;
            showOsd('⚠ Falha no HLS. Verifique a conexão.');
          }
        });
      } else {
        video.src = url;
        // load() força o WebKit/Tizen a iniciar uma nova seleção de fonte após trocar de vídeo.
        try { video.load(); } catch (loadError) {}
        safePlay(video);

        // GoogleVideo pode ficar pendente sem disparar 'error' (ex.: URL assinada/IP inválido).
        // Não deixar a TV presa no player nativo indefinidamente: após 18s sem metadata,
        // usar o Blogger original como último fallback. Se começar a tocar, 'playing' cancela.
        if (mode === 'direct' && playerOrig) {
          var fallbackUrl = playerOrig;
          var attemptUrl = url;
          nativeStartTimer = setTimeout(function () {
            nativeStartTimer = null;
            if (playerMode !== 'direct' || isBloggerMode || playerUrl !== attemptUrl || !playerOrig) return;
            if (video.readyState >= 1) return; // metadata chegou: não confundir autoplay bloqueado com falha de rede
            playerOrig = '';
            showOsd('↻ Link direto demorou. Abrindo alternativa...');
            playVideo(fallbackUrl, playerTitle, playerItemId, playerCat, playerEpIdx, 'iframe');
          }, 18000);
        }
      }

      // Restaurar progresso (só VOD). Duas tentativas: a Samsung costuma
      // ignorar o primeiro seek feito em loadedmetadata.
      if (cat !== 'tv') {
        var saved = cwGet(itemId + '_' + epIdx);
        if (saved && !saved.marker && saved.currentTime > 5) {
          var applied = false;
          var restorer = function () {
            if (!video.duration || !isFinite(video.duration) ||
                saved.currentTime >= video.duration - 2) {
              return;
            }
            if (!applied || Math.abs(video.currentTime - saved.currentTime) > 3) {
              applied = true;
              video.currentTime = saved.currentTime;
              var m = Math.floor(saved.currentTime / 60);
              var s = Math.floor(saved.currentTime % 60);
              showOsd('⏯ Retomando ' + m + ':' + (s < 10 ? '0' + s : s));
            } else {
              video.removeEventListener('loadedmetadata', restorer);
              video.removeEventListener('playing', restorer);
            }
          };
          video.addEventListener('loadedmetadata', restorer);
          video.addEventListener('playing', restorer);
        }
      }

      video.focus();
    }

    // Botão "Próximo" (funciona tanto para vídeo normal quanto iframe)
    var nextBtn = $('btn-next-ep');
    var nxt     = nextEpisode();
    if (nxt) {
      nextBtn.style.display = 'inline-block';
      nextBtn.onclick = function () {
        playVideo(nxt.url, nxt.title, playerItemId, playerCat, playerEpIdx + 1);
      };
    } else {
      nextBtn.style.display = 'none';
      nextBtn.onclick = null;
    }

    // Botão "Anterior"
    var prevBtn = $('btn-prev-ep');
    if (prevBtn) {
      var prv = previousEpisode();
      if (prv) {
        prevBtn.style.display = 'inline-block';
        prevBtn.onclick = function () {
          playVideo(prv.url, prv.title, playerItemId, playerCat, playerEpIdx - 1);
        };
      } else {
        prevBtn.style.display = 'none';
        prevBtn.onclick = null;
      }
    }

    // Progresso periódico (sem efeito no modo iframe — ver saveProgress)
    progressInterval = setInterval(saveProgress, 5000);

    seekStreak = 0;
    showControls();
    syncHistory();
  }

  function destroyHls() {
    clearNativeStartTimer();
    hlsRecoveryCount = 0;
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (hlsDestroyError) {}
      hlsInstance = null;
    }
    window.__pfHls = null;
    var video = $('player');
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (progressInterval) { clearInterval(progressInterval); progressInterval = null; }
  }

  function closePlayer(restore) {
    clearNativeStartTimer();
    resolveTok++; // cancela resolução do Blogger em andamento
    saveProgress();
    destroyHls();
    destroyBloggerIframe();
    playerUrl = '';
    playerMode = '';
    playerOrig = '';
    setReferrerPolicy('');
    if (controlsTimer) { clearTimeout(controlsTimer); controlsTimer = null; }
    if (progressInterval) { clearInterval(progressInterval); progressInterval = null; }
    $('player-controls').className = '';
    $('player-wrap').style.display = 'none';

    refreshContinueWatching();
    if (restore !== false) { syncHistory(); restoreFocusReturn(); }
  }

  // ─── CONTROLES DO PLAYER ─────────────────────────────────────────────────

  function playerBarHas(el) {
    var bar = $('player-bar');
    var mediaActions = $('pf-media-actions');
    return !!el && ((!!bar && bar.contains(el)) || (!!mediaActions && mediaActions.contains(el)));
  }

  function showControls() {
    var ctrl = $('player-controls');
    ctrl.className = 'visible';
    if (controlsTimer) clearTimeout(controlsTimer);
    controlsTimer = setTimeout(function () {
      var v = $('player');
      // No modo iframe o <video> está sem src (paused é sempre true),
      // então o iframe conta como "tocando".
      var playing = isBloggerMode || (v && !v.paused);
      if (!playing) return;
      ctrl.className = '';
      // Barra escondida = foco fora dela (senão as setas continuariam presas nos botões)
      var a = document.activeElement;
      if (playerBarHas(a)) { try { a.blur(); } catch (e) {} }
    }, 3500);
  }

  function showOsd(text) {
    var wrap = $('player-wrap');
    if (!wrap) return;
    var old = wrap.querySelector('.osd-msg');
    if (old) old.parentNode.removeChild(old);
    var msg = document.createElement('div');
    msg.className = 'osd-msg';
    msg.textContent = text;
    wrap.appendChild(msg);
    setTimeout(function () {
      if (msg.parentNode) msg.parentNode.removeChild(msg);
    }, 1200);
  }

  function togglePlay() {
    if (isBloggerMode) return; // sem controle de play/pause via JS no embed
    var video = $('player');
    if (video.paused) safePlay(video); else video.pause();
  }

  function seekBy(sec) {
    if (isBloggerMode) {
      // O embed não aceita comandos de seek vindos de fora
      showOsd('⏱ Avanço indisponível neste vídeo');
      return;
    }
    var video = $('player');
    if (!video.duration || !isFinite(video.duration)) { showOsd('📡 Ao vivo'); return; }
    video.currentTime = Math.max(0, Math.min(video.duration - 1, video.currentTime + sec));
    showOsd((sec > 0 ? '⏩ +' : '⏪ -') + Math.abs(sec) + 's');
  }

  // Seek progressivo: 10s → 30s → 60s se o botão for repetido rápido
  function seekAccel(sign) {
    var now = Date.now();
    seekStreak = (now - lastSeekAt < 700) ? seekStreak + 1 : 0;
    lastSeekAt = now;
    var step = seekStreak < 3 ? 10 : (seekStreak < 8 ? 30 : 60);
    seekBy(sign * step);
  }

  function bindPlayer() {
    var video     = $('player');
    var wrap      = $('player-wrap');
    var progWrap  = $('progress-wrap');
    var progFill  = $('progress-fill');
    var timeLabel = $('time-label');
    var btnPlay   = $('btn-play');

    video.addEventListener('timeupdate', function () {
      if (!video.duration || !isFinite(video.duration)) {
        timeLabel.textContent = (playerCat === 'tv') ? '🔴 AO VIVO' : '0:00 / 0:00';
        progFill.style.width = (playerCat === 'tv') ? '100%' : '0%';
        return;
      }
      progFill.style.width = ((video.currentTime / video.duration) * 100) + '%';
      timeLabel.textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration);
    });

    video.addEventListener('play',  function () { btnPlay.innerHTML = '⏸'; });
    video.addEventListener('playing', function () {
      clearNativeStartTimer();
      if (playerMode === 'direct') {
        // A partir daqui o link direto já provou que toca; não voltar ao iframe por erro tardio.
        playerOrig = '';
        showOsd('▶ Reprodução iniciada');
      }
    });
    video.addEventListener('pause', function () {
      btnPlay.innerHTML = '▶';
      if (!isBloggerMode) { saveProgress(); showControls(); }
    });

    video.addEventListener('error', function () {
      if (!isShown(wrap) || !playerUrl || isBloggerMode) return;
      clearNativeStartTimer();

      // Link direto do Blogger falhou (expirou / 403): volta para o iframe
      if (playerMode === 'direct' && playerOrig) {
        var o = playerOrig;
        playerOrig = '';
        showOsd('↻ Tentando player alternativo...');
        playVideo(o, playerTitle, playerItemId, playerCat, playerEpIdx, 'iframe');
        return;
      }
      showOsd('⚠ Erro ao reproduzir' + (video.error ? ' (código ' + video.error.code + ')' : ''));
    });

    video.addEventListener('ended', function () {
      if (playerCat === 'tv') { closePlayer(true); return; }
      cwRemoveSeries(playerItemId, playerCat);
      playerEnded = true;
      var nxt = nextEpisode();
      if (nxt) {
        playVideo(nxt.url, nxt.title, playerItemId, playerCat, playerEpIdx + 1);
        return;
      }
      closePlayer(true);
    });

    // Botões (mouse / ponteiro do controle)
    btnPlay.onclick = togglePlay;
    $('btn-back').onclick = function () { seekBy(-10); };
    $('btn-fwd').onclick  = function () { seekBy(10); };
    $('btn-close-player').onclick = function () { closePlayer(true); };

    $('btn-fs').onclick = function () {
      var activeFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
      var exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      var requestFn = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
      try {
        var result;
        if (activeFullscreen) {
          if (exitFn) result = exitFn.call(document);
        } else if (requestFn) {
          result = requestFn.call(wrap);
        }
        if (result && typeof result.then === 'function') {
          result.then(function () {}, function () {
            showToast('Tela cheia não disponível neste navegador. A reprodução continuará normalmente.', 3000);
          });
        }
      } catch (fullscreenError) {
        showToast('Tela cheia não disponível neste navegador. A reprodução continuará normalmente.', 3000);
      }
    };

    progWrap.onclick = function (e) {
      if (isBloggerMode) return;
      var rect = progWrap.getBoundingClientRect();
      var pct  = (e.clientX - rect.left) / rect.width;
      if (video.duration && isFinite(video.duration)) video.currentTime = pct * video.duration;
    };

    wrap.addEventListener('mousemove', showControls);
    wrap.addEventListener('touchstart', showControls, true);
    video.onclick = function () { showControls(); togglePlay(); };

    var touchX = 0;
    wrap.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, true);
    wrap.addEventListener('touchend', function (e) {
      var dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 60 && !isBloggerMode) seekBy(dx > 0 ? -10 : 10);
    }, true);
  }

  // ─── BUSCA ───────────────────────────────────────────────────────────────

  function bindSearch() {
    var input = $('search-input');
    if (!input) return;
    // 'input' (e não 'keyup'): as setas usadas para sair do campo não
    // disparam nova busca nem recriam os cards.
    input.addEventListener('input', function () {
      if (searchTimer) clearTimeout(searchTimer);
      var q = input.value;
      searchTimer = setTimeout(function () { doSearch(q); }, 300);
    });
  }

  function doSearch(query) {
    query=(query||'').replace(/^\s+|\s+$/g,'');
    if(query.length<2){if(searchActive)restoreCurrentPage();return;}
    if(hypeMode){doHypeSearch(query);return;}
    var q=normalizeStr(query),allCats=CATS.concat(['tv']),results=[];
    for(var ci=0;ci<allCats.length;ci++){var cat=allCats[ci],items=vodData[cat]||[];
      for(var i=0;i<items.length;i++)if(normalizeStr(items[i].title||'').indexOf(q)!==-1)results.push({item:items[i],cat:cat});}
    renderSearchResults(query,results);
  }
  var searchRequestToken=0;
  function doHypeSearch(query){
    var token=++searchRequestToken;searchActive=true;$('subcategory-wrap').style.display='none';
    $('catalog').innerHTML='';$('loading').style.display='block';$('loading').textContent='Buscando em todo o catálogo...';$('no-results').style.display='none';
    ajax(hypeUrl('search',{q:query}),function(err,data){
      if(token!==searchRequestToken)return;$('loading').style.display='none';
      if(err||!data||data.error){renderSearchResults(query,[]);showToast('Não foi possível concluir a busca completa.',4000);return;}
      var results=[],raw=data.results||[];
      for(var i=0;i<raw.length;i++){
        var cat=raw[i].type||'filmes',item;
        if(cat==='tv'){item=mapHypeItems('tv',[raw[i].item],'TV Ao Vivo')[0];if(item){item._idx=channels.length;channels.push(item);vodData.tv=channels;}}
        else{
          if(cat!=='series')cat='filmes';item=mapHypeItems(cat,[raw[i].item],cat==='series'?'Séries':'Filmes')[0];
          if(item){var list=vodData[cat]||(vodData[cat]=[]),found=false;for(var j=0;j<list.length;j++)if(list[j].id===item.id){item=list[j];found=true;break;}if(!found)list.push(item);}
        }
        if(item)results.push({item:item,cat:cat});
      }
      renderSearchResults(query,results);
    });
  }
  function renderSearchResults(query,results){
    searchActive=true;var catalog=$('catalog'),noRes=$('no-results');catalog.innerHTML='';
    noRes.style.display=results.length?'none':'block';noRes.textContent='Nenhum resultado encontrado.';
    if(!results.length)return;
    addSectionTitle(catalog,results.length+' resultado(s) para "'+query+'"');
    catalog.appendChild(makeRow(results,function(r){return r.cat==='tv'?makeTvCard(r.item):makeCard(r.item,r.cat);}));
  }
  function restoreCurrentPage(){
    if (currentCat === 'favorites') { renderFavorites(); return; }
    if (currentCat === 'history') { renderHistory(); return; }
    if(hypeMode){if(currentCat==='home')loadHypeHome();else loadHypeCategory(currentCat);}
    else if(currentCat==='home')renderHome(localTop10());else renderCatalog(currentCat);
  }

  // ─── NAV / MODAL BIND ────────────────────────────────────────────────────

  function bindNav() {
    var links = document.querySelectorAll('.nav-link');
    for (var i = 0; i < links.length; i++) {
      (function (link) {
        link.onclick = function () {
          $('search-input').value='';
          activeGenreFilter = ''; activeYearFilter = '';
          var cat=link.getAttribute('data-cat');
          if(cat==='home'){if(hypeMode)loadHypeHome();else renderHome(localTop10());}
          else if(hypeMode)loadHypeCategory(cat);else renderCatalog(cat);
          window.scrollTo(0,0);link.focus();
        };
      })(links[i]);
    }
  }

  function bindHomeLink(){
    var logo=$('home-link');if(!logo)return;
    logo.onclick=function(){$('search-input').value='';if(hypeMode)loadHypeHome();else renderHome(localTop10());window.scrollTo(0,0);focusEl(logo);};
  }
  function bindModal() {
    var modal = $('modal');
    $('modal-close').onclick = function () { closeModal(true); };
    modal.onclick = function (e) { if (e.target === modal) closeModal(true); };
  }

  // ─── FOCO: RETORNO ───────────────────────────────────────────────────────

  function rememberFocus() {
    var a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement) {
      focusReturn = { el: a, key: a.getAttribute('data-key') };
    }
  }

  function restoreFocusReturn() {
    var fr = focusReturn;
    focusReturn = null;
    setTimeout(function () {
      var target = null;
      if (fr) {
        if (fr.el && document.body.contains(fr.el) && isVisible(fr.el)) {
          target = fr.el;
        } else if (fr.key) {
          target = document.querySelector('[data-key="' + fr.key + '"]');
          // card de "Continuar" que sumiu → cai no card do catálogo
          if (!target && fr.key.indexOf('w:') === 0) {
            target = document.querySelector('[data-key="c:' + fr.key.slice(2) + '"]');
          }
        }
      }
      if (!target) {
        var list = getFocusables('main');
        target = activeNavLink() || list[0];
      }
      focusEl(target);
    }, 50);
  }

  // ─── FOCO: NAVEGAÇÃO ESPACIAL ────────────────────────────────────────────

  var SELECTORS = {
    main:   '#home-link, .nav-link, #subcategory-button, .subcategory-option, #search-input, #profile-button, .profile-menu-item, #catalog-filters select, .favorite-toggle, .cw-remove, .card',
    modal:  '.modal-close-btn, .modal-play-btn, .season-header, .ep-item:not(.locked), .canal-item',
    player: '#btn-play, #btn-back, #btn-fwd, #btn-fs, #btn-prev-ep, #btn-next-ep, #btn-close-player, #pf-skip-button, #pf-subtitle-button, #pf-diagnostics-button, #pf-subtitle-select, #pf-audio-button, #pf-audio-select'
  };

  function getScope() {
    if (isShown($('player-wrap'))) return 'player';
    if (isShown($('modal')))       return 'modal';
    return 'main';
  }

  // Só entra na navegação o que está realmente visível (temporadas
  // recolhidas e botões ocultos ficam de fora)
  function getFocusables(scope) {
    var root = scope === 'player' ? $('player-wrap') : (scope === 'modal' ? $('modal') : document);
    var all  = root.querySelectorAll(SELECTORS[scope]);
    var out  = [];
    for (var i = 0; i < all.length; i++) if (isVisible(all[i])) out.push(all[i]);
    return out;
  }

  function initialFocus(scope, list) {
    if (scope === 'main') return activeNavLink() || list[0];
    if (scope === 'modal') return $('modal-play-btn') || list[0];
    var skip = $('pf-skip-button');
    if (skip && isVisible(skip)) return skip;
    return list[0]; // player: prioriza Pular; depois Play/Pause
  }

  function gap(a1, a2, b1, b2) {
    if (a2 < b1) return b1 - a2;
    if (b2 < a1) return a1 - b2;
    return 0;
  }

  function findNext(cur, dir, list) {
    var r  = cur.getBoundingClientRect();
    var cx = (r.left + r.right) / 2;
    var cy = (r.top + r.bottom) / 2;
    var best = null;
    var bestScore = Infinity;

    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === cur) continue;
      var b  = el.getBoundingClientRect();
      var bx = (b.left + b.right) / 2;
      var by = (b.top + b.bottom) / 2;
      var primary, perpGap, perpCenter;

      if (dir === 'right') {
        if (bx <= cx + 1) continue;
        primary = Math.max(0, b.left - r.right);
        perpGap = gap(r.top, r.bottom, b.top, b.bottom);
        perpCenter = Math.abs(by - cy);
      } else if (dir === 'left') {
        if (bx >= cx - 1) continue;
        primary = Math.max(0, r.left - b.right);
        perpGap = gap(r.top, r.bottom, b.top, b.bottom);
        perpCenter = Math.abs(by - cy);
      } else if (dir === 'down') {
        if (by <= cy + 1) continue;
        primary = Math.max(0, b.top - r.bottom);
        perpGap = gap(r.left, r.right, b.left, b.right);
        perpCenter = Math.abs(bx - cx);
      } else {
        if (by >= cy - 1) continue;
        primary = Math.max(0, r.top - b.bottom);
        perpGap = gap(r.left, r.right, b.left, b.right);
        perpCenter = Math.abs(bx - cx);
      }

      var score = primary + perpGap * 4 + perpCenter * 0.6;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  function moveFocus(dir) {
    var scope = getScope();
    var list  = getFocusables(scope);
    if (!list.length) return;

    var cur = document.activeElement;
    if (list.indexOf(cur) < 0) { focusEl(initialFocus(scope, list)); return; }

    var next = findNext(cur, dir, list);
    if (next) focusEl(next);
  }

  function focusEl(el) {
    if (!el) return;
    try { el.focus(); } catch (e) {}
    ensureVisible(el);
  }

  // Rola os contêineres (carrossel de episódios, lista de canais, modal e
  // janela) para o elemento focado ficar visível e fora do header fixo.
  function ensureVisible(el) {
    var PAD = 24;
    var parent = el.parentNode;

    while (parent && parent !== document.body && parent !== document.documentElement) {
      if (parent.nodeType === 1) {
        var cs   = window.getComputedStyle(parent);
        var canX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && parent.scrollWidth > parent.clientWidth;
        var canY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight;
        if (canX || canY) {
          var pr = parent.getBoundingClientRect();
          var er = el.getBoundingClientRect();
          if (canX) {
            if (er.left < pr.left + PAD)        parent.scrollLeft -= (pr.left + PAD - er.left);
            else if (er.right > pr.right - PAD) parent.scrollLeft += (er.right - (pr.right - PAD));
          }
          if (canY) {
            if (er.top < pr.top + PAD)            parent.scrollTop -= (pr.top + PAD - er.top);
            else if (er.bottom > pr.bottom - PAD) parent.scrollTop += (er.bottom - (pr.bottom - PAD));
          }
        }
      }
      parent = parent.parentNode;
    }

    // Janela principal (só na tela inicial; modal e player têm rolagem própria)
    if (getScope() !== 'main') return;

    if (el.classList.contains('nav-link') || el.id === 'search-input') {
      window.scrollTo(0, 0);
      return;
    }

    var header = $('header');
    var top    = (header ? header.offsetHeight : 0) + PAD;
    var bottom = window.innerHeight - PAD;
    var rect   = el.getBoundingClientRect();
    if (rect.top < top)            window.scrollBy(0, rect.top - top);
    else if (rect.bottom > bottom) window.scrollBy(0, rect.bottom - bottom);
  }

  // Pula N itens na mesma lista de episódios/canais (CH+ / CH−)
  function jumpInList(active, delta) {
    if (!active || !active.parentNode) return false;
    var list = active.parentNode;
    if ((' ' + list.className + ' ').indexOf(' ep-list ') < 0) return false;
    var items = [];
    var kids  = list.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if ((k.classList.contains('ep-item') && !k.classList.contains('locked')) || k.classList.contains('canal-item')) {
        items.push(k);
      }
    }
    var idx = items.indexOf(active);
    if (idx < 0) return false;
    focusEl(items[Math.max(0, Math.min(items.length - 1, idx + delta))]);
    return true;
  }

  // Lote seguinte quando o foco chega perto do fim da fileira
  function bindFocusTracking() {
    document.addEventListener('focus', function (e) {
      var t = e.target;
      if (!t || t.nodeType !== 1) return;
      var row = t.parentNode;
      if (!row || !row._items || row._pos >= row._items.length) return;
      var idx = 0;
      var kids = row.children;
      for (var i = 0; i < kids.length; i++) if (kids[i] === t) { idx = i; break; }
      if (kids.length - idx <= 8) appendBatch(row);
    }, true);
  }

  // Também carrega mais quando a rolagem (mouse/ponteiro) chega perto do fim
  function bindScrollLoader() {
    window.addEventListener('scroll', function () {
      if (scrollTimer) return;
      scrollTimer = setTimeout(function () {
        scrollTimer = null;
        var rows = document.querySelectorAll('.cards-row');
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (row._items && row._pos < row._items.length &&
              row.getBoundingClientRect().bottom < window.innerHeight + 600) {
            appendBatch(row);
          }
        }
      }, 150);
    });
  }

  // ─── HISTÓRICO (Voltar do navegador) ─────────────────────────────────────
  // No navegador da TV o Voltar faz history.back() e sairia do site.
  // Enquanto houver modal ou player aberto, mantemos UMA entrada extra no
  // histórico; o Voltar consome essa entrada e fecha a camada de cima.

  function syncHistory() {
    var need = isShown($('modal')) || isShown($('player-wrap'));
    if (need && !layerPushed) {
      try { history.pushState({ pf: 1 }, ''); layerPushed = true; } catch (e) {}
    } else if (!need && layerPushed) {
      layerPushed = false;
      ignorePop++;
      try { history.back(); } catch (e2) { ignorePop--; }
    }
  }

  function onPopState() {
    if (ignorePop > 0) { ignorePop--; return; }
    layerPushed = false;                      // a entrada já foi consumida
    if (isShown($('player-wrap')))      closePlayer(true);
    else if (isShown($('modal')))       closeModal(true);
  }

  // Voltar: tratado por keydown (10009) E pelo evento tizenhwkey. Com um iframe
  // focado, o keydown vai para dentro do iframe e nunca chega aqui; o tizenhwkey
  // é entregue à janela principal mesmo assim. O carimbo evita tratar duas vezes.
  var lastBackStamp = 0;
  function handleBackKey() {
    var n = Date.now();
    if (n - lastBackStamp < 400) return;
    lastBackStamp = n;
    var scope = getScope();
    if (scope === 'player') closePlayer(true);
    else onBack(scope);
  }

  window.addEventListener('tizenhwkey', function (e) {
    if (e && (e.keyName === 'back' || e.keyName === 'Back')) {
      try { e.preventDefault(); } catch (e0) {}
      handleBackKey();
    }
  });

  function isTizenApp() {
    try {
      return !!(window.tizen && window.tizen.application && window.tizen.application.getCurrentApplication());
    } catch (e) { return false; }
  }

  // ─── TECLADO (handler único) ─────────────────────────────────────────────

  function activate(el) {
    if (el && el !== document.body && el !== document.documentElement && typeof el.click === 'function') {
      el.click();
    }
  }

  function isSearchInput(el) { return !!el && el.id === 'search-input'; }

  // Retorna true se o Voltar foi tratado aqui; false = deixa o navegador agir
  function onBack(scope) {
    if (scope === 'modal') { closeModal(true); return true; }
    if (scope === 'main' && (currentCat === 'favorites' || currentCat === 'history')) {
      if (hypeMode) loadHypeHome(); else renderHome(localTop10());
      focusEl(activeNavLink());
      return true;
    }
    if (scope === 'main' && subcategoryOpen) { closeSubcategoryList(true); return true; }
    if (scope === 'main' && isProfileMenuOpen()) { closeProfileMenu(true); return true; }

    var input = $('search-input');
    if (searchActive || (input && input.value)) {
      input.value = '';
      restoreCurrentPage();
      focusEl(activeNavLink());
      return true;
    }
    if (isTizenApp()) { confirmExit(); return true; }
    return false;
  }

  function confirmExit() {
    var now = Date.now();
    if (now - lastBackAt < EXIT_WINDOW) { exitApp(); return; }
    lastBackAt = now;
    showToast('Pressione VOLTAR novamente para sair');
  }

  function exitApp() {
    try {
      if (window.tizen && window.tizen.application) {
        window.tizen.application.getCurrentApplication().exit();
        return;
      }
    } catch (e) {}
    try { window.close(); } catch (e2) {}
  }

  function onSearchKey(e, key, input) {
    switch (key) {
      case KEY.BACK:
      case KEY.ESC:
        e.preventDefault();
        input.blur();
        focusEl(activeNavLink());
        break;
      case KEY.DOWN:
        e.preventDefault();
        moveFocus('down');
        break;
      case KEY.UP:
        e.preventDefault();
        break;
      case KEY.LEFT:
        if (input.selectionStart === 0 && input.selectionEnd === 0) {
          e.preventDefault();
          moveFocus('left');
        }
        break;
      case KEY.RIGHT:
        if (input.selectionStart === input.value.length) {
          e.preventDefault();
          moveFocus('right');
        }
        break;
      // Enter: deixa o comportamento padrão (abre o teclado na TV)
    }
  }

  // No player: setas não movem foco — fazem seek / troca de canal.
  // ↓ abre a barra de controles; ↑ volta para o vídeo.
  function onPlayerKey(e, key, active) {
    var video = $('player');
    var inBar = playerBarHas(active);
    var isTv  = playerCat === 'tv';

    showControls();

    // Deixa o seletor nativo receber OK e setas para abrir e escolher uma faixa.
    if (active && active.tagName === 'SELECT' &&
        (key === KEY.ENTER || key === KEY.UP || key === KEY.DOWN || key === KEY.LEFT || key === KEY.RIGHT)) return;

    switch (key) {
      case KEY.ESC:
      case KEY.MEDIA_STOP:
        e.preventDefault(); closePlayer(true); return;

      case KEY.MEDIA_PLAY:
        e.preventDefault(); if (!isBloggerMode) safePlay(video); return;
      case KEY.MEDIA_PAUSE:
        e.preventDefault(); if (!isBloggerMode) video.pause(); return;
      case KEY.MEDIA_PLAYPAUSE:
      case KEY.SPACE:
        e.preventDefault(); togglePlay(); return;

      case KEY.MEDIA_REWIND:
        e.preventDefault(); seekAccel(-1); return;
      case KEY.MEDIA_FF:
        e.preventDefault(); seekAccel(1); return;

      case KEY.CH_UP:
        e.preventDefault(); if (isTv) channelStep(1); else seekBy(60); return;
      case KEY.CH_DOWN:
        e.preventDefault(); if (isTv) channelStep(-1); else seekBy(-60); return;

      case KEY.ENTER:
        e.preventDefault();
        if (inBar) { activate(active); return; }
        if (isBloggerMode && bloggerIframe) {
          // Experimental: dá o foco ao iframe; OK/Espaço seguintes vão para o player do Blogger.
          // O Voltar continua funcionando (evento tizenhwkey).
          try { bloggerIframe.focus(); } catch (e3) {}
          showOsd('▶ Foco no player: pressione OK novamente');
          return;
        }
        togglePlay();
        return;

      case KEY.LEFT:
        e.preventDefault();
        if (inBar) moveFocus('left'); else if (isTv) channelStep(-1); else seekAccel(-1);
        return;
      case KEY.RIGHT:
        e.preventDefault();
        if (inBar) moveFocus('right'); else if (isTv) channelStep(1); else seekAccel(1);
        return;

      case KEY.DOWN:
        e.preventDefault();
        if (inBar) moveFocus('down');
        else focusEl(initialFocus('player', getFocusables('player')));
        return;
      case KEY.UP:
        e.preventDefault();
        if (inBar) {
          try { active.blur(); } catch (e2) {}
          if (!isBloggerMode) video.focus();
        }
        return;
    }
  }

  function onKeyDown(e) {
    var key    = e.keyCode || e.which;
    var scope  = getScope();
    var active = document.activeElement;

    // Lista de subcategorias: navegação vertical, confirmação com OK e retorno para fechar.
    if (scope === 'main' && subcategoryOpen) {
      if (key === KEY.UP || key === KEY.DOWN) {
        e.preventDefault();
        moveSubcategorySelection(key === KEY.DOWN ? 1 : -1);
        return;
      }
      if (key === KEY.LEFT || key === KEY.RIGHT) {
        e.preventDefault();
        return;
      }
      if (key === KEY.ENTER) {
        e.preventDefault();
        chooseSubcategory(subcategorySelectedIndex);
        return;
      }
      if (key === KEY.BACK || key === KEY.ESC) {
        e.preventDefault();
        closeSubcategoryList(true);
        return;
      }
    }
    if (scope === 'main' && active && active.id === 'subcategory-button' && key === KEY.DOWN) {
      e.preventDefault();
      openSubcategoryList();
      return;
    }

    // No navegador, o Voltar da TV vira history.back() → tratado em onPopState
    if (key === KEY.BACK && !isTizenApp()) return;
    if (key === KEY.BACK) { e.preventDefault(); handleBackKey(); return; }

    if (scope === 'player') { onPlayerKey(e, key, active); return; }
    if (isSearchInput(active)) { onSearchKey(e, key, active); return; }

    switch (key) {
      case KEY.BACK:
      case KEY.ESC:
        if (onBack(scope)) e.preventDefault();
        break;

      case KEY.ENTER:
        if (active && active !== document.body && active !== document.documentElement) {
          e.preventDefault(); // evita o clique nativo → Enter dispara uma vez só
          if (active.id === 'subcategory-button') openSubcategoryList();
          else activate(active);
        }
        break;

      case KEY.LEFT:  e.preventDefault(); moveFocus('left');  break;
      case KEY.RIGHT: e.preventDefault(); moveFocus('right'); break;
      case KEY.UP:    e.preventDefault(); moveFocus('up');    break;
      case KEY.DOWN:  e.preventDefault(); moveFocus('down');  break;

      case KEY.CH_UP:
      case KEY.PGDN:
        if (scope === 'modal' && jumpInList(active, 10)) e.preventDefault();
        break;
      case KEY.CH_DOWN:
      case KEY.PGUP:
        if (scope === 'modal' && jumpInList(active, -10)) e.preventDefault();
        break;
    }
  }

  function bindKeys() {
    document.addEventListener('keydown', onKeyDown);
  }

  // ─── FULLSCREEN OPCIONAL ─────────────────────────────────────────────────
  // Só tenta após interação real; a falha nunca interrompe a navegação.

  function requestAppFullscreen(event) {
    if (fsRequested || !event || event.isTrusted !== true) return;
    var el = document.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
    if (!fn) {
      fsRequested = true;
      return;
    }
    // Marcar antes da chamada evita tentativas repetidas em TVs que não suportam a API.
    fsRequested = true;
    try {
      var result = fn.call(el);
      if (result && typeof result.then === 'function') {
        result.then(function () {}, function () {});
      }
    } catch (e) {
      // Fullscreen é opcional: não exibir erro nem bloquear o app.
    }
  }

  function bindFullscreenTriggers() {
    document.addEventListener('click', requestAppFullscreen, true);
    document.addEventListener('keydown', requestAppFullscreen, true);
    document.addEventListener('touchstart', requestAppFullscreen, true);
  }

  // ─── START ───────────────────────────────────────────────────────────────

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
