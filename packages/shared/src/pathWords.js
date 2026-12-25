/**
 * Ordinary words in API addresses. When an app doesn't tell us its route, only these leave the app
 * (paths.js); everything else becomes a placeholder. No first names, places or brand names, please.
 * Every connector has this same list; a test compares them with fixtures/paths.json.
 */
export const PATH_WORDS = `
about accept access account accounts action actions activate activities activity add address addresses
admin admins alert alerts all analytics announcements answer answers api apis app approvals approve apps
archive article articles asset assets assign attachment attachments audit auth authorize avatar avatars
backup backups balance balances bank banks banner banners basket batch beta billing block blog blogs
board boards booking bookings bookmarks bulk calendar calendars callback callbacks campaign campaigns
cancel captcha capture card cards carrier carriers cart carts catalog categories category change channel
channels charge charges chat chats check checkin checkout children claim claims class classes clear
client clients clone close code codes collection collections command commands comment comments common
companies company complete completions config configs configuration confirm connect connection
connections consent contact contacts content contents contract contracts copy count countries country
counts coupon coupons create credentials credit credits cron current customer customers daily dashboard
dashboards data date dates deactivate debug default delete deliveries delivery department departments
deposit deposits detail details device devices disable discount discounts docs document documents domain
domains download downloads draft drafts edit email emails embed employee employees enable end entries
entry error errors estimate event events example export exports external favicon favorites feature
features feed feedback feeds field fields file files filter filters finish flag flags folder folders
follow followers forgot form forms forward friends fulfillments gateway generate geo get graph graphql
group groups guest health healthcheck healthz help history home hook hooks hotels hours html http icon
icons id identity image images import imports inbox index info ingest init insights install integration
integrations internal inventory invitation invitations invite invites invoice invoices issue issues item
items job jobs js json jwks key keys known label labels language languages latest ledger legal lessons
level levels library license licenses like likes limit limits line lines link links list lists live livez
load local location locations lock log login logout logs lookup mail mails management manifest map maps
me media member members membership memberships menu menus merge message messages meta method methods
metrics mfa mobile model models module modules monitoring monthly move my name native new news newsletter
note notes notification notifications notify oauth oauth2 object objects offer offers office offices open
openapi operations option options order orders org organization organizations orgs otp overview owner
owners page pages parent partner partners password passwords path patients pay payment payments payout
payouts pdf pending people permission permissions phone phones photo photos picture pictures ping plan
plans plugin plugins policies policy poll polls post posts preferences preview price prices pricing print
privacy private process product products profile profiles progress project projects promotion promotions
properties property protected provider providers proxy public publish purchase purchases push query
question questions queue queues quota quote quotes rate rates rating ratings read ready readyz receipt
receipts recent recommendations record records recover redirect refresh refund refunds region regions
register registration reject release releases reminders remove rename render reopen reorder replies reply
report reports request requests resend reservation reservations reset resolve resource resources rest
restore result results resume retry return returns revenue review reviews revoke role roles room rooms
route routes rpc rule rules run runs sales save scan scans schedule schedules schema schemas scim scope
scopes score scores script scripts search secret secrets section sections secure security segments select
send sent server servers service services session sessions set setting settings setup share shared
shipment shipments shipping shop shops sign signin signout signup sitemap sku skus sms social sort source
sources space spaces sql sso staff start stat state states static statistics stats status step steps
stock stop storage store stores stream streams students styles subscribe subscription subscriptions
suggest suggestions summary support suspend swagger sync system table tables tag tags target task tasks
tax taxes team teams template templates tenant tenants terms test tests theme themes thread threads
ticket tickets time timeline timezones to today token tokens top topic topics total totals track tracking
transaction transactions transfer transfers translate translations trash trending trial trigger trips
type types unlink unlock unread unsubscribe update updates upgrade upload uploads url urls usage user
users validate validation value values variant variants vehicles vendor vendors verification verify
version versions video videos view views wallet wallets warehouse warehouses web webhook webhooks weekly
well widget widgets withdraw withdrawals workflow workflows workspace workspaces xml year zones
`;
