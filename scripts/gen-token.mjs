// Prints one long random owner token. Run it yourself, paste it into the Pages secret OWNER_TOKEN, keep a copy in your password manager.
import { randomBytes } from 'node:crypto';
console.log(randomBytes(32).toString('base64url'));
