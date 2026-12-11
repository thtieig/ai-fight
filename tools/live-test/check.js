(() => JSON.stringify({
  url: location.href, vis: document.visibilityState, title: document.title,
  editor: !!document.querySelector('rich-textarea .ql-editor, div.ql-editor[contenteditable="true"]'),
  sendBtns: [...document.querySelectorAll('button')].map(b => b.getAttribute('aria-label')).filter(Boolean).filter(l => /send|submit|invia/i.test(l)),
  signIn: !!document.querySelector('a[href*="ServiceLogin"], a[href*="accounts.google.com"]'),
  len: document.body.innerText.length
}))()
