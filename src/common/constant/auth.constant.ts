/** How the user authenticates; `both` = linked Google + password. */
export const AUTH_METHOD = ['local', 'google', 'both'] as const;

export type AuthMethod = (typeof AUTH_METHOD)[number];
