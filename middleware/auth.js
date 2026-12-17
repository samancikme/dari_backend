const jwt = require('jsonwebtoken');
// config.js loads .env, so it must be required before JWT_SECRET is read.
require('../config');

const DEMO_TOKEN = 'demo-nurse-token-vito-2026';

// Public development-only defaults. They are visible in the repository/README,
// so they must never sign tokens in production.
const DEV_DEFAULT_SECRET = 'vitocube_secret_key_2026';
const PLACEHOLDER_SECRETS = [DEV_DEFAULT_SECRET, 'your_jwt_secret_key_here', 'your_secret_key_here'];

/**
 * Decides which secret signs/verifies JWTs.
 * In production JWT_SECRET is mandatory (and must not be a known public value),
 * otherwise this throws and the server refuses to start.
 */
function resolveJwtSecret(env = process.env) {
  const secret = env.JWT_SECRET;

  if (env.NODE_ENV === 'production') {
    if (!secret || !secret.trim()) {
      throw new Error('JWT_SECRET is required when NODE_ENV=production. Refusing to start.');
    }
    if (PLACEHOLDER_SECRETS.includes(secret)) {
      throw new Error('JWT_SECRET is set to a public example value. Use a long random secret in production. Refusing to start.');
    }
    return secret;
  }

  if (!secret) {
    if (env.NODE_ENV !== 'test') {
      console.warn('[Auth] Warning: JWT_SECRET is not set. Using the public development default (never do this in production).');
    }
    return DEV_DEFAULT_SECRET;
  }
  return secret;
}

const JWT_SECRET = resolveJwtSecret();

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Access denied. Nurse authentication token is missing.'
    });
  }

  try {
    // The demo token is a public, hard-coded credential: development/test only.
    if (token === DEMO_TOKEN && process.env.NODE_ENV !== 'production') {
      req.nurse = {
        username: 'nurse.elena',
        fullName: 'Elena Rostova, RN',
        badgeId: 'RN-9402',
        role: 'Head Nurse',
        ward: 'Ward 4B - Cardiology'
      };
      return next();
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    req.nurse = decoded;
    next();
  } catch (err) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: 'Session expired or invalid authentication token.'
    });
  }
}

module.exports = { authenticateToken, JWT_SECRET, resolveJwtSecret, DEMO_TOKEN };
