// The online table groups melds exactly like the local one.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { roomWithTable } from './online-room-fixture';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('online table grouping', () => {
  it('renders one box per player, with all of their melds inside', () => {
    const room = roomWithTable();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <OnlineGameScreen
          room={room}
          disabled={false}
          send={async () => true}
          onBack={() => {}}
          onLeave={() => {}}
          onClaimHost={() => {}}
        />,
      );
    });

    const groups = Array.from(
      host.querySelectorAll('[aria-label="Combinaisons publiques"] [data-meld-group]'),
    );
    expect(groups).toHaveLength(3);
    expect(groups.map(group => group.getAttribute('data-meld-group'))).toEqual([
      room.game!.players[1].id,
      room.game!.players[0].id,
      room.game!.players[2].id,
    ]);
    expect(groups.map(group => group.querySelectorAll('[data-online-combo]').length)).toEqual([2, 1, 1]);
    expect(groups.map(group => group.querySelector('.meld-group-name')?.textContent)).toEqual([
      'Amine',
      'Yacine',
      'Karim',
    ]);
    // Nothing is rendered outside a group box.
    expect(
      Array.from(host.querySelectorAll('[aria-label="Combinaisons publiques"] > [data-online-combo]')),
    ).toHaveLength(0);
  });

  it('has a single magnifier that opens the same groups in the enlarged view', () => {
    const room = roomWithTable();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <OnlineGameScreen room={room} disabled={false} send={async () => true} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />,
      );
    });
    expect(host.querySelectorAll('[data-table-zoom-toggle]')).toHaveLength(1);
    expect(host.querySelectorAll('.seat-zoom')).toHaveLength(0);
    act(() => (host!.querySelector('[data-table-zoom-toggle]') as HTMLButtonElement).click());
    expect(host.querySelectorAll('[data-table-zoom] [data-meld-group]')).toHaveLength(3);
  });
});
