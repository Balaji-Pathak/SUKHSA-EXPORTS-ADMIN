/**
 * Remembers that this browser was signed in, so the login pages can say "your session has expired".
 * The browser removes an expired session cookie, which alone looks the same as never having signed in.
 * Holds no personal data and grants nothing. Set in src/middleware.ts, removed when the person signs out.
 */
export const SIGNED_IN_COOKIE = "was-signed-in";
export const SIGNED_IN_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
