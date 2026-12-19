// 1.8.5: pressing the sort button 2 seconds keeps the sort on; the malus badge sits at its left.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlayerHand from '@/components/PlayerHand';
import { useSortLock } from '@/game/ui/use-sort-lock';

const props = { cards: [], selectedCards: [], groups: [], onSelectCard: () => {}, onSelectGroup: () => {}, onReorder: () => {} };
const roots: { root: Root; container: HTMLElement }[] = [];
function unmountAll() { for (const { root, container } of roots.splice(0)) { act(() => root.unmount()); container.remove(); } }
function render(node: ReactNode) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  roots.push({ root, container });
  act(() => root.render(node));
  return { container };
}
const fire = (element: HTMLElement, type: string) => act(() => { element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })); });
function Probe() { const value = useSortLock(); return <button data-probe data-on={value[0]} onClick={value[1]} />; }
const probe = () => render(<Probe />).container.querySelector<HTMLElement>('[data-probe]')!;
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => { unmountAll(); vi.useRealTimers(); });

describe.each(['[data-sort-rank]', '.hand-sort-cycle'])('sort button %s', (selector) => {
  function setup(sortLocked = false) {
    const onSort = vi.fn(), onToggleSortLock = vi.fn();
    const view = render(<PlayerHand {...props} onSort={onSort} sortLocked={sortLocked} onToggleSortLock={onToggleSortLock} />);
    return { button: view.container.querySelector<HTMLElement>(selector)!, onSort, onToggleSortLock };
  }
  it('a short tap sorts once', () => {
    const { button, onSort, onToggleSortLock } = setup();
    fire(button, 'pointerdown');
    act(() => { vi.advanceTimersByTime(500); });
    fire(button, 'pointerup'); fire(button, 'click');
    act(() => { vi.advanceTimersByTime(3000); });
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(onToggleSortLock).not.toHaveBeenCalled();
  });
  it('2 seconds toggle the lock, and the click that follows does not sort', () => {
    const { button, onSort, onToggleSortLock } = setup();
    fire(button, 'pointerdown');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onToggleSortLock).toHaveBeenCalledTimes(1);
    fire(button, 'pointerup'); fire(button, 'click');
    expect(onSort).not.toHaveBeenCalled();
    fire(button, 'pointerdown'); fire(button, 'pointerup'); fire(button, 'click');
    expect(onSort).toHaveBeenCalledTimes(1);
  });
  it('shows the locked state', () => {
    const { button } = setup(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('🔒');
  });
});

describe('useSortLock', () => {
  it('remembers the choice', () => {
    const first = probe();
    expect(first.dataset.on).toBe('false');
    fire(first, 'click');
    expect(first.dataset.on).toBe('true');
    expect(probe().dataset.on).toBe('true');
  });
});

describe('malus badge', () => {
  it('shown with the amount before the sort button, only when there is a malus', () => {
    const none = render(<PlayerHand {...props} onSort={() => {}} malus={0} />);
    expect(none.container.querySelector('[data-chop-malus]')).toBeNull();
    unmountAll();
    const { container } = render(<PlayerHand {...props} onSort={() => {}} malus={50} />);
    const badges = container.querySelectorAll('[data-chop-malus]');
    expect(badges).toHaveLength(2);
    badges.forEach((badge) => {
      expect(badge.textContent).toContain('+50');
      expect(badge.nextElementSibling?.matches('[data-sort-rank], .hand-sort-cycle')).toBe(true);
    });
  });
});
