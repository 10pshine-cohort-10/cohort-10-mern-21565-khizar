import express from 'express';
import { createLogger } from './config/logger.js';
import { requestLogging } from './middleware/request-logging.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

/**
 * @param {{ logger?: import("pino").Logger, routes?: import("express").Router }} [options]
 * @returns {import("express").Express}
 */
export function createApp({ logger = createLogger(), routes } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogging(logger));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_request, response) => {
    response
      .set('Cache-Control', 'no-store')
      .status(200)
      .json({ status: 'ok' });
  });

  if (routes) app.use('/api', routes);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
