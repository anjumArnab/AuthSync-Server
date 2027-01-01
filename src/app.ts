import express from 'express';
import cors, { type CorsOptions } from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import healthRoutes from './routes/health';
import apiRoutes from './routes/api';
import { notFound, errorHandler } from './middleware/errorHandlers';

/**
 * CORS_ORIGINS is a comma-separated allow-list. Native mobile clients send no
 * Origin header and are unaffected. When unset, any origin is allowed outside
 * production (handy for Flutter web on localhost) and none in production.
 */
function corsOptions(): CorsOptions {
  const list = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (list.length > 0) return { origin: list, credentials: true };
  return { origin: process.env.NODE_ENV !== 'production', credentials: true };
}

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: '10mb' }));

  app.use(
    '/api/',
    rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 100, // per IP per window
      message: 'Too many requests from this IP, please try again later.',
    })
  );

  app.use('/health', healthRoutes);
  app.use('/api', apiRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
