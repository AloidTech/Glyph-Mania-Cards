/**
 * Resolves static & ML model asset URLs so large binary shards or datasets
 * can be served from external CDN / Firebase Storage hosting at runtime
 * via `VITE_EXTERNAL_ASSET_BASE_URL` (client) or `EXTERNAL_ASSET_BASE_URL` (server),
 * falling back seamlessly to local `/assets/aistudio/...` paths when unset.
 */

export const MODEL_FILENAMES = {
  modelJson: 'model_b652eae4.json',
  shardBin: 'group1-shard1of1.bin',
  mlpJson: 'glyph_mania_9_core_sigils.symbolpack_8468b4f5.json',
} as const;

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function getExternalAssetBaseUrl(): string | null {
  try {
    const viteEnv =
      typeof import.meta !== 'undefined'
        ? (import.meta as { env?: Record<string, string | undefined> }).env
        : undefined;
    const clientUrl = viteEnv?.VITE_EXTERNAL_ASSET_BASE_URL?.trim();
    if (clientUrl) return trimTrailingSlash(clientUrl);
  } catch {
    // Ignore non-Vite runtime environments
  }

  try {
    if (typeof process !== 'undefined' && process.env) {
      const serverUrl =
        process.env.EXTERNAL_ASSET_BASE_URL?.trim() ||
        process.env.VITE_EXTERNAL_ASSET_BASE_URL?.trim();
      if (serverUrl) return trimTrailingSlash(serverUrl);
    }
  } catch {
    // Ignore browser missing process global
  }

  return null;
}

export function resolveModelAssetUrls(filename: string): string[] {
  const localUrl = `/assets/aistudio/${filename}`;
  const externalBase = getExternalAssetBaseUrl();
  if (!externalBase) return [localUrl];
  const externalUrl = `${externalBase}/${filename}`;
  return externalUrl === localUrl ? [localUrl] : [externalUrl, localUrl];
}

export async function fetchWithAssetFallback(
  urls: string[],
  init?: RequestInit,
): Promise<Response> {
  let lastError: unknown = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;
      lastError = new Error(`HTTP ${res.status} loading ${url}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed loading asset from candidates: ${urls.join(', ')}`);
}
