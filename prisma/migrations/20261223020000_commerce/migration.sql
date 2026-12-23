BEGIN;

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "constraints" JSONB NOT NULL DEFAULT '{}',

    CHECK ("version" >= 0 AND jsonb_typeof("constraints") = 'object'),
    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "cartId" UUID NOT NULL,
    "dishId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CHECK ("quantity" BETWEEN 1 AND 20),
    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("cartId","dishId")
);

-- CreateTable
CREATE TABLE "order_confirmations" (
    "digest" CHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "cartVersion" INTEGER NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "stage" INTEGER NOT NULL,
    "payable" INTEGER NOT NULL,
    "profileHash" CHAR(64) NOT NULL,
    "contentsHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CHECK ("digest" ~ '^[a-f0-9]{64}$' AND "cartVersion" > 0 AND "payable" > 0),
    CHECK ("stage" = 1 OR ("stage" = 2 AND "payable" > 2000)),
    CHECK ("consumedAt" IS NULL OR ("revokedAt" IS NULL AND "consumedAt" < "expiresAt")),
    CONSTRAINT "order_confirmations_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "cartVersion" INTEGER NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "restaurantName" TEXT NOT NULL,
    "city" "City" NOT NULL,
    "address" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "locationSource" TEXT NOT NULL,
    "etaMinutes" INTEGER NOT NULL,
    "payable" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "timings" INTEGER[] NOT NULL,
    CHECK ("cartVersion" > 0 AND "payable" > 0 AND "etaMinutes" > 0),
    CHECK ("locationSource" IN ('user','city') AND "lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    CHECK (cardinality("timings") = 4 AND array_position("timings", NULL) IS NULL AND
           0 < "timings"[1] AND "timings"[1] < "timings"[2] AND
           "timings"[2] < "timings"[3] AND "timings"[3] < "timings"[4]),

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "orderId" UUID NOT NULL,
    "dishId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineTotal" INTEGER NOT NULL,

    CHECK ("quantity" BETWEEN 1 AND 20 AND "unitPrice" > 0 AND "lineTotal" = "unitPrice" * "quantity"),
    CONSTRAINT "order_items_pkey" PRIMARY KEY ("orderId","dishId")
);

-- CreateTable
CREATE TABLE "order_events" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "carts_userId_key" ON "carts"("userId");

-- CreateIndex
CREATE INDEX "order_confirmations_cartId_cartVersion_idx" ON "order_confirmations"("cartId", "cartVersion");

-- CreateIndex
CREATE INDEX "order_confirmations_expiresAt_idx" ON "order_confirmations"("expiresAt");

-- CreateIndex
CREATE INDEX "orders_userId_createdAt_id_idx" ON "orders"("userId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_cartId_cartVersion_key" ON "orders"("cartId", "cartVersion");

-- CreateIndex
CREATE UNIQUE INDEX "order_events_orderId_status_key" ON "order_events"("orderId", "status");

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Progress is appended to the timeline. Historical purchase facts never change.
CREATE FUNCTION protect_purchase_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Purchase snapshots are immutable';
END;
$$;
CREATE TRIGGER immutable_orders BEFORE UPDATE OR DELETE ON orders
FOR EACH ROW EXECUTE FUNCTION protect_purchase_snapshot();
CREATE TRIGGER immutable_order_items BEFORE UPDATE OR DELETE ON order_items
FOR EACH ROW EXECUTE FUNCTION protect_purchase_snapshot();

COMMIT;
