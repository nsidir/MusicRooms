/** Messages and checks for an unreachable server (no React Native imports, so tests can load it). */

export const SERVER_UNREACHABLE = 'Can’t reach the server. Check your connection, or try again in a moment.';

/**
 * Statuses a proxy (nginx, Cloudflare) answers with when the server behind
 * it is down: 502 / 504, and Cloudflare's 521–523 and 530. 503 is left out:
 * the server itself uses it for features that are switched off.
 */
export const gatewayDown = (status: number): boolean =>
    status === 502 || status === 504 || (status >= 521 && status <= 523) || status === 530;
