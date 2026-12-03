'use client';
import { useEffect, useState } from 'react';

/**
 * A message that shows for `ms` then disappears (1.4.1). Give it a new `key`
 * to show the same message again.
 */
export default function TransientAlert({ message, ms = 4000, className = '' }: { message: string; ms?: number; className?: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  if (!visible || !message) return null;
  return <p role="alert" data-transient-alert className={className}>{message}</p>;
}
