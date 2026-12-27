package com.apiglimpse;

/** Ordinary words in API addresses and in field names, the same lists in every connector (packages/shared/src). */
final class Words {

  static final String PATH = """
      about accept access account accounts action actions activate activities activity add address
      addresses admin admins alert alerts all analytics announcements answer answers api apis app
      approvals approve apps archive article articles asset assets assign attachment attachments audit
      auth authorize avatar avatars backup backups balance balances bank banks banner banners basket
      batch beta billing block blog blogs board boards booking bookings bookmarks bulk calendar
      calendars callback callbacks campaign campaigns cancel captcha capture card cards carrier
      carriers cart carts catalog categories category change channel channels charge charges chat
      chats check checkin checkout children claim claims class classes clear client clients clone
      close code codes collection collections command commands comment comments common companies
      company complete completions config configs configuration confirm connect connection connections
      consent contact contacts content contents contract contracts copy count countries country counts
      coupon coupons create credentials credit credits cron current customer customers daily dashboard
      dashboards data date dates deactivate debug default delete deliveries delivery department
      departments deposit deposits detail details device devices disable discount discounts docs
      document documents domain domains download downloads draft drafts edit email emails embed
      employee employees enable end entries entry error errors estimate event events example export
      exports external favicon favorites feature features feed feedback feeds field fields file files
      filter filters finish flag flags folder folders follow followers forgot form forms forward
      friends fulfillments gateway generate geo get graph graphql group groups guest health
      healthcheck healthz help history home hook hooks hotels hours html http icon icons id identity
      image images import imports inbox index info ingest init insights install integration
      integrations internal inventory invitation invitations invite invites invoice invoices issue
      issues item items job jobs js json jwks key keys known label labels language languages latest
      ledger legal lessons level levels library license licenses like likes limit limits line lines
      link links list lists live livez load local location locations lock log login logout logs lookup
      mail mails management manifest map maps me media member members membership memberships menu
      menus merge message messages meta method methods metrics mfa mobile model models module modules
      monitoring monthly move my name native new news newsletter note notes notification notifications
      notify oauth oauth2 object objects offer offers office offices open openapi operations option
      options order orders org organization organizations orgs otp overview owner owners page pages
      parent partner partners password passwords path patients pay payment payments payout payouts pdf
      pending people permission permissions phone phones photo photos picture pictures ping plan plans
      plugin plugins policies policy poll polls post posts preferences preview price prices pricing
      print privacy private process product products profile profiles progress project projects
      promotion promotions properties property protected provider providers proxy public publish
      purchase purchases push query question questions queue queues quota quote quotes rate rates
      rating ratings read ready readyz receipt receipts recent recommendations record records recover
      redirect refresh refund refunds region regions register registration reject release releases
      reminders remove rename render reopen reorder replies reply report reports request requests
      resend reservation reservations reset resolve resource resources rest restore result results
      resume retry return returns revenue review reviews revoke role roles room rooms route routes rpc
      rule rules run runs sales save scan scans schedule schedules schema schemas scim scope scopes
      score scores script scripts search secret secrets section sections secure security segments
      select send sent server servers service services session sessions set setting settings setup
      share shared shipment shipments shipping shop shops sign signin signout signup sitemap sku skus
      sms social sort source sources space spaces sql sso staff start stat state states static
      statistics stats status step steps stock stop storage store stores stream streams students
      styles subscribe subscription subscriptions suggest suggestions summary support suspend swagger
      sync system table tables tag tags target task tasks tax taxes team teams template templates
      tenant tenants terms test tests theme themes thread threads ticket tickets time timeline
      timezones to today token tokens top topic topics total totals track tracking transaction
      transactions transfer transfers translate translations trash trending trial trigger trips type
      types unlink unlock unread unsubscribe update updates upgrade upload uploads url urls usage user
      users validate validation value values variant variants vehicles vendor vendors verification
      verify version versions video videos view views wallet wallets warehouse warehouses web webhook
      webhooks weekly well widget widgets withdraw withdrawals workflow workflows workspace workspaces
      xml year zones
      """;

  static final String FIELD = """
      a abn above abstract accepted accessed accountable accuracy acknowledged acl activated activation
      active actor actual adapter additional adjustment adults affected affiliate after age agencies
      agency agent agents aggregate aggregates agreement album albums algorithm alias aliases allergies
      allocated allocation allow allowance allowed alt alternate alternative altitude always amount
      amounts amt an and angle annual anonymous any applicant applicants application applications
      appointment appointments approved approver arch area areas args arguments arrival artist artists
      aspect assertion assigned assignee assignees assignment associated at atom attempt attempts
      attendee attendees attribute attributes auction aud audience audio authenticator author authored
      authorized authors auto autofill automatic availability available average awarded aws axis azp
      background bad badge badges bag bags bandwidth bar barcode base base64 baseline basic battery
      bearer bed bedrooms before begin beneficiary benefit best bic bid bids big bin bind bio birth
      birthdate birthday birthplace birthyear bit bits blob blocked blocks blood body bold bonus book
      booked books bool boolean borrower borrowers bot bottom bounce bounds box boxes branch branches
      brand brands breakdown brightness browser bucket buckets budget buffer build building bundle
      bundles business businesses button buttons buy buyer buyers by byte bytes cache cached callee caller
      calls can canceled cancelled candidate candidates canonical cap capabilities capacity caption
      captured carbon care caregiver cargo case cases cash cast cause cc ccexp ccnum cell cells cents certificate
      certificates chain changed changelog changes chapter chapters char character characters charged
      chart checked checksum child choice choices chunk chunks churches cipher city claimant claimed clicked
      clicks clinic clinics closed closing cloud cluster cn cohort col color colors colour cols column
      columns combination commission commit commits committed compared comparison compatibility
      compatible competitor completed completion compliance component components compressed computed
      condition conditions conference confidence confidential confirmation confirmed conflict connected
      connector connectors constraint constraints consumed consumer container containers context
      contexts continent contractor contribution contributors control controls conversation
      conversations conversion converted cookie cookies coordinate coordinates core corporate correct
      correlation cost costs could course courses cover coverage cpu created creation creator
      credential criteria critical crop css cta currencies currency cursor custom cvc cvv cycle damage
      database datacenter dataset datetime day days db deadline deal dealer dealers deals debit debtor dec
      decimal decision declared decryption deep defaults defects definition definitions degree delay
      deleted deletion delivered delta demand denied density departure depends deploy deployed
      deployment deployments deprecated depth derived desc describe description descriptions descriptor
      design desired destination detected developer deviation diagnoses diagnosis diagnostics dialog
      dictionary diff difference digest digital digits dimension dimensions direct direction directory
      disabled discounted disk dismissed display disposition distance distinct distribution district
      div dns dob doctor doctors donation done donor donors dose double down driver drivers dropoff dry
      dsn due dummy duplicate duration dynamic each earned earnings echo edge edges edited editor
      education effect effective effects efficiency eid elapsed electric element elements elevation
      eligibility eligible else emergency emission empty enabled encoded encoding encounter encrypt
      encrypted encryption ended ending endpoint endpoints ends energy engagement engine enroll
      enrolled enrollment entities entity enum env environment environments episode episodes equal
      equipment equity escalation estimated eta etag ethnicity evaluation exact excerpt exchange
      exclude excluded executed execution executions exists exit exp expected expenses experience
      expiration expire expired expires expiry explanation expression extended extension extensions
      extra extras face facility fact factor factors failed failure failures fallback false family fare
      fax fb female fetch fetched figure filename filled final finance financial find fingerprint
      finished first fit fixed flat fleet flight flights float floor flow fn followed following font
      food foot footer for force forecast foreign format formats formatted formula forwarded found
      fraction frame framework fraud free frequency from front fuel fulfilled fulfillment full fullname
      fun function functions fund funds furnished future gain gallery game games gap gas gdpr gender
      general generated generation generator genre genres geometry gift given global glossary goal
      goals goods got gpa gps gpu grade grades gross ground growth guarantee guardian guests guid guide
      h handle handler has hash hashed head header headers heading headline heart height held hex
      hidden hide high highest highlight hint hire hired hits hls hold holder holiday homepage
      horizontal host hosted hostname hot hotel hour hourly href huge human i iat iban idempotency
      identification identifier identifiers identities idp ids if ignore illness imap imei impact
      impressions in inactive incident incidents include included includes income incoming increment
      indexes indicator individual industry inferred ingredients inherited initial initials inline
      inner input inputs inserted inspection installed installment installments instance instances
      instruction instructions instrument insurance int integer intent interest interests interface
      intermediate interval introduction invalid invited ip ipv4 ipv6 is isbn iso iso8601 iss issued
      issuer issuing iteration jobtitle join joined journal jti jurisdiction just jwt keyword keywords
      kid kin kind kinds km know kty kyc lab labor landlord lang langs large last lastname lat latency
      latitude launch lawyers layer layers layout ldap lead leader leads lease leave left legacy length
      less lesson let letter letters liability licence life light limitations limited linked liquidity
      listed listing listings lite lng loan loans locale locality localized locked logged logic logo
      logos long longitude lot lots low lowest loyalty machine machines made maiden main maintenance
      major male manager managers manual manufacturer mapping margin marital marked marker market
      marketing markets mask masked mass master match matched matches matching material materials max
      maximum md5 mean measure measurement measurements medical medication medications medium memo
      memory mentions merchant merchants merged metadata metric mid middle middlename mileage milestone
      milestones mime min mini minimum minor minute minutes misc missing mission mode moderation
      modification modified modifier modifiers money month months mother motion mount movie movies mpn
      mrn msg much multi multiple multiplier municipality museums music mutation mysql named names
      nationality nature nbf near need needed nested net network networks never next nickname night no
      node nodes nominee nonce none normal normalized not noted notice now npi null num number numbers
      numeric nurse nurses nutrition observation observations occupation occurred occurrence
      occurrences odometer of off officials offline offset oid ok old on onboarding once one online
      only opacity opened opening operator opt optional or ordered ordering orderno ordinal orientation
      origin original os other others out outbound outcome outcomes output outputs outstanding over
      overall override overrides owned ownership pace package packages packing pad padding paid pair
      pairs pan panel paragraph parameter parameters params parsed part participant participants
      participation particular parts party passed passenger passengers passcode passphrase passport
      passwd patient paused payee payer payload payroll peak peer pem penalty per percent percentage
      percentile performance period periods permanent permitted person persona personal persons phase
      phases phrase physical physician pickup piece pieces pin pinned pipeline pixel pixels place
      placed placeholder placement places plain plaintext plate platform platforms play played player
      players playlist playlists plus png point pointer points policyholder pool pop popular popularity
      population port portal portfolio ports position positions positive possible postal postalcode
      postcode postgres posted potential power ppi pre precision predicted prediction predictions
      preferred prefix premium prepared prescription prescriptions presence present pressure pretty
      prev previous primary principal principle printed prior priority privilege privileges prize pro
      probability problem problems procedure procedures processed processing processor produced
      producer professional proficiency prompt proof proposal proposals prospect protocol prov provided
      province provision pseudonym publishable published publisher pupil purpose pwd qr qty quality
      quantity quarter queued quick race radius raised ram random range ranges rank ranking ranks ratio
      raw reach reached reaction reactions reading readings real reason reasons rebate received
      receiver recipe recipient recipients recommendation recommended reconciled recovery recurrence
      recurring red redeemed redis reduced ref reference references referral referred referrer refs
      refundable refunded regenerate regex regional registered registry regular rejected rejection
      related relation relations relationship relationships relative released relevance religion
      remaining remark remarks reminder remote removed renewal renewed rent rental renter repeat replaced
      replacement replica repo repos repository representative reputation requested requester required
      requirement requirements reserved residence resident residual resolution resolved response
      responses responsible restaurant restaurants restricted restriction restrictions resulting retail
      retailer retained retries returned retweet revision revisions revoked reward rewards right rights
      ring risk risks root rooted rotate rotation round router routing row rows royalty rsvp runtime rx
      safe safety salary sale salt same sample samples sampling sandbox saved scale scheduled scheme
      school schools science scoring scrambled screen screenshot seat seats sec second secondary
      seconds sector secured seed seen selected selection selector self sell seller semester sender
      sending sendgrid sensitivity sensor sensors sentiment seo seq sequence serial series served
      serving severity sex sha1 sha256 sha512 shape shard shares sheet shift shifts ship shipped short
      should show shown siblings sid side signal signals signature signatures signed significant signing
      similar similarity simple since single site sites size sizes skill skills skip slot slots slug
      small smtp smart snapshot snippet snooze sold solution some song sorted sound spam span speakers
      special specialty species specific specification specifications specs speed spend spent split
      sponsor spouse sprint sqlmessage src ssid ssn stack stacktrace stage stages standard standing
      star starred stars started starting starts stash statement statements station stations statuses
      stay sticky stopped straight strategy street strength strict string strings structure student
      style sub subcategory subject subjects submission submissions submitted subnet subscribed
      subscriber subscribers subtotal subtype success successful suffix suggested suggestion suite sum
      super superuser supplier suppliers supply supported surcharge surface surname survey surveys
      swift switch symbol symbols symptoms synced syntax tab targets tariff tcp teacher technical tel
      telephone temp temperature temporary tenure term terminal terminated territory testing text texts
      than that the then third this threshold throughput thumb thumbnail thumbnails tier tiers tile
      times timestamp timestamps timezone tip tips title titles tls together tolerance tone took tool
      tools totp touch tour town toxic trace tracked trade trades trailer train training trait traits
      transcript transit transition translation transmission transport travel treatment tree trend
      trends tries triggered trip true truncated trust trusted try ts ttl turn two txn typical ui uid
      unavailable undefined under uniform unique unit units universities university unknown unlimited
      unpaid unverified up upc upcoming updated uploaded upper uptime urgency urgent uri uris us use
      used useful userinfo username usernames uses using utc utilization uuid v vacancy vaccine valid
      validated validity var variable variables variance variation variations vat vector vehicle
      velocity venue venues verified versioned vertical via vibration victim viewed viewer vin virtual
      visibility visible vision visit visited visitor visitors visits vital vitals voice void volume
      vote voter votes voucher vouchers vs vulnerabilities vulnerability wage wait waiting want warning
      warnings warranty was watch water way waypoints weather website websites week weekday weeks
      weight weights what when where which while who whole width wifi wind window windows winner with
      within without witness word words work worker workers workplace world would wrapper write written wrong x
      x5t xs y yaml yearly years yes yesterday yield you your z zip zipcode zone zoom
      """;

  // In headers, see packages/shared/src/labels.js.
  static final String METHODS = """
      GET HEAD POST PUT PATCH DELETE OPTIONS TRACE CONNECT QUERY SEARCH REPORT PROPFIND PROPPATCH
      MKCOL COPY MOVE LOCK UNLOCK PURGE
      """;

  static final String CONTENT_TYPES = """
      application/json application/problem+json application/vnd.api+json application/hal+json
      application/ld+json application/geo+json application/graphql application/graphql-response+json
      application/json-patch+json application/merge-patch+json application/json-seq
      application/x-ndjson application/jsonl application/xml application/problem+xml
      application/soap+xml application/atom+xml application/rss+xml application/xhtml+xml
      application/yaml application/x-www-form-urlencoded application/octet-stream application/pdf
      application/zip application/gzip application/csv application/javascript
      application/x-javascript application/wasm application/protobuf application/x-protobuf
      application/grpc application/grpc-web application/msgpack application/x-msgpack
      application/cbor application/jwt application/jose application/manifest+json
      application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
      application/vnd.openxmlformats-officedocument.wordprocessingml.document
      application/vnd.apple.mpegurl multipart/form-data multipart/mixed multipart/related
      multipart/byteranges text/plain text/html text/css text/csv text/xml text/javascript
      text/markdown text/calendar text/event-stream text/x-component text/yaml image/png image/jpeg
      image/gif image/webp image/avif image/svg+xml image/x-icon image/vnd.microsoft.icon image/bmp
      image/tiff font/woff font/woff2 font/ttf font/otf audio/mpeg audio/ogg audio/wav audio/webm
      audio/mp4 audio/aac video/mp4 video/webm video/ogg video/mpeg video/mp2t video/quicktime
      """;

  static final String HEADER = """
      256 accel ajax akamai alive amz amzn anthropic apiglimpse apigw apollo authenticate
      authorization azure b3 baggage brotli buffering cdn cf ch charset cloudflare cloudfront coep
      colo connecting contenttype coop corp correlationid cors crawler cross csp csrf csrftoken
      datadog dest devtools dnt dom ect embedder envoy expect expose fastly fly forwards frontend
      github goog gpc grpc hashes hmac hops hsts hub hx iap includesubdomains inertia insecure
      ipcountry keep kong kubernetes loop mcp middleware mitigated modelcontextprotocol ms negotiate
      nel newrelic nextjs nginx nosniff nosnippet oidc openai opener operationid parentid
      parentspanid pjax postman powered pragma prefetch preflight preload prerender protection proto
      protobuf railway ratelimit ray realip referer requestid require robots router rsc rtt samesite
      sampled savedata sentry serverless shopify sni sourcemap spanid srcdoc srv strapi stripe
      sunset svc te telegram timer timing traceid traceparent tracestate traefik transform trpc
      turbo twilio ua unmodified upstream varnish vary vercel viewport warp websocket www xhr xsrf
      xss
      """;

  private Words() {}
}
