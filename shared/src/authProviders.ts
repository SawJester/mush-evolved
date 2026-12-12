// Sign-in providers, with no imports, so the lobby's sign-in buttons don't load name moderation (accounts.ts imports
// moderation.ts and the obscenity package). accounts.ts re-exports them.

/** Sign-in providers. */
export const AUTH_PROVIDERS = ["google", "discord"] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export function isAuthProvider(value: string): value is AuthProvider {
  return (AUTH_PROVIDERS as readonly string[]).includes(value);
}
