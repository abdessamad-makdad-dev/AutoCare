import { useEffect, useState } from 'react';
import { apiRequest } from './api.js';

export function useApiResource(path, onSessionExpired) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ path, attempt, data });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error.status === 401) onSessionExpired();
      else setResult({ path, attempt, error });
    });
    return () => controller.abort();
  }, [path, attempt, onSessionExpired]);

  const current = result?.path === path && result.attempt === attempt ? result : null;
  return { data: current?.data, error: current?.error, reload: () => setAttempt((value) => value + 1) };
}
