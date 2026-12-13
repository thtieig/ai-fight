(async () => {
  const vis0 = document.visibilityState;
  const ed = document.querySelector('rich-textarea .ql-editor, div.ql-editor[contenteditable="true"]');
  if (!ed) return 'NO_EDITOR';
  ed.focus();
  const ok = document.execCommand('insertText', false, 'Explain the history of the Roman Empire in detail.');
  await new Promise(r => setTimeout(r, 1500));
  const btn = [...document.querySelectorAll('button')].find(b => /send/i.test(b.getAttribute('aria-label') || ''));
  if (!btn) return JSON.stringify({vis0, ok, err: 'NO_BUTTON', edText: ed.innerText});
  btn.click();
  return JSON.stringify({vis0, ok, sent: true, label: btn.getAttribute('aria-label'), t: Math.round((Date.now() - window.__aifT) / 1000)});
})()
