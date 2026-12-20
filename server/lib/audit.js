import { db, id, now } from './store.js';

const MAX_ENTRIES = 3000;

// Records who did what. `actor` is a user record (or null for system events).
export function audit(actor, action, details = '', req = null) {
  db.auditLogs.push({
    id: id('audit'),
    at: now(),
    actorId: actor?.id || null,
    actorName: actor?.name || 'System',
    role: actor?.role || 'system',
    action,
    details: String(details).slice(0, 300),
    ip: req?.ip || '',
  });
  if (db.auditLogs.length > MAX_ENTRIES) db.auditLogs.splice(0, db.auditLogs.length - MAX_ENTRIES);
}
