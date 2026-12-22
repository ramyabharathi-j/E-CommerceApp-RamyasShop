import type { AuthUser } from '../auth/jwt.js';
import type { Lang } from '../i18n/messages.js';

declare global {
  namespace Express {
    interface Request {
      /** Language of the answer, from the Accept-Language header. */
      lang: Lang;
      /** Set when the request carries a valid token. */
      user?: AuthUser;
    }
  }
}

export {};
