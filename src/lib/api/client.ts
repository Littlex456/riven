import { auth } from '../firebase/client';

function statusFallbackMessage(status: number): string {
  switch (status) {
    case 400:
      return 'The request could not be processed. Please check your input and try again.';
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested item or service endpoint was not found.';
    case 408:
      return 'The request timed out. Please try again.';
    case 413:
      return 'That file or message is too large to send.';
    case 429:
      return 'Too many requests right now. Please wait a moment and try again.';
    case 502:
    case 504:
      return 'The server took too long to respond. Please try again in a moment.';
    case 503:
      return 'This service is temporarily unavailable. Please try again shortly.';
    default:
      return status >= 500
        ? 'Something went wrong on our server. Please try again in a moment.'
        : `Request failed (error ${status}). Please try again.`;
  }
}

async function sendWithToken(path: string, init: RequestInit | undefined, forceRefresh: boolean) {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken(forceRefresh);
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    return await fetch(path, {
      ...init,
      headers,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You appear to be offline. Reconnect to the internet and try again.');
    }
    throw new Error('Could not reach the RIVEN server. Please check your connection and try again.');
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response = await sendWithToken(path, init, false);

  // If the cached ID token had stale verification or expiry claims, force-refresh once
  if ((response.status === 401 || response.status === 403) && auth.currentUser) {
    response = await sendWithToken(path, init, true);
  }

  if (!response.ok) {
    let errorMessage = statusFallbackMessage(response.status);
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = (await response.json()) as { error?: string; message?: string };
        if (typeof payload?.error === 'string' && payload.error.trim().length > 0) {
          errorMessage = payload.error;
        } else if (typeof payload?.message === 'string' && payload.message.trim().length > 0) {
          errorMessage = payload.message;
        }
      }
    } catch {
      // Keep clean status fallback when server returns non-JSON (e.g. HTML error page)
    }
    throw new Error(errorMessage);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Received an unexpected response from the server. Please try again.');
  }

  return (await response.json()) as T;
}
