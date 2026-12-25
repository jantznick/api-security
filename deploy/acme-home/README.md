# Acme Retail on the home server: a dashboard with traffic in it

Five small demo services (`demo/acme`) and one traffic program (`demo/acme/live.mjs`) that makes
a made-up visit about every 20 seconds. They report to the home copy only
(`https://collect.apiglimpse.jantz.me`), so https://app.apiglimpse.jantz.me always has something to
show under the organization **Acme Retail**. LAN only: no host ports, no Caddy entry. All data is
made up.

New things turn up on a schedule over the first week (see `RELEASES` in `live.mjs`): an old pricing
route, a debug export, an undocumented reporting job, a call that forgets its sign-in, and so on.

## Start

```bash
node setup.mjs     # account, organization, project, services, documented topology; needs Node 20+
docker compose --env-file ~/.config/apiglimpse-acme.env up -d --build
```

`setup.mjs` keeps the owner's sign-in and the five keys in `~/.config/apiglimpse-acme.env`
(mode 600), prints none of them, and can be run again safely.

## Let someone in

They sign up at https://app.apiglimpse.jantz.me with an email and password. Then:

```bash
./add-member.sh their@email     # admin; add "viewer" or "member" after it for less
```

Run it again with another role to change it. The owner stays the owner.

After a reload they pick **Acme Retail** in the menu at the top left.

## Size

About 150 MB of memory in all. The database can't grow without end: paths, callers and fields come
from fixed lists and are updated in place. Only a change adds a row, and an endpoint that loses its
sign-in is reported at most once a day.

## Stop and undo

`docker compose --env-file ~/.config/apiglimpse-acme.env stop` pauses it; `down` removes the
containers. To remove the data too, delete the Acme Retail organization in its settings page.
