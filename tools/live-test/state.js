(() => { const r = [...document.querySelectorAll('model-response, message-content')].pop();
  const labels = [...document.querySelectorAll('button')].map(b => b.getAttribute('aria-label')).filter(Boolean);
  return JSON.stringify({vis: document.visibilityState, hasFocus: document.hasFocus(),
    stop: labels.filter(l => /stop/i.test(l)), copyLike: labels.filter(l => /copy|good response|redo/i.test(l)).slice(0,6),
    replyLen: r ? r.innerText.length : -1, tail: r ? r.innerText.slice(-200) : null}); })()
