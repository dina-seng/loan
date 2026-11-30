import { createApp } from '../apps/api/src/app.js';
import { assertConfig } from '../apps/api/src/config.js';

let app;

export default function handler(req, res) {
  if (!app) {
    assertConfig();
    app = createApp();
  }
  return app(req, res);
}
