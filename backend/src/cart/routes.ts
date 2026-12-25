import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware';
import { parseInput, wrap } from '../http/errors';
import { dishId } from '../http/params';
import { setItemSchema } from './schemas';
import { clearCart, getCartView, setCartItem } from './service';

export const cartRouter = Router();

cartRouter.use(requireAuth);

cartRouter.get(
  '/',
  wrap(async (_req, res) => {
    res.json({ cart: await getCartView(currentUser(res)) });
  }),
);

cartRouter.put(
  '/items',
  wrap(async (req, res) => {
    const input = parseInput(setItemSchema, req.body);
    res.json({ cart: await setCartItem(currentUser(res), input) });
  }),
);

cartRouter.delete(
  '/items/:dishId',
  wrap(async (req, res) => {
    const id = parseInput(dishId, req.params.dishId);
    res.json({ cart: await setCartItem(currentUser(res), { dish_id: id, quantity: 0, mode: 'set', replace_cart: false }) });
  }),
);

cartRouter.delete(
  '/',
  wrap(async (_req, res) => {
    res.json({ cart: await clearCart(currentUser(res)) });
  }),
);
