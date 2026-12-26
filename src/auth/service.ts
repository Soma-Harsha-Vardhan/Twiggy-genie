import { EventEmitter } from "node:events";
import type { Prisma, TokenPurpose } from "../generated/prisma/client.js";
import { authConfig } from "../config.js";
import { HttpError } from "../http/middleware.js";
import { hashPassword, matchesPassword, newToken, tokenDigest } from "./credentials.js";
import type { ProfileInput, ProfilePatch, Registration } from "./profile.js";

// Only the login query ever selects a password hash.
const safeUser = {
  id: true, name: true, email: true, accountType: true,
  profile: { select: {
    address: true, city: true, lat: true, lng: true, diet: true, allergens: true, budget: true,
  } },
} as const;
const metadata = { id: true, createdAt: true, expiresAt: true, revokedAt: true } as const;

function publicUser(row: Prisma.UserGetPayload<{ select: typeof safeUser }>) {
  if (!row.profile) throw new Error("Missing account profile");
  const { lat, lng, ...profile } = row.profile;
  const coordinates = lat === null || lng === null ? null : { lat, lng };
  return {
    id: row.id, name: row.name, email: row.email, accountType: row.accountType,
    profile: { ...profile, coordinates },
  };
}

function createProfile(input: ProfileInput) {
  const { address, city, coordinates, diet, allergens, budget } = input;
  return { city, diet, allergens, budget, address: address ?? null,
    lat: coordinates?.lat ?? null, lng: coordinates?.lng ?? null };
}

export type Identity = {
  tokenId: string;
  purpose: TokenPurpose;
  createdAt: Date;
  expiresAt: Date;
  user: ReturnType<typeof publicUser>;
};

export class AuthService {
  private readonly revoked = new EventEmitter();

  onRevoked(identity: Identity, close: () => void) {
    this.revoked.once(identity.tokenId, close);
    return () => this.revoked.off(identity.tokenId, close);
  }

  // Only /mcp can redeem a temporary delegation. The original login must still be valid.
  private readonly grants = new Map<string, { tokenId: string; expires: number }>();

  delegate(identity: Identity) {
    const { raw, digest } = newToken();
    this.grants.set(digest, { tokenId: identity.tokenId, expires: Date.now() + 30_000 });
    return { raw, revoke: () => this.grants.delete(digest) };
  }

  constructor(
    private readonly db: Prisma.TransactionClient,
    readonly config = authConfig(),
    private readonly now = () => new Date(),
  ) {}

  private issue(purpose: TokenPurpose) {
    const { raw, digest } = newToken();
    const createdAt = this.now();
    const expiresAt = new Date(createdAt.getTime() + this.config.ttlHours[purpose] * 3_600_000);
    return { raw, record: { digest, purpose, createdAt, expiresAt } };
  }

  async register(input: Registration) {
    const passwordHash = await hashPassword(input.password);
    try {
      // A single nested write creates the user and profile together.
      const row = await this.db.user.create({
        data: {
          name: input.name, email: input.email, passwordHash, accountType: "registered",
          profile: { create: createProfile(input.profile) },
        },
        select: safeUser,
      });
      return publicUser(row);
    } catch (error) {
      // The unique index also handles two simultaneous submissions.
      if (error instanceof Error && "code" in error && error.code === "P2002") {
        throw new HttpError(409, "EMAIL_IN_USE", "Email is already registered");
      }
      throw error;
    }
  }

  async login(email: string, password: string) {
    const row = await this.db.user.findUnique({
      where: { email, accountType: "registered" },
      select: { ...safeUser, passwordHash: true },
    });
    const valid = await matchesPassword(password, row?.passwordHash);
    if (!row || !valid) throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    const user = publicUser(row);
    const { raw, record } = this.issue("session");
    await this.db.accessToken.create({ data: { ...record, userId: user.id }, select: { id: true } });
    return { raw, user, expiresAt: record.expiresAt };
  }

  async evaluate(input: ProfileInput) {
    const { raw, record } = this.issue("evaluation");
    await this.db.user.create({
      data: {
        name: "Evaluation user", accountType: "evaluation",
        profile: { create: createProfile(input) },
        tokens: { create: record },
      },
      select: { id: true },
    });
    return raw;
  }

  async authenticate(raw: string, transport: "cookie" | "bearer" | "mcp"): Promise<Identity | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
    const digest = tokenDigest(raw);
    const grant = transport === "mcp" ? this.grants.get(digest) : undefined;
    if (grant && grant.expires <= Date.now()) return null;
    const token = await this.db.accessToken.findUnique({
      where: { ...(grant ? { id: grant.tokenId } : { digest }), revokedAt: null, expiresAt: { gt: this.now() } },
      select: { id: true, purpose: true, createdAt: true, expiresAt: true, user: { select: safeUser } },
    });
    if (!token?.user?.profile) return null;
    if (!grant && (transport === "cookie") !== (token.purpose === "session")) return null;
    if ((token.user.accountType === "evaluation") !== (token.purpose === "evaluation")) return null;
    return {
      user: publicUser(token.user), tokenId: token.id, purpose: token.purpose,
      createdAt: token.createdAt, expiresAt: token.expiresAt,
    };
  }

  async logout(identity: Identity) {
    await this.db.accessToken.updateMany({
      where: { id: identity.tokenId, userId: identity.user.id, revokedAt: null },
      data: { revokedAt: this.now() },
    });
    this.revoked.emit(identity.tokenId);
  }

  async updateProfile(identity: Identity, patch: ProfilePatch) {
    if (identity.purpose === "mcp") throw new HttpError(403, "FORBIDDEN", "Profile editing unavailable");
    const { name, coordinates, city, address, diet, allergens, budget } = patch;
    const update: Prisma.UserProfileUpdateWithoutUserInput = {};
    if (city !== undefined) update.city = city;
    if (address !== undefined) update.address = address;
    if (diet !== undefined) update.diet = diet;
    if (allergens !== undefined) update.allergens = allergens;
    if (budget !== undefined) update.budget = budget;
    if (coordinates !== undefined || (city !== undefined && city !== identity.user.profile.city)) {
      update.lat = coordinates?.lat ?? null;
      update.lng = coordinates?.lng ?? null;
    }
    const row = await this.db.user.update({
      where: { id: identity.user.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        profile: { update },
      },
      select: safeUser,
    });
    return publicUser(row);
  }

  private sessionOwner(identity: Identity) {
    if (identity.user.accountType !== "registered" || identity.purpose !== "session") {
      throw new HttpError(403, "FORBIDDEN", "Registered browser session required");
    }
    return identity.user.id;
  }

  async createPersonalToken(identity: Identity) {
    const userId = this.sessionOwner(identity);
    if (this.now().getTime() - identity.createdAt.getTime() >= 10 * 60_000) {
      throw new HttpError(403, "LOGIN_REQUIRED", "Log in again to create a personal token");
    }
    const { raw, record } = this.issue("mcp");
    const token = await this.db.accessToken.create({ data: { userId, ...record }, select: metadata });
    return { ...token, token: raw };
  }

  listPersonalTokens(identity: Identity) {
    return this.db.accessToken.findMany({
      where: { userId: this.sessionOwner(identity), purpose: "mcp" },
      select: metadata, orderBy: { createdAt: "desc" },
    });
  }

  async revokePersonalToken(identity: Identity, id: string) {
    const result = await this.db.accessToken.updateMany({
      where: { id, userId: this.sessionOwner(identity), purpose: "mcp", revokedAt: null },
      data: { revokedAt: this.now() },
    });
    if (!result.count) throw new HttpError(404, "TOKEN_NOT_FOUND", "Token not found");
    this.revoked.emit(id);
  }
}
