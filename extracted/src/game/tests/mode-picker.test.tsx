// 1.6.0: game modes in the rules form (solo settings and online table creation).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEFAULT_CONFIG } from '../core/types';
import SettingsScreen from '@/components/SettingsScreen';
import OnlineLobby from '@/components/online/OnlineLobby';

vi.mock('@/game/hooks/useOnlineConnection', () => ({
  useOnlineConnection: () => ({ connected: true, detail: '', error: '', transport: null, lastFailure: null, reconnect: () => {} }),
}));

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
const click = (el: Element | null) => act(() => (el as HTMLElement).click());
const setting = (h: HTMLElement, field: string) => h.querySelector(`[data-setting="${field}"]`)!;

describe('mode picker', () => {
  it('choosing Rami blanc fills the preset and locks rami direct', () => {
    const h = mount(<SettingsScreen config={DEFAULT_CONFIG} onSave={() => {}} onBack={() => {}} />);
    click(h.querySelector('[data-mode="blanc"]'));
    expect(h.querySelector('[data-mode="blanc"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(setting(h, 'viergeOuverture').textContent).toContain('0');
    const direct = setting(h, 'ramiDirect').querySelector('[role="switch"]') as HTMLButtonElement;
    expect(direct.getAttribute('aria-checked')).toBe('true');
    expect(direct.disabled).toBe(true);
    expect(setting(h, 'ramiDirect').textContent).toContain('Rami blanc');
  });

  it('changing a preset value shows Personnalisé', () => {
    const h = mount(<SettingsScreen config={DEFAULT_CONFIG} onSave={() => {}} onBack={() => {}} />);
    click(h.querySelector('[data-mode="serre"]'));
    click(setting(h, 'malusChopOuverture').querySelector('[aria-label^="Diminuer"]'));
    expect(h.querySelector('[data-mode-picker]')!.textContent).toContain('Personnalisé');
    expect(h.querySelectorAll('[data-mode][aria-pressed="true"]')).toHaveLength(0);
  });

  it('1.8.2: « Malus CHOP ouverture » has a switch that hides and gives back its value', () => {
    const h = mount(<SettingsScreen config={DEFAULT_CONFIG} onSave={() => {}} onBack={() => {}} />);
    const toggle = () => setting(h, 'malusChopOuvertureActif').querySelector('[role="switch"]')!;
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    click(toggle());
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(setting(h, 'malusChopOuverture')).toBeNull();
    click(toggle());
    expect(setting(h, 'malusChopOuverture').textContent).toContain('50');
    // Rami blanc: 0 points; switching it on starts at 50.
    click(h.querySelector('[data-mode="blanc"]'));
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    click(toggle());
    expect(setting(h, 'malusChopOuverture').textContent).toContain('50');
  });

  it('VIERGE follows the player count until a number is chosen', () => {
    const h = mount(<SettingsScreen config={{ ...DEFAULT_CONFIG, playerCount: 3 }} onSave={() => {}} onBack={() => {}} />);
    const vierge = setting(h, 'viergeOuverture');
    const auto = vierge.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(auto.checked).toBe(true);
    expect(vierge.textContent).toContain('101');
    click(auto);
    expect((setting(h, 'viergeOuverture').querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
  });

  it('online: a new table starts in Rami serré and 2 contre 2 lets the CHOP settings be changed', () => {
    const h = mount(<OnlineLobby config={DEFAULT_CONFIG} onBack={() => {}} onLocal={() => {}} />);
    click([...h.querySelectorAll('button')].find(b => b.textContent?.includes('Créer une table'))!);
    const variant = [...h.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'teams'))!;
    act(() => {
      variant.value = 'teams';
      variant.dispatchEvent(new Event('change', { bubbles: true }));
    });
    click([...h.querySelectorAll('button')].find(b => b.textContent?.includes('personnaliser'))!);
    expect(h.querySelector('[data-mode="serre"]')!.getAttribute('aria-pressed')).toBe('true');
    const chop = setting(h, 'chopObligatoire').querySelector('[role="switch"]') as HTMLButtonElement;
    expect(chop.disabled).toBe(false);
  });
});
