/**
 * 1.8.0: 12 drawn avatars, original, built from a few shapes (no image file).
 * Each one: a coloured disc, a face, a hairstyle or headwear, and sometimes a
 * card suit — the table of a rami evening.
 */
import type { ReactNode } from "react";

interface Look {
  bg: string;
  skin: string;
  hair: string;
  /** Hairstyle or headwear. */
  top: "short" | "long" | "curly" | "chechia" | "cap" | "scarf" | "bald" | "bun";
  extra?: "moustache" | "beard" | "glasses" | "spade" | "heart" | "diamond" | "club";
}

const LOOKS: Look[] = [
  { bg: "#0f766e", skin: "#e8b48a", hair: "#2b1b12", top: "short", extra: "moustache" },
  { bg: "#b45309", skin: "#c68863", hair: "#1c1917", top: "long" },
  { bg: "#1d4ed8", skin: "#f1c7a1", hair: "#7c2d12", top: "curly", extra: "glasses" },
  { bg: "#991b1b", skin: "#a8714f", hair: "#b91c1c", top: "chechia", extra: "beard" },
  { bg: "#6d28d9", skin: "#e0a87e", hair: "#111827", top: "scarf" },
  { bg: "#15803d", skin: "#8d5a3b", hair: "#1f2937", top: "cap", extra: "club" },
  { bg: "#be185d", skin: "#f3d0b0", hair: "#3f2a1e", top: "bun", extra: "heart" },
  { bg: "#334155", skin: "#d39b74", hair: "#d6d3d1", top: "bald", extra: "glasses" },
  { bg: "#a16207", skin: "#b07650", hair: "#0c0a09", top: "short", extra: "spade" },
  { bg: "#0369a1", skin: "#efbe96", hair: "#a16207", top: "long", extra: "diamond" },
  { bg: "#4d7c0f", skin: "#c58b62", hair: "#292524", top: "curly", extra: "beard" },
  { bg: "#7c2d12", skin: "#e6b08c", hair: "#f5f5f4", top: "scarf", extra: "spade" },
];

const SUITS: Record<string, { glyph: string; color: string }> = {
  spade: { glyph: "♠", color: "#0f172a" },
  club: { glyph: "♣", color: "#0f172a" },
  heart: { glyph: "♥", color: "#dc2626" },
  diamond: { glyph: "♦", color: "#dc2626" },
};

function face(look: Look, index: number): ReactNode {
  const { bg, skin, hair, top, extra } = look;
  const suit = extra && SUITS[extra];
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true" data-avatar-art={index}>
      <circle cx="32" cy="32" r="32" fill={bg} />
      {/* shoulders */}
      <path d="M12 64c2-12 10-17 20-17s18 5 20 17z" fill={hair === "#f5f5f4" ? "#e2e8f0" : "#f8fafc"} opacity="0.9" />
      {top === "long" && <path d="M17 30c0-12 7-19 15-19s15 7 15 19v16H17z" fill={hair} />}
      {top === "scarf" && <path d="M14 34c0-14 8-23 18-23s18 9 18 23v18c-6-4-12-5-18-5s-12 1-18 5z" fill={hair === "#f5f5f4" ? "#0ea5e9" : "#f59e0b"} />}
      <ellipse cx="32" cy="31" rx="12" ry="14" fill={skin} />
      {top === "short" && <path d="M20 27c0-9 5-14 12-14s12 5 12 14c-3-4-7-6-12-6s-9 2-12 6z" fill={hair} />}
      {top === "curly" && (
        <g fill={hair}>
          {[20, 25, 30, 35, 40, 44].map((x, i) => (
            <circle key={x} cx={x} cy={i % 2 ? 17 : 19} r="5" />
          ))}
        </g>
      )}
      {top === "chechia" && <path d="M21 21c0-6 5-9 11-9s11 3 11 9z" fill={hair} />}
      {top === "chechia" && <rect x="31" y="9" width="2" height="5" fill="#111827" />}
      {top === "cap" && <path d="M19 23c1-7 6-11 13-11s12 4 13 11zM40 22h10c0 2-2 3-4 3h-6z" fill="#facc15" />}
      {top === "bun" && (
        <g fill={hair}>
          <circle cx="32" cy="12" r="6" />
          <path d="M20 26c0-8 5-12 12-12s12 4 12 12c-3-3-7-5-12-5s-9 2-12 5z" />
        </g>
      )}
      {top === "scarf" && <path d="M20 24c2-5 6-8 12-8s10 3 12 8c-3-2-7-3-12-3s-9 1-12 3z" fill={hair === "#f5f5f4" ? "#0284c7" : "#d97706"} />}
      {/* eyes and smile */}
      <circle cx="27" cy="31" r="1.6" fill="#1f2937" />
      <circle cx="37" cy="31" r="1.6" fill="#1f2937" />
      <path d="M27.5 37.5c2.5 2.2 6.5 2.2 9 0" stroke="#7f1d1d" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {extra === "moustache" && <path d="M26 35.5c3-2 4.5-1 6 0 1.5-1 3-2 6 0-3 1.5-4.5 1-6 0-1.5 1-3 1.5-6 0z" fill={hair} />}
      {extra === "beard" && <path d="M20 32c1 9 6 14 12 14s11-5 12-14c-2 4-5 6-12 6s-10-2-12-6z" fill={hair} />}
      {extra === "glasses" && (
        <g stroke="#0f172a" strokeWidth="1.4" fill="none">
          <circle cx="27" cy="31" r="4" />
          <circle cx="37" cy="31" r="4" />
          <path d="M31 31h2" />
        </g>
      )}
      {suit && (
        <g>
          <circle cx="51" cy="51" r="9" fill="#f8fafc" />
          <text x="51" y="55.5" textAnchor="middle" fontSize="13" fill={suit.color}>
            {suit.glyph}
          </text>
        </g>
      )}
    </svg>
  );
}

export const AVATARS: readonly ReactNode[] = LOOKS.map(face);
