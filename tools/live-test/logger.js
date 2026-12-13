(() => {
  if (window.__aifT) return 'already';
  const t0 = Date.now(); window.__aifT = t0; window.__aif = []; window.__aifNet = []; window.__aifUrls = [];
  const sec = () => Math.round((Date.now() - t0) / 1000);
  let last = -1;
  new MutationObserver(() => { const s = sec(); if (s !== last) { last = s; __aif.push([s, document.body.innerText.length, document.visibilityState]); } })
    .observe(document.body, {subtree: true, childList: true, characterData: true});
  document.addEventListener('visibilitychange', () => __aif.push(['vis', sec(), document.visibilityState]));
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u); return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    __aifUrls.push([sec(), 'xhr', (this.__u || '').split('?')[0].slice(-90)]);
    if (this.__u && /StreamGenerate/i.test(this.__u)) {
      const x = this, e = {start: sec(), prog: []};
      __aifNet.push(e);
      x.addEventListener('progress', () => { const s = sec(), p = e.prog, n = (x.responseText || '').length;
        if (!p.length || p[p.length - 1][0] !== s) p.push([s, n, document.visibilityState]); else p[p.length - 1][1] = n; });
      x.addEventListener('loadend', () => { e.end = sec(); e.len = (x.responseText || '').length; e.status = x.status; });
    }
    return send.apply(this, arguments);
  };
  const f = window.fetch;
  window.fetch = function (input) { try { __aifUrls.push([sec(), 'fetch', String(input && input.url || input).split('?')[0].slice(-90)]); } catch (e) {} return f.apply(this, arguments); };
  return 'installed';
})()
