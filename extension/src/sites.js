// Per-site facts the extension needs outside the page (URLs, script files).
export const SITES = {
  chatgpt: {
    label: 'ChatGPT', match: 'https://chatgpt.com/*',
    files: ['adapters/common.js', 'adapters/chatgpt.js'],
    newChatUrl: t => (t ? 'https://chatgpt.com/?temporary-chat=true' : 'https://chatgpt.com/'),
  },
  gemini: {
    label: 'Gemini', match: 'https://gemini.google.com/*',
    files: ['adapters/common.js', 'adapters/gemini.js'],
    newChatUrl: () => 'https://gemini.google.com/app',
  },
};
