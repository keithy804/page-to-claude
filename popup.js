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

// ── Extraction (serialised and run in page context) ─────────
// This function has no access to popup.js scope.
// Readability is available as a global from the prior executeScript injection.

function extractContent() {
  const clone = document.cloneNode(true);

  // Enrich image descriptions before Readability strips DOM context.
  // Fallback chain: alt → title → figcaption text → empty string.
  clone.querySelectorAll('img').forEach(img => {
    if (!img.alt) {
      img.alt = img.title
        || img.closest('figure')?.querySelector('figcaption')?.textContent.trim()
        || '';
    }
  });

  const article = new Readability(clone).parse();
  if (!article) return null;

  return {
    title:   article.title   || '',
    byline:  article.byline  || '',
    content: article.content || '',
    url:     location.href
  };
}

// ── Core capture flow ──────────────────────────────────────

async function capture(action) {
  setLoading(true);
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });

    if (!isCapturableUrl(tab.url)) {
      showStatus("Can't capture this type of page", 'error');
      return;
    }

    // Inject Readability into the active tab's page context.
    await api.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/Readability.js']
    });

    // Run extraction. Result is a plain serialisable object.
    const [{ result }] = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractContent
    });

    if (!result) {
      showStatus("Couldn't extract readable content", 'error');
      return;
    }

    const format   = getFormat();
    const mimeType = format === 'markdown' ? 'text/markdown' : 'text/html';
    const filename = buildFilename(result.title, result.url, format);
    const output   = format === 'markdown'
      ? buildMarkdown(result)
      : buildHTML(result, action === 'download');

    if (action === 'copy') {
      await navigator.clipboard.writeText(output);
      showStatus('✓ Copied to clipboard', 'success');
    } else {
      downloadFile(output, filename, mimeType);
      showStatus('✓ Downloaded', 'success');
    }

  } catch (err) {
    showStatus('Extraction failed — try reloading the page', 'error');
    console.error('[Page to Claude]', err);
  } finally {
    setLoading(false);
  }
}

// ── HTML builder ───────────────────────────────────────────

let articleCSS = null; // Loaded at init, used by buildHTML download path.

function buildHTML(article, includeStyles) {
  const date   = today();
  const title  = escapeHtml(article.title || 'Captured Page');
  const url    = escapeHtml(article.url);
  const author = article.byline ? ` | Author: ${escapeHtml(article.byline)}` : '';

  const styleBlock = (includeStyles && articleCSS)
    ? `<style>\n${articleCSS}\n</style>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  ${styleBlock}
</head>
<body>
  <header>
    <h1>${title}</h1>
    <p>Source: <a href="${url}">${url}</a>${author} | Captured: ${date}</p>
  </header>
  <hr>
  ${article.content}
</body>
</html>`;
}

// ── Markdown builder ───────────────────────────────────────

function buildMarkdown(article) {
  const td = new TurndownService({
    headingStyle:     'atx',      // # H1 not underline style
    codeBlockStyle:   'fenced',   // ``` blocks
    bulletListMarker: '-'
  });

  const body = td.turndown(article.content);
  const date = today();

  let md = '';
  md += `# ${article.title}\n\n`;
  md += `**Source:** ${article.url}\n`;
  md += `**Captured:** ${date}\n`;
  if (article.byline) md += `**Author:** ${article.byline}\n`;
  md += '\n---\n\n';
  md += body;

  return md;
}

// ── UI state ───────────────────────────────────────────────

function getFormat() {
  return document.getElementById('btn-markdown').classList.contains('active')
    ? 'markdown'
    : 'html';
}

function applyFormat(format) {
  document.getElementById('btn-markdown').classList.toggle('active', format === 'markdown');
  document.getElementById('btn-html').classList.toggle('active',     format === 'html');
}

let statusTimer = null;

function showStatus(msg, type) {
  clearTimeout(statusTimer);
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className   = `status ${type}`;
  if (type === 'success') {
    statusTimer = setTimeout(() => {
      el.textContent = '';
      el.className   = 'status';
    }, 2500);
  }
}

function setLoading(on) {
  document.getElementById('btn-copy').disabled     = on;
  document.getElementById('btn-download').disabled = on;
  if (on) showStatus('Extracting…', 'loading');
}

// ── Init ───────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  // Load article CSS for HTML download path (local file, fast).
  try {
    const cssUrl = chrome.runtime.getURL('lib/article.css');
    const res    = await fetch(cssUrl);
    articleCSS   = await res.text();
  } catch (err) {
    console.warn('[Page to Claude] Could not load article.css:', err);
  }

  // Restore saved format preference.
  const saved = await api.storage.local.get('format');
  applyFormat(saved.format || 'markdown');

  // Wire toggle buttons.
  document.getElementById('btn-markdown').addEventListener('click', () => {
    applyFormat('markdown');
    api.storage.local.set({ format: 'markdown' });
  });
  document.getElementById('btn-html').addEventListener('click', () => {
    applyFormat('html');
    api.storage.local.set({ format: 'html' });
  });

  // Wire action buttons.
  document.getElementById('btn-copy').addEventListener('click',     () => capture('copy'));
  document.getElementById('btn-download').addEventListener('click', () => capture('download'));
});
