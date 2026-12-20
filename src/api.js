const API_ROOT = '/api';

export async function api(path, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_ROOT}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Request failed.');
  return data;
}

export async function login(credentials) {
  const { remember = false, ...loginCredentials } = credentials;
  const data = await api('/auth/login', { method: 'POST', body: JSON.stringify(loginCredentials) });
  logout();
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem('assigntrackToken', data.token);
  storage.setItem('assigntrackUser', JSON.stringify(data.user));
  return data.user;
}

export function getStoredToken() {
  return localStorage.getItem('assigntrackToken') || sessionStorage.getItem('assigntrackToken');
}

export function dashboardPath(role) {
  return `/${role}/dashboard`;
}

export function logout() {
  localStorage.removeItem('assigntrackToken');
  localStorage.removeItem('assigntrackUser');
  sessionStorage.removeItem('assigntrackToken');
  sessionStorage.removeItem('assigntrackUser');
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('assigntrackUser') || sessionStorage.getItem('assigntrackUser'));
  } catch {
    return null;
  }
}

// Downloads a file the API returns (CSV exports, backups). Sends the login token, which a plain link cannot.
export async function downloadFile(path, filename) {
  const response = await fetch(`${API_ROOT}${path}`, { headers: { Authorization: `Bearer ${getStoredToken()}` } });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Download failed.');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function updateStoredUser(user) {
  const storage = localStorage.getItem('assigntrackToken') ? localStorage : sessionStorage;
  storage.setItem('assigntrackUser', JSON.stringify(user));
}
