// Callback handler: no live buttons exist; legacy ones get a
// toast and their message deleted (see lib/flow.js).

import { api } from 'sdk';
import * as rawConfig from '../lib/config.js';
import * as store from '../lib/store.js';
import { resolveConfig } from '../lib/pure.js';
import { createFlow } from '../lib/flow.js';

const flow = createFlow({ api, store, cfg: resolveConfig(rawConfig) });

export default async function (query, ctx) {
  await flow.handleCallback(query);
}
