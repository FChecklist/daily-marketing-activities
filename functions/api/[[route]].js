// Unreachable without a session: _middleware.js guards first; the router checks again.
import { handle } from '../_lib/router.js';
export const onRequest = (c) => handle(c.request, c.env);
