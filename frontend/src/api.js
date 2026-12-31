import { useEffect, useState } from 'react';
import { sampleResponse } from './demo.js';

async function getJson(path, signal) {
  if (import.meta.env.MODE === 'demo') {
    return sampleResponse(path);
  }
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });

  if (!response.ok) {
    if (response.status === 404 && path.startsWith('/api/runs/')) {
      throw new Error('This run could not be found.');
    }
    throw new Error(`The local API returned HTTP ${response.status}.`);
  }

  try {
    return await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('The local API did not return valid JSON.');
  }
}

export function useApi(path) {
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(null);
  const key = `${attempt}:${path}`;

  useEffect(() => {
    const controller = new AbortController();
    getJson(path, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResponse({ key, data });
      },
      (error) => {
        if (!controller.signal.aborted) {
          setResponse({
            key,
            error: error instanceof TypeError
              ? (import.meta.env.MODE === 'demo'
                ? 'Reload the page to try the example again.'
                : 'The local API could not be reached. Check that the backend is running.')
              : error.message,
          });
        }
      },
    );
    return () => controller.abort();
  }, [key, path]);

  return {
    ...(response?.key === key ? response : { loading: true }),
    retry: () => setAttempt((value) => value + 1),
  };
}
