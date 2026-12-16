import { apiRequest } from '../api.js';

export function authRequest(path, { body, signal } = {}) {
  return apiRequest(`auth/${path}`, { method: body ? 'POST' : 'GET', body, signal });
}
