// Callback handler: wires the real sdk into lib/flow.js.
// Decision buttons only work for the owner inside the control group;
// archive messages never carry buttons.

import { api } from 'sdk';
import * as rawConfig from '../lib/config.js';
import * as store from '../lib/store.js';
import { resolveConfig } from '../lib/pure.js';
import { createFlow } from '../lib/flow.js';

const flow = createFlow({ api, store, cfg: resolveConfig(rawConfig) });

export default async function (query, ctx) {
  await flow.handleCallback(query);
}
