import { createRemoteJWKSet, jwtVerify } from 'jose';

const GOOGLE_ISS = 'https://accounts.google.com';

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL('https://www.googleapis.com/oauth2/v3/certs'),
    );
  }
  return jwks;
}

export type GoogleIdTokenPayload = {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
};

export async function verifyGoogleIdToken(
  idToken: string,
  audienceClientIds: string[],
): Promise<GoogleIdTokenPayload> {
  if (!audienceClientIds.length) {
    throw new Error('GOOGLE_OAUTH_CLIENT_IDS is not configured');
  }

  const { payload } = await jwtVerify(idToken, getJwks(), {
    issuer: [GOOGLE_ISS, 'accounts.google.com'],
    audience: audienceClientIds,
  });

  const sub = String(payload.sub || '');
  const email = String(payload.email || '');
  if (!sub || !email) {
    throw new Error('Invalid Google token: missing sub or email');
  }

  return {
    sub,
    email,
    email_verified: Boolean(payload.email_verified),
    name: payload.name ? String(payload.name) : undefined,
    given_name: payload.given_name ? String(payload.given_name) : undefined,
    family_name: payload.family_name ? String(payload.family_name) : undefined,
  };
}
