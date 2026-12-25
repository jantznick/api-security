/** Another character of the same kind. A fixed part of a route never matches with it, a variable part does. */
const other = (c) => {
  if (/\d/.test(c)) return c === '1' ? '2' : '1';
  if (/[A-Z]/.test(c)) return c === 'A' ? 'B' : 'A';
  return c.toLowerCase() === 'a' ? 'b' : 'a';
};

/** What a layer matches: { path, params }, or null. Older versions keep it on the layer itself. */
const match = (layer, path) => {
  try {
    const found = layer.match(path);
    return found === true ? { path: layer.path, params: layer.params } : found || null;
  } catch {
    return null; // a broken %-escape
  }
};

const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * What a layer matched, as a route: /shops/janes-bakery becomes /shops/{shop}. Express keeps no route
 * text for mounted routers, so we ask it which parts of the path could have been something else.
 */
function template(layer, { path, params }) {
  const segments = path.split('/').filter(Boolean);
  const names = Object.entries(params || {}).filter(([, value]) => value !== undefined);
  const out = [];
  segments.forEach((segment, i) => {
    const isFixed = [0, segment.length - 1].every((at) => {
      const changed = [...segments];
      changed[i] = segment.slice(0, at) + other(segment[at]) + segment.slice(at + 1);
      return !match(layer, `/${changed.join('/')}`);
    });
    if (isFixed) return out.push(segment);
    // Wildcards have a number for a name (Express 4) or a list as value (Express 5).
    const at = names.findIndex(
      ([key, value]) => !/^\d+$/.test(key) && !Array.isArray(value) && decoded(segment).includes(String(value)),
    );
    if (at >= 0) out.push(`{${names.splice(at, 1)[0][0]}}`);
    else if (out.at(-1) !== '{rest}') out.push('{rest}');
  });
  return out.length ? `/${out.join('/')}` : '';
}

/** Every route that fits, in the order Express tries them. */
function* routes(router, method, path, before) {
  for (const layer of router?.stack || []) {
    const found = match(layer, path);
    if (!found) continue;
    if (layer.route) {
      const { route } = layer;
      if (route._handlesMethod ? route._handlesMethod(method) : route._handles_method(method)) {
        yield { route, text: `${before}${template(layer, found)}` || '/' };
      }
    } else if (layer.handle?.stack) {
      const rest = path.slice(found.path.length) || '/';
      yield* routes(layer.handle, method, rest.startsWith('/') ? rest : `/${rest}`, before + template(layer, found));
    } else if (layer.handle?.name === 'mounted_app') {
      yield { app: true };
    } else if (found.path.length > 1) {
      yield { handler: true }; // app.use('/graphql', handler)
    }
  }
}

function findRoute(req) {
  let app = req.app;
  if (!app) return undefined;
  let path = (req.originalUrl || req.url || '/').split('?')[0];

  // An app mounted in another app: start inside it, after the path it is mounted on.
  let before = '';
  if (app.parent) {
    const mounted = [];
    for (; app.parent; app = app.parent) mounted.unshift(app.mountpath);
    if (mounted.some((at) => typeof at !== 'string' || /[:*({]/.test(at))) return undefined;
    before = mounted.join('').replace(/\/+/g, '/').replace(/\/$/, '');
    if (!path.toLowerCase().startsWith(before.toLowerCase())) return undefined;
    path = path.slice(before.length) || '/';
    app = req.app;
  }

  // Not found: a mounted app that fits had its turn and passed the request on.
  const { statusCode } = req.res || {};
  const found = [...routes(app._router || app.router, req.method, path, before)].filter(
    (one) => !one.app || statusCode !== 404,
  );
  const own = found.find((one) => one.route && one.route === req.route);
  const exact = (one) => one.text && !one.text.includes('{rest}');
  if (own && (exact(own) || statusCode < 400)) return own.text;
  // Refused early, maybe by app.all('/api/*', check): the first exact route is the one it was for.
  const next = found.find((one) => one.app || exact(one)) || found.find((one) => one.text);
  if (next) return next.text;
  // Something without a route may have answered, such as a proxy on /api.
  return found.length && statusCode !== 404 ? undefined : null;
}

/**
 * The app's own route for a request, such as /users/{id}; null if it has none, undefined if we can't
 * know. Works for a request that was refused before it reached its route.
 */
export function routeOf(req) {
  try {
    return findRoute(req);
  } catch {
    return undefined; // a router we don't know
  }
}
