// node --import ./tools/brush/register.mjs tools/brush/<script>.ts
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
