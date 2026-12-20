import jwt from 'jsonwebtoken';
import { JWT_SECRET } from './config.js';
import { db } from './store.js';
import { settings } from './settings.js';

export const fail = (res, status, message) => res.status(status).json({ message });
export const findUser = (userId) => db.users.find((user) => user.id === userId);
export const isFacultyId = (userId) => !userId || findUser(userId)?.role === 'faculty';

export const publicUser = (user) => {
  const safeUser = { ...user };
  delete safeUser.passwordHash;
  safeUser.hasPassword = Boolean(user.passwordHash);
  safeUser.isActivated = user.isActivated !== false;
  return safeUser;
};

export const accountIsUsable = (user) =>
  Boolean(user && user.suspended !== true && user.isActivated !== false && user.isActive !== false && user.active !== false && (user.role !== 'faculty' || user.isAuthorized === true));

export const signToken = (user) =>
  jwt.sign({ id: user.id, role: user.role, tv: user.tokenVersion || 0, ep: settings().sessionEpoch }, JWT_SECRET, { expiresIn: `${settings().sessionHours}h` });

export function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return fail(res, 401, 'Authentication required.');
  try {
    const claims = jwt.verify(token, JWT_SECRET);
    const user = findUser(claims.id);
    if (user?.suspended === true) return fail(res, 401, `Your account is suspended${user.suspendedReason ? `: ${user.suspendedReason}` : '.'}`);
    if (user && ((claims.tv || 0) !== (user.tokenVersion || 0) || (claims.ep || 0) !== settings().sessionEpoch)) return fail(res, 401, 'You were signed out. Please log in again.');
    if (user && user.role !== 'admin' && settings().maintenanceMode) return fail(res, 503, settings().maintenanceMessage);
    if (!accountIsUsable(user)) return fail(res, 401, 'Your account is currently inactive. Please contact the administrator.');
    req.user = { id: user.id, role: user.role };
    return next();
  } catch {
    return fail(res, 401, 'Your session has expired.');
  }
}

export const allow = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : fail(res, 403, 'You are not authorized to access this page.'));
