# Publish the npm packages

Five packages, always with the same version: `@apiglimpse/shared`, `middleware` (Express), `fastify`, `nestjs`, `next`. `shared` is only there because the others need it.

One script does the work: [scripts/npm-packages.mjs](../scripts/npm-packages.mjs). In the repo the packages point at each other with `file:../shared`; the script turns that into real versions, so never publish from a package folder. It skips what npm already has, so it can be run again after an error. `publish --dry-run` does everything except the publishing; any other extra word is refused. It stops if there is no `packages/LICENSE`.

Try it without publishing:

```bash
node scripts/npm-packages.mjs pack /tmp/packed     # the files npm would get
node scripts/test-npm-install.mjs                  # installs them in empty projects, one per framework
```

CI runs the second one on every pull request. Both need `npm ci` in `packages/shared`, `middleware`, `fastify` and `nestjs` first, in that order.

## The first version, once, by hand

npm only lets GitHub publish a package that already exists, so the first version goes out with a person's sign-in.

1. On [npmjs.com](https://www.npmjs.com/signup): an account with two-factor sign-in, and the free organization [`apiglimpse`](https://www.npmjs.com/org/create).
2. On a computer with Node 24 and an up-to-date `main`:

   ```bash
   for d in shared middleware fastify nestjs; do (cd packages/$d && npm ci); done
   npm login
   node scripts/npm-packages.mjs publish
   ```

   npm asks for the second factor in the browser. "Do not challenge for the next 5 minutes" saves four more questions.
3. Look: `npm view @apiglimpse/nestjs dependencies` must show versions, not `file:`.

## Let GitHub publish from then on

No token is stored anywhere. npm trusts the file [npm-publish.yml](../.github/workflows/npm-publish.yml) in this repo.

For each of the five packages, on npmjs.com → the package → Settings:

1. **Trusted publishing** → GitHub Actions: user `jantznick`, repository `api-security`, workflow filename `npm-publish.yml`, environment empty, allow `npm publish`.
2. **Publishing access** → "Require two-factor authentication and disallow tokens".

npm drops this setting if nothing is published with it within 2 days. So publish a next version right away.

## A next version

1. `node scripts/npm-packages.mjs version 0.1.1`, in a pull request, and merge it.
2. `git tag npm-v0.1.1 && git push origin npm-v0.1.1` on that commit of `main`.

GitHub checks that the tag is the version, installs the packed files with every framework, then publishes.

## If it goes wrong

| Message | What to do |
| --- | --- |
| `ENEEDAUTH`, 401 | `npm login`. On GitHub: npm doesn't trust the file. The names in the setting must match exactly |
| 403, no permission | `npm whoami`; that account must be an owner of the organization |
| 402, payment required | The package is seen as private. The script passes `--access public`; use the script |
| The version exists | A version can never be used twice. Take the next one |

A bad version: `npm deprecate @apiglimpse/middleware@0.1.1 "Use 0.1.2"` and publish a better one. Taking a version off npm is only possible within 72 hours.

Other languages: [CONNECTOR_PUBLISH.md](./CONNECTOR_PUBLISH.md).
