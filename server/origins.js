export function getClientOrigins(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const configured =
    env.CLIENT_ORIGIN?.trim() ||
    (production ? env.RENDER_EXTERNAL_URL?.trim() : 'http://localhost:5173,http://127.0.0.1:5173');

  if (!configured) throw new Error('Set CLIENT_ORIGIN to the public HTTPS address.');

  return configured.split(',').map((entry) => {
    const url = URL.parse(entry.trim());
    if (
      !url ||
      !(url.protocol === 'https:' || (!production && url.protocol === 'http:')) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash
    ) {
      throw new Error('Set CLIENT_ORIGIN to valid public HTTPS origins in production.');
    }
    return url.origin;
  });
}
