// platform.js
// Browser API abstraction for Chrome (current) and Safari/iOS (future).
// When adding Safari support: replace the body of downloadFile() with
// the Share Sheet API. The api shim handles the namespace difference.

const api = typeof browser !== 'undefined' ? browser : chrome;

function downloadFile(content, filename, mimeType) {
  // Uses a data URL so the blob stays valid after the popup closes.
  const encoded = encodeURIComponent(content);
  const dataUrl = `data:${mimeType};charset=utf-8,${encoded}`;
  api.downloads.download({ url: dataUrl, filename });
}
