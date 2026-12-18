import helmet from 'helmet';
import { browserPolicy } from './middleware/security.js';
import express from 'express';
import { AppError } from './errors/app-error.js';
import { createLogger } from './config/logger.js';
import { requestLogging } from './middleware/request-logging.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

/**
 * @param {{ clientOrigin?: string, trustedProxyIp?: string, logger?: import("pino").Logger, routes?: import("express").Router, isReady?: () => Promise<boolean> }} [options]
 * @returns {import("express").Express}
 */
export function createApp({
  clientOrigin = 'http://127.0.0.1:5173',
  trustedProxyIp,
  logger = createLogger(),
  routes,
  isReady = async () => false,
} = {}) {
  const app = express();
  if (trustedProxyIp) app.set('trust proxy', trustedProxyIp);
  app.disable('x-powered-by');
  app.use(requestLogging(logger));
  app.use(helmet());
  app.use('/api', browserPolicy(clientOrigin));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_request, response) => {
    response
      .set('Cache-Control', 'no-store')
      .status(200)
      .json({ status: 'ok' });
  });

  app.get('/api/ready', async (_request, response) => {
    if (!(await isReady())) throw new AppError('DATABASE_UNAVAILABLE');
    response.set('Cache-Control', 'no-store').json({ status: 'ready' });
  });

  if (routes) app.use('/api', routes);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
