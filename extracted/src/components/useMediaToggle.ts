'use client';
import { useEffect, useRef, useState } from 'react';

type Switch = (on: boolean) => Promise<'ok' | 'denied'>;

/**
 * Tap on / tap off for the microphone (1.4.1) and the camera (1.5.0). Off by
 * itself when the app goes to the background or the player leaves the table.
 * The device is only requested on the first tap. Turning off while it is
 * still opening releases it as soon as it opens (the switch ignores "off"
 * until then).
 */
export function useMediaToggle(turn: Switch) {
  const [on, setOn] = useState(false);
  const [denied, setDenied] = useState(false);
  const [help, setHelp] = useState(false);
  const wanted = useRef(false);
  const turnRef = useRef(turn);
  useEffect(() => {
    turnRef.current = turn;
  });

  const close = () => {
    if (!wanted.current) return;
    wanted.current = false;
    setOn(false);
    void turnRef.current(false);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') close();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      close();
    };
  }, []);

  const toggle = async () => {
    if (denied) {
      setHelp(h => !h);
      return;
    }
    if (wanted.current) {
      close();
      return;
    }
    wanted.current = true;
    setOn(true);
    const result = await turn(true);
    if (result !== 'denied' && !wanted.current) {
      void turnRef.current(false);
      return;
    }
    if (result === 'denied') {
      wanted.current = false;
      setOn(false);
      setDenied(true);
      setHelp(true);
    }
  };

  return { on, denied, help, toggle };
}
