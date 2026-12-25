import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware';
import { parseInput, wrap } from '../http/errors';
import { restaurantId } from '../http/params';
import { menuFiltersSchema, searchFiltersSchema } from './schemas';
import { getAvailability, getMenu, getRestaurant, searchRestaurants } from './service';

export const catalogRouter = Router();

catalogRouter.use(requireAuth);

// The web UI shows descriptions; the AI tools never do (see catalog/service.ts).
const forUi = { withDescription: true };

catalogRouter.get(
  '/',
  wrap(async (req, res) => {
    const filters = parseInput(searchFiltersSchema, req.query);
    res.json(await searchRestaurants(currentUser(res), filters, forUi));
  }),
);

catalogRouter.get(
  '/:id',
  wrap(async (req, res) => {
    const id = parseInput(restaurantId, req.params.id);
    res.json(await getRestaurant(currentUser(res), id, forUi));
  }),
);

catalogRouter.get(
  '/:id/availability',
  wrap(async (req, res) => {
    res.json(await getAvailability(parseInput(restaurantId, req.params.id)));
  }),
);

catalogRouter.get(
  '/:id/menu',
  wrap(async (req, res) => {
    const id = parseInput(restaurantId, req.params.id);
    const filters = parseInput(menuFiltersSchema, req.query);
    res.json(await getMenu(currentUser(res), id, filters, forUi));
  }),
);
