// Express application setup
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const compression = require('compression');
const { errorHandler, notFound } = require('./middlewares/errorHandler');
const { generalLimiter } = require('./middlewares/rateLimiter');
const logger = require('./utils/logger');

// Initialize express app
const app = express();

// Trust proxy - Important for rate limiting behind reverse proxy
app.set('trust proxy', 1);

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// CORS configuration
const normalizeOrigin = (url) => url.trim().replace(/\/+$/, '').toLowerCase();

// FRONTEND_URL plus its www / non-www twin, any extra origins listed in
// CORS_ORIGINS (comma-separated), and local dev servers.
const allowedOrigins = new Set(
  [
    process.env.FRONTEND_URL,
    ...(process.env.CORS_ORIGINS || '').split(','),
    'http://localhost:5173',
    'http://localhost:3000',
  ]
    .filter((url) => url && url.trim())
    .map(normalizeOrigin)
    .flatMap((origin) => {
      const twin = origin.includes('://www.')
        ? origin.replace('://www.', '://')
        : origin.replace('://', '://www.');
      return origin.startsWith('http://localhost') ? [origin] : [origin, twin];
    })
);

// Vercel production and preview deployments of the frontend project, e.g.
// https://recyclemydeviceuk.vercel.app and
// https://recyclemydeviceuk-<hash>-recyclemydeviceuk.vercel.app
const vercelOriginPattern = /^https:\/\/recyclemydeviceuk(-[a-z0-9-]+-recyclemydeviceuk)?\.vercel\.app$/;

const isAllowedOrigin = (origin) => {
  const normalized = normalizeOrigin(origin);
  return allowedOrigins.has(normalized) || vercelOriginPattern.test(normalized);
};

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, Postman, server-to-server)
    if (!origin || isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    // Don't throw: an error here turns every request from an unknown origin
    // into a 500. Omitting the CORS headers is enough for the browser to block it.
    logger.warn(`CORS blocked origin: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  optionsSuccessStatus: 200,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
};

app.use(cors(corsOptions));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Data sanitization against NoSQL injection
app.use(mongoSanitize());

// Compression middleware
app.use(compression());

// HTTP request logger - Use morgan with winston
app.use(morgan('combined', {
  stream: {
    write: (message) => logger.http(message.trim())
  }
}));

// Rate limiting - DISABLED
// app.use('/api', generalLimiter);

// API routes
app.use('/api', require('./routes'));

// Root route
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Recycle My Device API',
    version: '1.0.0',
    endpoints: {
      health: '/api/health',
      admin: '/api/admin',
      customer: '/api/customer',
      recycler: '/api/recycler',
      auth: '/api/auth',
    },
    documentation: process.env.API_DOCS_URL || '/api/docs',
  });
});

// 404 handler - Must be after all routes
app.use(notFound);

// Error handling middleware - Must be last
app.use(errorHandler);

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  logger.error('UNHANDLED REJECTION! Shutting down...', err);
  process.exit(1);
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  logger.error('UNCAUGHT EXCEPTION! Shutting down...', err);
  process.exit(1);
});

module.exports = app;
