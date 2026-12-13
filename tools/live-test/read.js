(() => JSON.stringify({now: Math.round((Date.now() - window.__aifT) / 1000), vis: document.visibilityState,
  dom: __aif, net: __aifNet, urls: __aifUrls.slice(-15)}))()
