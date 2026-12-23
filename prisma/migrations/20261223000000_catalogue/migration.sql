BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "City" AS ENUM ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune');

-- CreateEnum
CREATE TYPE "VegType" AS ENUM ('veg', 'egg', 'nonveg');

-- CreateEnum
CREATE TYPE "Allergen" AS ENUM ('dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut');

-- CreateTable
CREATE TABLE "restaurants" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" "City" NOT NULL,
    "cuisine" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,
    "open_hours" TEXT NOT NULL,
    "is_open" BOOLEAN NOT NULL,
    "price_band" INTEGER NOT NULL,

    CONSTRAINT "restaurants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "restaurant_id_format" CHECK ("id" ~ '^R[0-9]{3}$'),
    CONSTRAINT "restaurant_labels" CHECK (length("name") > 0 AND length("cuisine") > 0 AND length("open_hours") > 0),
    CONSTRAINT "restaurant_location" CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    CONSTRAINT "restaurant_rating" CHECK ("rating" BETWEEN 0 AND 5),
    CONSTRAINT "restaurant_price_band" CHECK ("price_band" BETWEEN 1 AND 4)
);

-- CreateTable
CREATE TABLE "dishes" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "veg_type" "VegType" NOT NULL,
    "jain_friendly" BOOLEAN NOT NULL,
    "spice_level" INTEGER NOT NULL,
    "allergens" "Allergen"[] NOT NULL,
    "price" INTEGER NOT NULL,
    "prep_minutes" INTEGER NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "dishes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dish_id_format" CHECK ("id" ~ '^D[0-9]{4}$'),
    CONSTRAINT "dish_name" CHECK (length("name") > 0),
    CONSTRAINT "dish_spice" CHECK ("spice_level" BETWEEN 0 AND 5),
    CONSTRAINT "dish_price" CHECK ("price" > 0),
    CONSTRAINT "dish_prep" CHECK ("prep_minutes" > 0),
    CONSTRAINT "dish_rating" CHECK ("rating" BETWEEN 0 AND 5),
    CONSTRAINT "dish_allergens" CHECK (array_position("allergens", NULL) IS NULL)
);

-- CreateIndex
CREATE INDEX "restaurants_city_is_open_idx" ON "restaurants"("city", "is_open");

-- CreateIndex
CREATE INDEX "dishes_restaurant_id_id_idx" ON "dishes"("restaurant_id", "id");

-- AddForeignKey
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
