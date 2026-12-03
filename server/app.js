import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import coreRouter from './core/router.js';
import { authenticate } from './core/auth.js';
import domainRouter from './domain/router.js';

const app = express();
app.disable('x-powered-by');
app.set('query parser', 'simple');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'https:'],
        'upgrade-insecure-requests':
          process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
  }),
);
const origins = (
  process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((s) => s.trim());
app.use(
  '/api',
  (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && !origins.includes(origin))
      return res
        .status(403)
        .json({ message: 'This website cannot access the dairy.' });
    res.set('Cache-Control', 'no-store');
    next();
  },
  cors({ origin: origins, credentials: true }),
  rateLimit({
    windowMs: 60000,
    limit: 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many requests. Try again in a minute.' },
  }),
);
app.use(express.json({ limit: '3mb' }), cookieParser());
app.get('/api/health', (_req, res) => {
  const ok = mongoose.connection.readyState === 1;
  res
    .status(ok ? 200 : 503)
    .json({ status: ok ? 'ready' : 'database unavailable' });
});
app.use('/api', coreRouter);
app.use('/api', authenticate, domainRouter);
app.use('/api', (_req, res) =>
  res.status(404).json({ message: 'This API route does not exist.' }),
);
const dist = fileURLToPath(new URL('../client/dist/', import.meta.url));
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get('*', (req, res, next) =>
    req.accepts('html') ? res.sendFile(path.join(dist, 'index.html')) : next(),
  );
}
app.use((err, _req, res, _next) => {
  let status = Number(err.status || err.statusCode) || 500;
  let message = err.message;
  if (err.name === 'ZodError') {
    status = 400;
    message = err.issues
      .map((i) => [i.path.join('.'), i.message].filter(Boolean).join(' '))
      .join('. ');
  }
  if (err.code === 11000) {
    status = 409;
    message = 'This record already exists.';
  }
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    status = 400;
    message = 'Check the values you entered.';
  }
  if (status >= 500) {
    console.error('Dairy request failed', err.name, err.code || '');
    message = 'The request could not be completed. Please try again.';
  }
  res.status(status).json({ message, error: message });
});
export default app;
