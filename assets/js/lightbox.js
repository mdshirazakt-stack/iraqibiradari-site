// Click a picture to see it large (fits the screen, readable text).
// Close with a click, the Close button, or the Esc key. Pinch/zoom works on phones.
export function enableLightbox(root) {
  root.querySelectorAll('img[data-lightbox]').forEach(img => {
    img.style.cursor = 'zoom-in';
    img.title = 'Click to enlarge';
    img.addEventListener('click', () => open(img.currentSrc || img.src, img.alt));
  });
}

function open(src, alt) {
  const box = document.createElement('div');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Enlarged picture');
  box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;cursor:zoom-out;overflow:auto';
  box.innerHTML = `
    <div style="position:absolute;top:10px;right:12px;display:flex;gap:8px">
      <a href="${src.replace(/"/g, '&quot;')}" target="_blank" rel="noopener" style="background:#fff;color:#16382d;font:700 12px sans-serif;padding:9px 12px;border-radius:8px;text-decoration:none">Open full size ↗</a>
      <button type="button" style="background:#fff;color:#16382d;font:700 12px sans-serif;padding:9px 14px;border:0;border-radius:8px;cursor:pointer">Close ✕</button>
    </div>
    <img alt="" style="max-width:100%;max-height:100%;object-fit:contain;touch-action:pinch-zoom"/>`;
  const big = box.querySelector('img');
  big.src = src; big.alt = alt || '';
  // A very tall picture (a scanned page) is shown full width and scrolls, instead of shrinking to a thin strip.
  big.addEventListener('load', () => {
    if (big.naturalHeight / big.naturalWidth > 1.8) {
      big.style.cssText = 'width:min(100%,' + big.naturalWidth + 'px);height:auto;max-width:none;max-height:none;margin:48px auto 12px;display:block';
      box.style.justifyContent = 'flex-start';
    }
  });
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
  const onKey = e => { if (e.key === 'Escape') close(); };
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  box.addEventListener('click', e => { if (!e.target.closest('a')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(box);
}
