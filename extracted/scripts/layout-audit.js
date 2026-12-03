// Layout audit (1.4.1), run inside the game page (browser console or a
// browser tool). Returns { overflowX, offscreen }: the page must not scroll
// sideways, no visible button may leave the screen and the action bar must
// not scroll.
(() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const offscreen = [];
  const label = el => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30);
  for (const el of document.querySelectorAll('button, [data-actions-left], [data-actions-right], [data-game-side]')) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
    if (el.closest('[data-info-panel], .fixed, [role="dialog"]')) continue;
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) offscreen.push(`${label(el)} @${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
  }
  for (const bar of document.querySelectorAll('[data-actions-left], [data-actions-right]')) {
    if (bar.scrollWidth > bar.clientWidth + 1) offscreen.push(`scroll:${bar.hasAttribute('data-actions-left') ? 'left' : 'right'}`);
  }
  return { size: `${vw}x${vh}`, overflowX: document.documentElement.scrollWidth > vw + 1, offscreen };
})();
