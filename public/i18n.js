// Shared by the library and the reader. The server puts the page's language in #words.
const WORDS = JSON.parse(document.getElementById('words').textContent);
const LANG = document.documentElement.lang;
const PLURAL = new Intl.PluralRules(LANG);
function t(key, params = {}) {
  const text = ('n' in params && WORDS[`${key}_${PLURAL.select(params.n)}`]) || WORDS[key] || key;
  return text.replace(/\{(\w+)\}/g, (_, p) => (typeof params[p] === 'number' ? params[p].toLocaleString(LANG) : params[p] ?? ''));
}
document.getElementById('language').onchange = (e) => {
  const url = new URL(location.href);
  url.searchParams.set('lang', e.target.value); // the server remembers the choice
  if (url.href === location.href) location.reload(); else location.href = url.href;
};
for (const b of document.querySelectorAll('[data-copy]')) b.onclick = async () => {
  const field = document.getElementById(b.dataset.copy);
  field.select();
  try { await navigator.clipboard.writeText(field.value); } catch { document.execCommand('copy'); }
  b.textContent = t('share.copied'); setTimeout(() => (b.textContent = t('share.copy')), 1600);
};
