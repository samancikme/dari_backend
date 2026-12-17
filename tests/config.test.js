const { resolveJwtSecret } = require('../middleware/auth');
const { connectDatabase } = require('../db');

describe('resolveJwtSecret', () => {
  it('throws in production when JWT_SECRET is not set', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET is required/);
    expect(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '' })).toThrow(/JWT_SECRET is required/);
    expect(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '   ' })).toThrow(/JWT_SECRET is required/);
  });

  it('throws in production when JWT_SECRET is a public example value', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'vitocube_secret_key_2026' })).toThrow();
    expect(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'your_jwt_secret_key_here' })).toThrow();
  });

  it('returns the configured secret in production', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'a-long-random-value' })).toBe('a-long-random-value');
  });

  it('keeps a development fallback outside production', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'test' })).toBeTruthy();
  });
});

describe('connectDatabase', () => {
  const makeDeps = (overrides = {}) => ({
    exit: jest.fn(),
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    ...overrides
  });

  it('production: exits with code 1 when the connection fails (no memory fallback)', async () => {
    const deps = makeDeps({ connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) });
    const ok = await connectDatabase({ uri: 'mongodb://db:27017/x', isProduction: true, ...deps });
    expect(ok).toBe(false);
    expect(deps.exit).toHaveBeenCalledWith(1);
    expect(deps.logger.error).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
  });

  it.each([[undefined], [''], ['memory'], ['http://not-mongo']])(
    'production: exits with code 1 when MONGODB_URI is %p',
    async (uri) => {
      const deps = makeDeps({ connect: jest.fn() });
      await connectDatabase({ uri, isProduction: true, ...deps });
      expect(deps.exit).toHaveBeenCalledWith(1);
      expect(deps.connect).not.toHaveBeenCalled();
    }
  );

  it('development: falls back to memory mode when the connection fails', async () => {
    const deps = makeDeps({ connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) });
    const ok = await connectDatabase({ uri: 'mongodb://db:27017/x', isProduction: false, ...deps });
    expect(ok).toBe(false);
    expect(deps.exit).not.toHaveBeenCalled();
    expect(deps.logger.warn).toHaveBeenCalled();
  });

  it('development: memory mode when no URI', async () => {
    const deps = makeDeps({ connect: jest.fn() });
    expect(await connectDatabase({ uri: 'memory', isProduction: false, ...deps })).toBe(false);
    expect(deps.exit).not.toHaveBeenCalled();
  });

  it('connects without exiting when the connection succeeds (production too)', async () => {
    const deps = makeDeps({ connect: jest.fn().mockResolvedValue() });
    expect(await connectDatabase({ uri: 'mongodb+srv://u:p@c/db', isProduction: true, ...deps })).toBe(true);
    expect(deps.exit).not.toHaveBeenCalled();
  });
});
