/** A list of cases, { k, m: method, r: route, u, h: headers, b: body, res: answer, exp }, as a set for run.mjs. */
import { normalizePath } from '../../agent/src/pipeline/normalize.js';
import { pathToSend, routeTemplate } from '../../packages/shared/src/index.js';

const urlOf = (one, i) => (one.u ? one.u(i) : one.r.replace(/:\w+/g, String(i)));
/** As the collector writes it down. */
const pathOf = ({ r }) => normalizePath(pathToSend({ route: routeTemplate(r.replaceAll('\\:', '::')), statusCode: 200 }));

export function asSet({ harmless, leaks, extra = [] }) {
  const all = [...harmless, ...leaks, ...extra];
  return {
    /** exp "ok-med": a medium warning is fine there. exp "found": a leak that may be medium. */
    harmless: harmless.filter((one) => one.exp !== 'ok-med').map(pathOf),
    mediumIsFine: harmless.filter((one) => one.exp === 'ok-med').map(pathOf),
    leaks: leaks.map(pathOf),
    lowerIsFine: leaks.filter((one) => one.exp === 'found').map(pathOf),
    routes(app) {
      const times = {};
      for (const one of all) {
        app[one.m.toLowerCase()](one.r, (req, res) => {
          if (one.needs && !req.headers.authorization) return res.status(401).json({});
          const i = (times[one.k] = (times[one.k] ?? -1) + 1);
          if (one.refuse?.(i)) return res.status(401).json({ error: 'sign in' });
          const answer = one.res(i);
          return one.raw ? res.type(one.ct).send(answer) : res.status(one.st ?? 200).json(answer);
        });
      }
    },
    async calls(base) {
      for (let i = 0; i < 20; i += 1) {
        for (const one of all) {
          if (i >= (one.n ?? 8)) continue;
          const body = one.b?.(i);
          const signedIn = one.needs && i % 2 ? { authorization: 'Bearer t' } : {};
          const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...one.h, ...signedIn };
          const res = await fetch(base + urlOf(one, i), { method: one.m, headers, body: body && JSON.stringify(body) });
          await res.arrayBuffer();
        }
      }
    },
  };
}
