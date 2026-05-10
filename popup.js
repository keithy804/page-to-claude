// popup.js

// ── Utilities ──────────────────────────────────────────────

function isCapturableUrl(url) {
  if (!url) return false;
  const blocked = ['chrome://', 'chrome-extension://', 'about:', 'edge://'];
  return !blocked.some(prefix => url.startsWith(prefix));
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function buildFilename(title, url, format) {
  const ext  = format === 'markdown' ? 'md' : 'html';
  const date = today();
  let slug;

  if (title && title.trim()) {
    slug = slugify(title.trim());
  } else {
    try { slug = slugify(new URL(url).hostname); }
    catch { slug = 'captured-page'; }
  }

  return `${slug}-${date}.${ext}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
