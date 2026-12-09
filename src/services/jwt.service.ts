import { SignJWT, jwtVerify } from 'jose';
import { USER_ROLES, type UserRole } from '../common/constants/auth.constants.js';
import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';
import type { AccountStatus } from '../entities/auth.types.js';
import type { AuthUser, TokenVerifier } from '../middleware/auth.middleware.js';

const ISSUER = 'worldtaker-api';

function secretKey(): Uint8Array {
  return new TextEncoder().encode(env.JWT_ACCESS_SECRET);
}

/**
 * Access JWT — verified statelessly by requireAuth on every request.
 * ACCESS_TOKEN_TTL_MIN > 0 sets an `exp` claim; 0 means the token never expires.
 */
export async function signAccessToken(user: { id: number; role: UserRole }): Promise<string> {
  const jwt = new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setIssuer(ISSUER);
  if (env.ACCESS_TOKEN_TTL_MIN > 0) {
    jwt.setExpirationTime(`${env.ACCESS_TOKEN_TTL_MIN}m`);
  }
  return jwt.sign(secretKey());
}

/**
 * Registered with configureTokenVerifier() in server.ts — this is the seam the
 * auth middleware was built around. Throws on expired/invalid tokens; the
 * middleware maps that to 401.
 */
export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const { payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER });
  const role = payload.role;
  return {
    id: Number(payload.sub),
    role:
      role === USER_ROLES.ADMIN || role === USER_ROLES.GUIDE
        ? (role as UserRole)
        : USER_ROLES.MEMBER,
  };
}

/**
 * JWT signature check + live account-status lookup. Required because
 * ACCESS_TOKEN_TTL_MIN=0 tokens never expire on their own — without this,
 * suspending or deleting a member would not stop their existing tokens.
 * The role is read from the database (not the token claim) so admin role
 * changes take effect on the very next request.
 */
export function createStatusCheckingVerifier(
  loadUser: (id: number) => Promise<{ status: AccountStatus; role: UserRole } | null>,
): TokenVerifier {
  return async (token) => {
    const claims = await verifyAccessToken(token);
    const user = await loadUser(claims.id);
    if (!user || user.status !== 'active') {
      throw AppError.unauthorized('This account is not active');
    }
    return { id: claims.id, role: user.role };
  };
}
