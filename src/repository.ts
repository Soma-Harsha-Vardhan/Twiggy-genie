import { loadMenu, type Dish, type Menu, type Restaurant } from "./catalogue.js";

// Asynchronous methods let a database adapter replace the in-memory implementation.
export interface MenuRepository {
  listRestaurants(): Promise<Restaurant[]>;
  findRestaurant(id: string): Promise<Restaurant | undefined>;
  listDishes(restaurantId: string): Promise<Dish[]>;
  getMenu(): Promise<Menu>;
}

export function createJsonRepository(directory?: string): MenuRepository {
  const menu = loadMenu(directory);
  const byId = new Map(menu.restaurants.map((row) => [row.id, row]));
  return {
    async listRestaurants() { return menu.restaurants; },
    async findRestaurant(id) { return byId.get(id); },
    async listDishes(id) { return menu.dishes.filter((dish) => dish.restaurant_id === id); },
    async getMenu() { return menu; },
  };
}
