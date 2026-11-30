export async function apiGet<TBody>(path: string): Promise<TBody> {
  const response = await fetch(path, { headers: { 'X-Garage-Csrf': '1' } });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as TBody;
}
