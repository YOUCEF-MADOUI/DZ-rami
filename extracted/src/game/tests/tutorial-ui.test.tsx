// 1.7.0: the tutorial list and a scene played in the real game screen.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import TutorialScreen from '@/components/tutorial/TutorialScreen';
import HomeScreen from '@/components/HomeScreen';
import { DEFAULT_CONFIG } from '../core/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});
function mount(node: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
const click = (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
};
const stepText = () => document.querySelector('[data-tutorial-step]')?.textContent ?? '';

describe('tutorial UI (1.7.0)', () => {
  it('the main menu has a « 📘 Tutoriel » button', () => {
    let opened = false;
    const page = mount(<HomeScreen config={DEFAULT_CONFIG} onStartSolo={() => {}} onStartMulti={() => {}} onSettings={() => {}} onTutorial={() => { opened = true; }} />);
    click(page.querySelector('[data-open-tutorial]'));
    expect(opened).toBe(true);
  });

  it('lists the three modes, each with a complete course', () => {
    const page = mount(<TutorialScreen onBack={() => {}} />);
    expect([...page.querySelectorAll('[data-tutorial-mode]')].map(s => s.getAttribute('data-tutorial-mode'))).toEqual(['blanc', 'serre', 'serre-chop']);
    expect(page.querySelectorAll('[data-tutorial-mode] button.btn-primary')).toHaveLength(3);
  });

  it('a scene advances only when the player does the action', () => {
    const page = mount(<TutorialScreen onBack={() => {}} />);
    click(page.querySelector('[data-tutorial-mode="serre"] [data-tutorial-scene="combinaison-adversaire"]'));
    expect(stepText()).toMatch(/Sélectionnez votre 8♣/);
    // Select the 8♣ and touch Amine's combination.
    click(page.querySelector('[data-card-id="t-8c"]'));
    expect(stepText()).toMatch(/Sélectionnez votre 8♣/);
    click(page.querySelector('[data-combo-id="tuto-amine"]'));
    expect(stepText()).toMatch(/Terminez le tour/);
    // Restart puts the table and the first instruction back.
    click([...page.querySelectorAll('[data-tutorial-banner] button')].find(b => b.getAttribute('aria-label') === 'Recommencer') ?? null);
    expect(stepText()).toMatch(/Sélectionnez votre 8♣/);
    expect(page.querySelectorAll('[data-combo-id="tuto-amine"] .card')).toHaveLength(3);
  });
});
