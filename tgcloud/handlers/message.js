// Message handler: wires the real sdk into lib/flow.js.
// All logic lives there; this file only builds the dependencies.
// Config is imported as a namespace so a missing/extra key in the
// owner's local config.js can never break the compile.

import { api } from 'sdk';
import * as rawConfig from '../lib/config.js';
import * as store from '../lib/store.js';
import { resolveConfig } from '../lib/pure.js';
import { createFlow } from '../lib/flow.js';

const flow = createFlow({ api, store, cfg: resolveConfig(rawConfig) });

export default async function (message, ctx) {
  await flow.handleMessage(message);
}
