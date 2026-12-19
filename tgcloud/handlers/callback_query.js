// Callback handler: wires the real sdk into lib/flow.js.
// The only live buttons are the owner's report / ban actions in his
// private chat; legacy buttons delete their message with a toast.

import { api } from 'sdk';
import * as rawConfig from '../lib/config.js';
import * as store from '../lib/store.js';
import { resolveConfig } from '../lib/pure.js';
import { createFlow } from '../lib/flow.js';

const flow = createFlow({ api, store, cfg: resolveConfig(rawConfig) });

export default async function (query, ctx) {
  await flow.handleCallback(query);
}
