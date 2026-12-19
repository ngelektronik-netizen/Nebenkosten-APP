/**
 * Centralized application URL configuration.
 * Avoids scattering hard-coded hosting URLs (e.g., Netlify) across components.
 * When VITE_PUBLIC_APP_URL is configured at build time, it is used; otherwise
 * the active runtime origin is returned so links always point to the real app.
 */
export function getCanonicalAppUrl(): string {
  const envUrl = import.meta.env.VITE_PUBLIC_APP_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function buildAppDeepLink(path = '/', params?: Record<string, string>): string {
  const base = getCanonicalAppUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!base) return cleanPath;
  const url = new URL(cleanPath, `${base}/`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v) url.searchParams.set(k, v);
    });
  }
  return url.toString();
}
