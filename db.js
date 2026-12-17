const mongoose = require('mongoose');

/**
 * Connects to MongoDB.
 *
 * - development: if the URI is missing/'memory' or the connection fails, the
 *   server keeps running in in-memory mode.
 * - production: in-memory mode is never allowed (data would be lost silently).
 *   A missing/invalid URI or a failed connection logs the error and exits with 1.
 *
 * Returns true when connected, false when running in in-memory mode.
 * `connect`, `exit` and `logger` are injectable for tests.
 */
async function connectDatabase({
  uri,
  isProduction = process.env.NODE_ENV === 'production',
  connect = (u, opts) => mongoose.connect(u, opts),
  exit = (code) => process.exit(code),
  logger = console
} = {}) {
  const validUri = typeof uri === 'string' && uri !== 'memory' && uri.startsWith('mongodb');

  if (!validUri) {
    if (isProduction) {
      logger.error('[Database] FATAL: MONGODB_URI is required in production (must start with "mongodb"). Exiting.');
      exit(1);
      return false;
    }
    logger.log('[Database] High-Speed In-Memory Mode Active');
    return false;
  }

  try {
    await connect(uri, { serverSelectionTimeoutMS: 5000 });
    logger.log('[Database] Connected successfully to MongoDB');
    return true;
  } catch (err) {
    if (isProduction) {
      logger.error(`[Database] FATAL: MongoDB connection failed (${err.message}). In-memory fallback is disabled in production. Exiting.`);
      exit(1);
      return false;
    }
    logger.warn(`[Database] Warning: MongoDB connection failed (${err.message}). Resilient In-Memory Mode Active.`);
    return false;
  }
}

module.exports = { connectDatabase };
