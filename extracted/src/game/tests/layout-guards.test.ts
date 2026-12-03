// 1.4.1 layout guards. jsdom has no layout, so these pin the CSS decisions
// that the browser audit (scripts/layout-audit.js) verified at every size.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app/globals.css', 'utf8');
const page = readFileSync('src/app/page.tsx', 'utf8');

describe('layout guards', () => {
  it('the app shell fills the body instead of 100vw / 100dvh (safe-area insets)', () => {
    expect(page).not.toMatch(/app-shell[^"]*w-screen/);
    expect(css).toMatch(/\.app-shell \{[^}]*width: 100%;[^}]*height: 100%;/);
  });
  it('the action bars and the sort bar never scroll sideways', () => {
    expect(css).toMatch(/\.hand-sortbar \{[^}]*flex-wrap:wrap;/);
  });
  it('PC and tablets keep CHOP and PIOCHER beside the hand', () => {
    expect(css).toMatch(/grid-template-areas:"left hand right"; justify-content:center/);
  });
  it('landscape phones: the stacked actions scroll instead of wrapping into a hidden column', () => {
    const landscape = css.split('@media (orientation: landscape) and (max-height: 500px)').slice(1).join('');
    expect(landscape).toMatch(/\.game-layout \.hand-row > \[data-actions-left\] \{[^}]*flex-wrap:nowrap;/);
  });
});
