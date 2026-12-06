function parseOrigin(entry, httpsOnly) {
  const url = URL.parse(entry.trim());
  if (
    !url ||
    !(url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:')) ||
    url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
    entry.includes('*')
  ) return null;
  return url.origin;
}

export function getClientOrigins(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const renderOrigin = production && parseOrigin(env.RENDER_EXTERNAL_URL || '', true);
  const configured = env.CLIENT_ORIGIN?.split(',').map((entry) => entry.trim()).filter(Boolean) || [];
  const origins = configured.map((entry) => parseOrigin(entry, production));

  if (origins.includes(null)) {
    if (!renderOrigin) throw new Error('Set CLIENT_ORIGIN to valid public HTTPS origins in production.');
    console.warn('Ignoring invalid CLIENT_ORIGIN entries. The Render public URL remains enabled.');
  }

  if (renderOrigin) return [...new Set([renderOrigin, ...origins.filter(Boolean)])];
  if (origins.length) return [...new Set(origins)];
  if (production) throw new Error('Set CLIENT_ORIGIN to the public HTTPS address.');
  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}
