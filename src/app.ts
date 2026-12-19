import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { appConfig } from './config/app.config.js';
import { corsOptions } from './config/cors.config.js';
import { env } from './config/env.config.js';
import { openApiDocument } from './routes/openapi.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import { requestIdMiddleware } from './middleware/request-id.middleware.js';
import { requestLoggerMiddleware } from './middleware/request-logger.middleware.js';
import { methodOverrideMiddleware } from './middleware/method-override.middleware.js';
import { apiLimiter } from './middleware/rate-limit.middleware.js';
import { apiRouter } from './routes/index.js';

/**
 * Builds the Express application without starting a server, so tests can
 * exercise it with supertest and server.ts owns the network lifecycle.
 */
export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', appConfig.trustProxy);

  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);
  app.use(helmet());

  // Apple's OAuth callback arrives as a cross-site form_post navigation with
  // Origin: https://appleid.apple.com — a browser redirect, not a
  // CORS-controlled fetch, so the origin allowlist must not reject it.
  const appleCallbackPath = `${appConfig.apiPrefix}/auth/oauth/apple/callback`;
  app.use((req, res, next) => {
    if (req.path === appleCallbackPath) return next();
    return cors(corsOptions)(req, res, next);
  });
  app.use(express.json({ limit: appConfig.jsonBodyLimit }));
  app.use(express.urlencoded({ extended: false, limit: appConfig.jsonBodyLimit }));

  if (appConfig.docs.enabled) {
    app.get(appConfig.docs.jsonPath, (_req, res) => {
      res.json(openApiDocument);
    });
    // Swagger UI ships inline scripts/styles, so relax CSP for the docs route only.
    app.use(
      appConfig.docs.uiPath,
      helmet({ contentSecurityPolicy: false }),
      swaggerUi.serve,
      swaggerUi.setup(openApiDocument, { customSiteTitle: `${appConfig.name} Docs` }),
    );
  }

  // Uploaded media (local-disk MediaStorage) — outside the API prefix.
  // Stored upload URLs contain a randomUUID per upload — content-addressed,
  // so immutable caching is safe (re-uploads always get a new URL).
  app.use(
    '/uploads',
    express.static(env.MEDIA_STORAGE_DIR, { maxAge: '30d', immutable: true }),
  );

  // Runs before routing: POST + X-HTTP-Method-Override becomes the real
  // method (WAF workaround — see method-override.middleware.ts).
  app.use(methodOverrideMiddleware);

  app.use(appConfig.apiPrefix, apiLimiter, apiRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
