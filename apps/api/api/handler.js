import { createRuntime } from '../dist/runtime.js';

let ready;

async function start() {
  const { app } = await createRuntime();
  await app.ready();
  return app;
}

export default async function handler(request, response) {
  ready ??= start();
  const app = await ready;
  app.server.emit('request', request, response);
}
