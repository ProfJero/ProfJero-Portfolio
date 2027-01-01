// When HQ may open without asking who is there. No imports, so the tests can use it too.
export const RECENT = 30 * 6e4, IDLE = 10 * 6e4;
/**
 * now, and: until = open in this tab until then (moves on with every tap); signedIn = when the password or Google
 * was last confirmed; locked = when HQ last closed by itself or by hand on this device. All in milliseconds.
 */
export const mayOpen = ({ now, until = 0, signedIn = 0, locked = 0 }) => now < until || (now - signedIn < RECENT && signedIn > locked);
