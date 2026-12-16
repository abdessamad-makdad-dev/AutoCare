export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  if (method !== 'GET') headers['X-AutoCare-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method, headers, signal, credentials: 'same-origin', body: JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Impossible de joindre AutoCare. Réessayez dans un instant.');
  }

  if (response.status === 204) return null;

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.message ?? 'Le service est momentanément indisponible.'), {
      status: response.status,
      fields: data?.fields ?? {},
    });
  }

  return data;
}
