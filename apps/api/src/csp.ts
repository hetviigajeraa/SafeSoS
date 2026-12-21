const MAPS = ['https://tiles.openfreemap.org', 'https://s3.amazonaws.com']

/** What the website may load. Used by the API when it hosts the site, and by the Vercel build. */
export const cspDirectives = (supabaseUrl?: string): Record<string, string[]> => ({
  'default-src': ["'self'"], 'script-src': ["'self'"], 'script-src-attr': ["'none'"], 'worker-src': ["'self'", 'blob:'], 'style-src': ["'self'", "'unsafe-inline'"], 'font-src': ["'self'", 'data:'],
  'img-src': ["'self'", 'data:', 'blob:', ...MAPS], 'media-src': ["'self'", 'blob:'], 'connect-src': ["'self'", ...MAPS, ...(supabaseUrl ? [supabaseUrl, supabaseUrl.replace(/^http/, 'ws')] : [])],
  'object-src': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"], 'frame-ancestors': ["'none'"],
})
export const PERMISSIONS = 'camera=(self), microphone=(self), geolocation=(self)'
