import { guard } from './_lib/router.js';
export const onRequest = (c) => guard(c.request, c.env, () => c.next());
