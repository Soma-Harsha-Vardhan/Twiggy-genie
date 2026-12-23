BEGIN;

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('registered', 'evaluation');

-- CreateEnum
CREATE TYPE "Diet" AS ENUM ('veg', 'jain', 'eggetarian', 'nonveg');

-- CreateEnum
CREATE TYPE "TokenPurpose" AS ENUM ('session', 'evaluation', 'mcp');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT,
    "accountType" "AccountType" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_name" CHECK (length(btrim("name")) BETWEEN 1 AND 100),
    CONSTRAINT "account_credentials" CHECK (
      ("accountType" = 'evaluation' AND "email" IS NULL AND "passwordHash" IS NULL)
      OR ("accountType" = 'registered' AND "email" IS NOT NULL AND "email" = lower(btrim("email"))
        AND length("email") BETWEEN 3 AND 254 AND "passwordHash" IS NOT NULL
        AND "passwordHash" LIKE '$argon2id$%')
    )
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "address" TEXT,
    "city" "City" NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "diet" "Diet" NOT NULL,
    "allergens" "Allergen"[] NOT NULL,
    "budget" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "profile_budget" CHECK ("budget" > 0),
    CONSTRAINT "profile_address" CHECK (length(btrim("address")) BETWEEN 1 AND 500),
    CONSTRAINT "profile_allergens" CHECK (array_position("allergens", NULL) IS NULL),
    CONSTRAINT "profile_coordinates" CHECK (
      ("lat" IS NULL AND "lng" IS NULL) OR
      ("lat" IS NOT NULL AND "lng" IS NOT NULL AND "lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180)
    )
);

-- CreateTable
CREATE TABLE "access_tokens" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "purpose" "TokenPurpose" NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "access_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "token_digest" CHECK ("digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "token_lifetime" CHECK ("expiresAt" > "createdAt"),
    CONSTRAINT "token_revocation" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_profiles_userId_key" ON "user_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_digest_key" ON "access_tokens"("digest");

-- CreateIndex
CREATE INDEX "access_tokens_userId_purpose_createdAt_idx" ON "access_tokens"("userId", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "access_tokens_expiresAt_idx" ON "access_tokens"("expiresAt");

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;

