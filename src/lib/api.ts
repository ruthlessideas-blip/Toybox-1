import { editKeyFor } from './my-trips';

interface Options {
  slug?: string; // sends this trip's owner key
  method?: string;
  json?: unknown;
  body?: Blob;
}

export async function api<T = unknown>(path: string, { slug, method, json, body }: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const key = slug && editKeyFor(slug);
  if (key) headers.Authorization = `Bearer ${key}`;
  if (json) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method, headers, body: json ? JSON.stringify(json) : body }).catch(() => {
    throw new Error('No connection. Check your internet and try again.');
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
  return data as T;
}
