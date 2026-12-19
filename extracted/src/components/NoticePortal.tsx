"use client";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export const NOTICE_STACK_ID = "notice-stack";

/**
 * 1.8.4: puts a card in the single stack at the top of the screen (held by
 * SocialOverlay), so the vote, the requests and the messages never overlap.
 * Alone (no stack on the page), the card shows where it is written.
 */
export default function NoticePortal({ children }: { children: ReactNode }) {
  const stack = typeof document === "undefined" ? null : document.getElementById(NOTICE_STACK_ID);
  return stack ? createPortal(children, stack) : <>{children}</>;
}
