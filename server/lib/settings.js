import { loginMaxAttempts } from './config.js';
import { db, id } from './store.js';

export const DEFAULT_SETTINGS = {
  maintenanceMode: false,
  maintenanceMessage: 'AssignTrack is down for maintenance. Please try again shortly.',
  allowRegistration: true,
  emailEnabled: true,
  sessionHours: 8,
  loginMaxAttempts,
  minPasswordLength: 8,
  sessionEpoch: 0,
};

// A single settings document lives in the "settings" collection so it is saved like everything else.
export function settings() {
  let current = db.settings.find((item) => item.id === 'main');
  if (!current) {
    current = { id: 'main', ...DEFAULT_SETTINGS };
    db.settings.push(current);
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) if (current[key] === undefined) current[key] = value;
  return current;
}

export const EDITABLE_SETTINGS = {
  maintenanceMode: (value) => Boolean(value),
  maintenanceMessage: (value) => String(value || '').slice(0, 200),
  allowRegistration: (value) => Boolean(value),
  emailEnabled: (value) => Boolean(value),
  sessionHours: (value) => Math.min(72, Math.max(1, Math.round(Number(value) || 8))),
  loginMaxAttempts: (value) => Math.min(50, Math.max(3, Math.round(Number(value) || 8))),
  minPasswordLength: (value) => Math.min(32, Math.max(6, Math.round(Number(value) || 8))),
};

export const newId = id;
