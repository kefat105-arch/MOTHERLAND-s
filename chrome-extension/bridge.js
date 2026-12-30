document.documentElement.dataset.mlBrowserExt = '1';
try {
  window.dispatchEvent(new CustomEvent('ml-browser-ext-ready'));
} catch {
  // ignore
}
