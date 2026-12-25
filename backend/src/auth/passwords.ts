import bcrypt from 'bcryptjs';
import { config } from '../config';

export const hashPassword = (password: string) => bcrypt.hash(password, config.bcryptCost);

// Compared against when the email is unknown, so timing does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', config.bcryptCost);

export function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  return bcrypt.compare(password, hash ?? DUMMY_HASH).then((ok) => ok && hash !== null);
}
