/**
 * The parts of the app the assistant speaks in (ADR 0089), by their job.
 * There is one assistant behind them all; the name says where its words come
 * from: on the panel, its button, and its comments and changes. Pure.
 */
export const ROLE_NAMES = {
  chat: 'Chat',
  /** The article's sections: what it suggests, and is approved there. */
  plan: 'Plan',
  /** Comments and changes: the reviewer and the checks. */
  review: 'Review',
} as const;

export type Role = keyof typeof ROLE_NAMES;

export const isRole = (v: unknown): v is Role =>
  typeof v === 'string' && Object.hasOwn(ROLE_NAMES, v);

/** How it signs a comment or a change; older ones have no role. */
export const assistantLabel = (role?: Role): string =>
  role ? `Assistant (${ROLE_NAMES[role]})` : 'Assistant';
