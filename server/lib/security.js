// Lets the attempt counters live in the database (so a restart does not clear lock-outs).
export function persistentMap(getList, onChange) {
  return {
    get: (key) => getList().find((item) => item.id === key)?.times,
    set: (key, times) => {
      const list = getList();
      const found = list.find((item) => item.id === key);
      if (found) { if (found.times.length === times.length && found.times.at(-1) === times.at(-1)) return; found.times = times; } else list.push({ id: key, times });
      onChange();
    },
    delete: (key) => {
      const list = getList();
      const index = list.findIndex((item) => item.id === key);
      if (index >= 0) { list.splice(index, 1); onChange(); }
    },
  };
}

export function createAttemptLimiter({ windowMs = 15 * 60 * 1000, max = 8, attempts = new Map() } = {}) {
  const limit = () => (typeof max === 'function' ? max() : max);
  const recent = (key) => {
    const now = Date.now();
    const list = (attempts.get(key) || []).filter((time) => now - time < windowMs);
    if (list.length) attempts.set(key, list);
    else attempts.delete(key);
    return list;
  };
  return {
    blocked: (key) => recent(key).length >= limit(),
    retryAfterSeconds: (key) => {
      const list = recent(key);
      return list.length ? Math.max(1, Math.ceil((list[0] + windowMs - Date.now()) / 1000)) : 0;
    },
    fail: (key) => { const list = recent(key); list.push(Date.now()); attempts.set(key, list); },
    clear: (key) => attempts.delete(key),
  };
}

export const tooManyAttempts = (res, seconds) => {
  res.set('Retry-After', String(seconds));
  return res.status(429).json({ message: `Too many attempts. Please try again in ${Math.ceil(seconds / 60)} minute(s).` });
};

// Counts every request (used for register / forgot / reset).
export function rateLimit({ windowMs = 15 * 60 * 1000, max = 20 } = {}) {
  const limiter = createAttemptLimiter({ windowMs, max });
  return (req, res, next) => {
    const key = req.ip;
    if (limiter.blocked(key)) return tooManyAttempts(res, limiter.retryAfterSeconds(key));
    limiter.fail(key);
    return next();
  };
}

export const securityHeaders = (_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-site',
  });
  next();
};
