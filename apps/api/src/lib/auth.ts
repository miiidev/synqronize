import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const DEFAULT_NEON_AUTH_BASE_URL =
  process.env.NEON_AUTH_BASE_URL ??
  "https://ep-bitter-frog-bsoiwest.neonauth.c-7.ap-southeast-1.aws.neon.tech/neondb/auth";

export const DEFAULT_NEON_AUTH_JWKS_URL =
  process.env.NEON_AUTH_JWKS_URL ??
  "https://ep-bitter-frog-bsoiwest.neonauth.c-7.ap-southeast-1.aws.neon.tech/neondb/auth/.well-known/jwks.json";

export const SESSION_COOKIE_NAME = "synq_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarInitials: string;
  avatarUrl?: string | null;
}

export interface NeonAuthIdentity {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export interface NeonAuthService {
  signUpWithEmail(input: {
    name: string;
    email: string;
    password: string;
    origin?: string;
  }): Promise<NeonAuthIdentity>;
  signInWithEmail(input: {
    email: string;
    password: string;
    origin?: string;
  }): Promise<NeonAuthIdentity>;
  verifyNeonJwt(jwt: string): Promise<NeonAuthIdentity>;
  verifySessionVerifier?(verifier: string, origin?: string): Promise<NeonAuthIdentity>;
}

export class AuthServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function getSessionSecret(override?: string): string {
  return (
    override ??
    process.env.SESSION_SECRET ??
    process.env.BYOK_VAULT_SECRET ??
    "synqronize-dev-session-secret-change-in-prod"
  );
}

export function computeInitials(name: string, email: string): string {
  const cleanName = name.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const cleanEmail = email.trim();
  return (cleanEmail.slice(0, 2) || "SY").toUpperCase();
}

export function signSessionToken(
  user: AuthUser,
  secretOverride?: string,
  nowMs = Date.now()
): string {
  const secret = getSessionSecret(secretOverride);
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      email: user.email,
      name: user.name,
      avatarInitials: user.avatarInitials,
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      exp: nowMs + SESSION_TTL_MS,
    }),
    "utf8"
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string,
  secretOverride?: string,
  nowMs = Date.now()
): AuthUser | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const secret = getSessionSecret(secretOverride);
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest();

  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, "base64url");
  } catch {
    return null;
  }

  if (
    actualSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(actualSig, expectedSig)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as Partial<AuthUser> & { exp?: number };
    if (
      typeof parsed.id !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.avatarInitials !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (nowMs > parsed.exp) return null;
    const avatarUrl =
      typeof parsed.avatarUrl === "string" && parsed.avatarUrl.startsWith("https://")
        ? parsed.avatarUrl
        : null;
    return {
      id: parsed.id,
      email: parsed.email,
      name: parsed.name,
      avatarInitials: parsed.avatarInitials,
      ...(avatarUrl ? { avatarUrl } : {}),
    };
  } catch {
    return null;
  }
}

export function parseCookies(
  cookieHeader: string | undefined
): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSessionCookie(token: string, isProd: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookie(isProd: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

function mapNeonAuthError(status: number, bodyText: string): AuthServiceError {
  try {
    const parsed = JSON.parse(bodyText) as { message?: string; code?: string };
    const msg = parsed.message ?? "";
    if (
      status === 422 ||
      parsed.code === "USER_ALREADY_EXISTS" ||
      msg.toLowerCase().includes("already exists")
    ) {
      return new AuthServiceError("An account with this email already exists", 409);
    }
    if (msg.toLowerCase().includes("password") && msg.toLowerCase().includes("short")) {
      return new AuthServiceError("Password must be at least 8 characters", 400);
    }
    if (status === 401 || msg.toLowerCase().includes("invalid email or password")) {
      return new AuthServiceError("Incorrect email or password", 401);
    }
    if (msg) {
      return new AuthServiceError(msg, status >= 400 && status < 500 ? status : 400);
    }
  } catch {
    // ignore JSON parse error
  }
  if (status === 401) {
    return new AuthServiceError("Incorrect email or password", 401);
  }
  return new AuthServiceError("Authentication failed. Please try again.", 400);
}

export function createNeonAuthService(
  baseUrl = DEFAULT_NEON_AUTH_BASE_URL,
  jwksUrl = DEFAULT_NEON_AUTH_JWKS_URL
): NeonAuthService {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const jwks = createRemoteJWKSet(new URL(jwksUrl));

  return {
    async signUpWithEmail({ name, email, password, origin }) {
      const res = await fetch(`${cleanBase}/sign-up/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin || "https://synqronize-58ae5e317e4c.herokuapp.com",
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        throw mapNeonAuthError(res.status, text);
      }
      const data = JSON.parse(text) as {
        user?: { id?: string; email?: string; name?: string };
      };
      if (!data.user?.email) {
        throw new AuthServiceError("Neon Auth did not return a user", 502);
      }
      return {
        id: data.user.id ?? data.user.email,
        email: data.user.email.toLowerCase(),
        name: data.user.name || name.trim() || data.user.email,
      };
    },

    async signInWithEmail({ email, password, origin }) {
      const res = await fetch(`${cleanBase}/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin || "https://synqronize-58ae5e317e4c.herokuapp.com",
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        throw mapNeonAuthError(res.status, text);
      }
      const data = JSON.parse(text) as {
        user?: { id?: string; email?: string; name?: string };
      };
      if (!data.user?.email) {
        throw new AuthServiceError("Neon Auth did not return a user", 502);
      }
      return {
        id: data.user.id ?? data.user.email,
        email: data.user.email.toLowerCase(),
        name: data.user.name || data.user.email.split("@")[0] || "Student",
      };
    },

    async verifyNeonJwt(jwt: string) {
      try {
        const { payload } = await jwtVerify(jwt, jwks);
        const email =
          typeof payload.email === "string"
            ? payload.email.trim().toLowerCase()
            : "";
        if (!email) {
          throw new AuthServiceError("Token missing email claim", 401);
        }
        const name =
          typeof payload.name === "string" && payload.name.trim()
            ? payload.name.trim()
            : email.split("@")[0] || "Student";
        const id = typeof payload.sub === "string" ? payload.sub : email;
        const rawImage =
          typeof payload.image === "string"
            ? payload.image.trim()
            : typeof payload.picture === "string"
              ? payload.picture.trim()
              : "";
        const avatarUrl = rawImage.startsWith("https://") ? rawImage : null;
        return { id, email, name, avatarUrl };
      } catch (err) {
        if (err instanceof AuthServiceError) throw err;
        throw new AuthServiceError("Invalid or expired auth token", 401);
      }
    },

    async verifySessionVerifier(verifier: string, origin?: string) {
      const res = await fetch(
        `${cleanBase}/get-session?neon_auth_session_verifier=${encodeURIComponent(verifier)}`,
        {
          method: "GET",
          headers: {
            Origin: origin || "https://synqronize-58ae5e317e4c.herokuapp.com",
          },
        }
      );
      if (!res.ok) {
        throw new AuthServiceError(
          "Could not verify Google sign-in session. Please try again.",
          401
        );
      }
      const headerJwt = res.headers.get("set-auth-jwt");
      if (headerJwt) {
        return this.verifyNeonJwt(headerJwt);
      }
      const data = (await res.json().catch(() => null)) as {
        user?: { id?: string; email?: string; name?: string; image?: string | null };
      } | null;
      if (!data?.user?.email) {
        throw new AuthServiceError(
          "Could not verify Google sign-in session. Please try again.",
          401
        );
      }
      const email = data.user.email.trim().toLowerCase();
      const name = data.user.name?.trim() || email.split("@")[0] || "Student";
      const rawImage = typeof data.user.image === "string" ? data.user.image.trim() : "";
      const avatarUrl = rawImage.startsWith("https://") ? rawImage : null;
      return {
        id: data.user.id ?? email,
        email,
        name,
        avatarUrl,
      };
    },
  };
}

export async function verifyNeonSessionToken(
  prisma: PrismaClient,
  sessionToken: string
): Promise<NeonAuthIdentity | null> {
  if (!sessionToken || typeof sessionToken !== "string") return null;
  try {
    const rows = await prisma.$queryRaw<
      Array<{ id: string; email: string; name: string | null; image: string | null }>
    >`
      SELECT u.id, u.email, u.name, u.image
      FROM neon_auth."session" s
      JOIN neon_auth."user" u ON u.id = s."userId"
      WHERE s.token = ${sessionToken} AND s."expiresAt" > NOW()
      LIMIT 1
    `;
    const row = rows[0];
    if (!row?.email) return null;
    const email = row.email.trim().toLowerCase();
    const rawImage = typeof row.image === "string" ? row.image.trim() : "";
    const avatarUrl = rawImage.startsWith("https://") ? rawImage : null;
    return {
      id: row.id,
      email,
      name: row.name?.trim() || email.split("@")[0] || "Student",
      avatarUrl,
    };
  } catch {
    return null;
  }
}

export async function syncAuthenticatedUser(
  prisma: PrismaClient,
  input: { email: string; name: string; avatarUrl?: string | null }
): Promise<AuthUser> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email.split("@")[0] || "Student";
  const avatarInitials = computeInitials(name, email);
  const avatarUrl =
    typeof input.avatarUrl === "string" && input.avatarUrl.startsWith("https://")
      ? input.avatarUrl
      : undefined;

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      avatarInitials,
      ...(avatarUrl ? { avatarUrl } : {}),
    },
    create: {
      email,
      name,
      avatarInitials,
      avatarUrl: avatarUrl ?? null,
    },
  });

  // Auto-claim any pending email-scoped course invites for this user
  const pendingInvites = await prisma.courseInvite.findMany({
    where: {
      email,
      acceptedAt: null,
    },
  });

  for (const invite of pendingInvites) {
    await prisma.courseMember.upsert({
      where: {
        courseId_userId: {
          courseId: invite.courseId,
          userId: user.id,
        },
      },
      update: {},
      create: {
        courseId: invite.courseId,
        userId: user.id,
        role: "MEMBER",
      },
    });
    await prisma.courseInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarInitials: user.avatarInitials,
    avatarUrl: user.avatarUrl ?? null,
  };
}
