/* Pirataflix — núcleo compartilhado do catálogo (ES5 para Samsung Tizen). */
(function (window) {
  'use strict';
  var CATEGORIES = ['filmes', 'series', 'novelas', 'animes', 'infantil'];
  var LABELS = { filmes:'🎬 Filmes', series:'📺 Séries', novelas:'💖 Novelas', animes:'👻 Animes', infantil:'🧸 Infantil', tv:'📡 TV Ao Vivo' };
  function clean(v) { return String(v || '').replace(/^\s+|\s+$/g, ''); }
  function values(v) {
    if (!v) return [];
    if (Object.prototype.toString.call(v) === '[object Array]') return v;
    return typeof v === 'string' ? v.split(/[;,|]/) : [];
  }
  function unique(list) {
    var seen = {}, out = [];
    for (var i=0;i<list.length;i++) {
      var v=clean(list[i]), k=v.toLowerCase();
      if (v && !seen[k]) { seen[k]=true; out.push(v); }
    }
    return out;
  }
  function prepare(data) {
    data=data||{};
    for(var c=0;c<CATEGORIES.length;c++){
      var cat=CATEGORIES[c], items=data[cat]||[];
      if(Object.prototype.toString.call(items)!=='[object Array]') items=[];
      data[cat]=items;
      for(var i=0;i<items.length;i++){
        var item=items[i]||{}, facets=[];
        facets=facets.concat(values(item.genres),values(item.groups),values(item.group_title),values(item.group),values(item.category_name));
        item._pfFacets=unique(facets);
        item._pfType=cat;
      }
    }
    data.tv=data.tv||[];
    return data;
  }
  function groupItems(items) {
    var groups=[], map={};
    items=items||[];
    for(var i=0;i<items.length;i++){
      var item=items[i]||{}, facets=item._pfFacets||[];
      if(!facets.length) facets=['Outros'];
      for(var j=0;j<facets.length;j++){
        var label=facets[j], key=label.toLowerCase();
        if(!map[key]){map[key]={label:label,items:[]};groups.push(map[key]);}
        map[key].items.push(item);
      }
    }
    return groups;
  }
  window.PirataCatalog={CATEGORIES:CATEGORIES,LABELS:LABELS,prepare:prepare,groupItems:groupItems};
})(window);
