export interface IApiGetOptions {
  signal?: AbortSignal;
}

export async function apiGet<TBody>(path: string, options?: IApiGetOptions): Promise<TBody> {
  const response = await fetch(path, {
    headers: { 'X-Garage-Csrf': '1' },
    signal: options?.signal,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as TBody;
}