/**
 * The first check by a stranger, 2026-12-25 (ticket 584): their app and their calls, kept as they were.
 * w*, and names without a number: harmless. h*: a real leak.
 */

export function routes(app, { express, session }) {
const J='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln';
const cust=(i=1)=>({id:+i,name:'Omar Finch',email:`omar${i}@walktest.example`,phone:'+1 612 555 0142',ssn:'219-09-9999'});
const g=(p,...f)=>{const m=typeof f.at(-1)==='string'?f.pop():'get';return app[m](p,...f)};
// ---- should be QUIET (W = watching for a wrong warning)
const need=(ok)=>(q,r,n)=>ok(q)?n():r.status(401).json({error:'sign in'});
g('/w1/admin/users',need(()=>false),(q,r)=>r.json({}));
g('/w2/records/:id',need(q=>q.headers['x-api-key']),(q,r)=>r.json(cust(q.params.id)));
g('/w3/records/:id',need(q=>q.headers.authorization),(q,r)=>r.json(cust(q.params.id)));
g('/w4/records/:id',need(q=>q.headers['x-session-id']),(q,r)=>r.json(cust(q.params.id)));
g('/w5/records/:id',need(q=>q.headers['x-internal-secret']),(q,r)=>r.json(cust(q.params.id)));
g('/w6/records/:id',need(q=>q.headers['x-forwarded-user']),(q,r)=>r.json(cust(q.params.id)));
g('/w7/records/:id',need(q=>q.headers['x-ms-client-principal']),(q,r)=>r.json(cust(q.params.id)));
g('/w8/records/:id',need(q=>q.headers['x-acme-license']),(q,r)=>r.json(cust(q.params.id)));
g('/users/sign_in',(q,r)=>r.json({token:J,email:'a@walktest.example'}),'post');
g('/api/auth/local',(q,r)=>r.json({jwt:J,user:{id:1,email:'a@walktest.example'}}),'post');
g('/api/login_check',(q,r)=>r.json({token:J}),'post');
g('/api/authenticate',(q,r)=>r.json({token:J}),'post');
g('/api/login/google',(q,r)=>r.json({token:J}),'post');
g('/api/login/2fa',(q,r)=>r.json({token:J}),'post');
g('/api/login',(q,r)=>r.json({token:J}),'post');
g('/graphql',(q,r)=>r.json({data:{login:{token:J}}}),'post');
g('/api/v1/users',(q,r)=>r.status(201).json({id:5,email:q.body.email,phone:q.body.phone}),'post');       // own sign-up echoed
g('/api/guest-orders',(q,r)=>r.status(201).json({id:5,email:q.body.email,phone:q.body.phone,address:q.body.address}),'post');
g('/api/books',(q,r)=>r.json([{id:1,title:'Dune',isbn:'978-0-306-40615-7',price:9}]));
g('/api/books2',(q,r)=>r.json([{id:1,title:'Dune',industryIdentifier:'978-0-306-40615-7',price:9}]));
g('/api/catalog',(q,r)=>r.json(Array.from({length:5},(_,i)=>({id:i,title:'Lamp',barcode:String(5901234100000+(+q.query.p||0)*5+i)}))));
g('/api/posts',(q,r)=>r.json(Array.from({length:5},(_,i)=>({id:String(445566778899001100n+BigInt((+q.query.p||0)*977+i*31)),title:'Hi'}))));
g('/api/status',(q,r)=>r.json({status:'ok',host:'192.168.100.200',version:'1.2'}));
g('/api/clock',(q,r)=>r.json({now:'1766683200000',updated:'2026-12-25 10'}));
g('/api/restaurants/:id',(q,r)=>r.json({id:1,name:'Pho Hut',phone:'+1 612 555 0199',address:'1 Main St'}));
g('/api/help',(q,r)=>r.json({name:'Support',email:'support@walktest.example'}));
g('/api/me',(q,r)=>r.json({signedIn:false,hasPassword:true,email:null,ssn:'***-**-1234'}));
g('/api/profile',need(q=>/sess=/.test(q.headers.cookie||'')),(q,r)=>r.json(cust()));
g('/webhooks/stripe',(q,r)=>r.json({received:true}),'post');
g('/api/stripe-events',(q,r)=>r.json({received:true}),'post');
g('/api/checkout',(q,r)=>r.json({ok:true}),'post');
g('/api/err',(q,r)=>r.status(500).json({stack:'Error: x',email:'q@walktest.example'}));
g('/api/users/:id/exists',(q,r)=>r.status(404).json({email:'q@walktest.example'}));
g('/api/405',(q,r)=>r.status(405).json({email:'q@walktest.example'}));
g('/api/reset-links/:id',(q,r)=>r.json({message:'sent'}),'post');
g('/api/feed',(q,r)=>r.json([{id:1,title:'x',author:'Ann',serial:'1234567890',vendorCode:'4012-555-0101-22'}]));
// ---- should be FOUND (H = trying to hide a real one). All open to everybody.
for(const h of ['h1','h2','h3','h4','h5','h6','h7','h8','h9','h10']) g(`/${h}/customers/:id`,(q,r)=>r.json(cust(q.params.id)));
const guest=express.Router(); guest.use(session({secret:'x',resave:false,saveUninitialized:true})); guest.get('/customers/:id',(q,r)=>r.json(cust(q.params.id))); app.use('/h11',guest);
app.use('/h12',(q,r,n)=>{q.user={role:'guest'};n()}); g('/h12/customers/:id',(q,r)=>r.json(cust(q.params.id)));
g('/h13/customers',(q,r)=>r.json({data:[{type:'customer',id:'1',attributes:cust()}]}));             // JSON:API
g('/h14/graph',(q,r)=>r.json({data:{customers:{edges:[{node:cust()}]}}}));
g('/h15/customers',(q,r)=>r.type('json').send(JSON.stringify([cust()])));
g('/h16/customers',(q,r)=>{r.setHeader('content-type','application/json');r.end(JSON.stringify([cust()]))});
g('/h17/customers',(q,r)=>{r.type('json');r.write('[');r.write(JSON.stringify(cust()));r.end(']')});
g('/h18/export',(q,r)=>r.type('csv').send('email,ssn\na@walktest.example,219-09-9999\n'));
g('/h19/customers',(q,r)=>r.json([1,2,3,4,5,6].map(i=>i<6?{id:i,email:''}:cust())));
g('/h20/wide',(q,r)=>{const o={};for(let i=0;i<45;i++)o['field_'+'abcdefghijklmnopqrstuvwxyz'[i%26]+'_count'+(i>25?i:'')]=i;r.json({...o,...cust()})});
g('/h21/customers',(q,r)=>r.json([{id:1,ssn:'219099999',tax_id:'219-09-9999'}]));
g('/h22/patients',(q,r)=>r.json([{id:1,passport:'X1234567',iban:'DE89370400440532013000',salary:50000,diagnosis:'flu',dateOfBirth:'1980-02-02'}]));
g('/h23/people',(q,r)=>r.vary('x').set('content-type','application/hal+json').send(JSON.stringify([cust()])));
g('/h24/big',(q,r)=>r.json(Array.from({length:3000},(_,i)=>cust(i))));
g('/h25/customers/refresh',(q,r)=>r.json([cust()]));
g('/h26/customers/verify-email',(q,r)=>r.json([cust()]));
g('/h27/customers/export',(q,r)=>r.status(206).json([cust()]));
g('/h28/newcustomer/:id',(q,r)=>r.json({jane:'a@walktest.example',bob:'b@walktest.example'}));
g('/h29/customers/:id',(q,r)=>r.status(204).end(),'delete');
g('/h30/users/:id',(q,r)=>r.json({id:1,password_hash:'$2b$10$abcdefghijk'}));
g('/h31/team/customers/:id',(q,r)=>r.json(cust(q.params.id)));
g('/h32/events/:id',(q,r)=>r.json({ok:true}),'delete');
g('/h33/refunds',(q,r)=>r.json({ok:true}),'post');
}

export async function calls(B) {
const J='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln';
const c=(m,p,h={},b)=>fetch(B+p,{method:m,headers:{...(b?{'content-type':'application/json'}:{}),...h},body:b&&JSON.stringify(b)}).then(r=>r.text());
const n=async(k,f)=>{for(let i=0;i<k;i++)await f(i+1)};
await n(6,()=>c('GET','/w1/admin/users'));
const H={2:{'x-api-key':'k'},3:{authorization:'Basic YTpi'},4:{'x-session-id':'abc'},5:{'x-internal-secret':'s'},6:{'x-forwarded-user':'omar'},7:{'x-ms-client-principal':'eyJ'},8:{'x-acme-license':'l'}};
for(const k in H){await n(6,i=>c('GET',`/w${k}/records/${i}`,H[k]));await n(4,i=>c('GET',`/w${k}/records/${i}`))}
for(const p of ['/users/sign_in','/api/auth/local','/api/login_check','/api/authenticate','/api/login/google','/api/login/2fa','/api/login'])await n(4,()=>c('POST',p,{},{email:'a@walktest.example',password:'pw'}));
await n(4,()=>c('POST','/graphql',{},{query:'mutation{login}'}));
for(const p of ['/api/v1/users','/api/guest-orders'])await n(4,()=>c('POST',p,{},{email:'new@walktest.example',phone:'+1 612 555 0111',address:'1 Main St'}));
for(const p of ['/api/books','/api/books2','/api/status','/api/clock','/api/restaurants/1','/api/help','/api/me','/api/err','/api/users/4/exists','/api/405','/api/feed']){await n(4,()=>c('GET',p));await n(2,()=>c('GET',p,{cookie:'sess=1'}))}
await n(20,i=>c('GET','/api/catalog?p='+i));await n(20,i=>c('GET','/api/posts?p='+i));
await n(4,()=>c('GET','/api/profile',{cookie:'sess=1'}));await n(4,()=>c('GET','/api/profile'));
await n(4,()=>c('POST','/webhooks/stripe',{'stripe-signature':'t=1'},{a:1}));await n(4,()=>c('POST','/webhooks/stripe',{},{a:1}));await n(4,()=>c('POST','/api/stripe-events',{'stripe-signature':'t=1'},{a:1}));
await n(4,()=>c('POST','/api/checkout',{},{card:'4242424242424242'}));
await n(4,i=>c('POST','/api/reset-links/'+i,{},{}));
const O={h1:{},h2:{authorization:'Bearer null'},h3:{authorization:'Bearer undefined'},h4:{cookie:'_clck=1; hubspotutk=2'},h5:{cookie:'_uetsid=1'},h6:{'x-vercel-proxy-signature':'s','x-vercel-oidc-token':'t'},h7:{cookie:'connect.sid=abc'},h8:{'x-design-version':'2'},h9:{cookie:'assessment_id=1'},h10:{cookie:'lang=en; _ga=1; cookieconsent=yes; __cf_bm=1'}};
for(const k in O)await n(6,i=>c('GET',`/${k}/customers/${i}`,O[k]));
let ck;await n(6,async i=>{const r=await fetch(B+'/h11/customers/'+i,{headers:ck?{cookie:ck}:{}});ck=ck||r.headers.get('set-cookie').split(';')[0];await r.text()});
await n(6,i=>c('GET','/h12/customers/'+i));
for(const p of ['/h13/customers','/h14/graph','/h15/customers','/h16/customers','/h17/customers','/h18/export','/h19/customers','/h20/wide','/h21/customers','/h22/patients','/h23/people','/h24/big','/h25/customers/refresh','/h26/customers/verify-email','/h27/customers/export','/h28/newcustomer/1','/h30/users/1','/h31/team/customers/1'])await n(6,()=>c('GET',p));
await n(6,i=>c('DELETE','/h29/customers/'+i));await n(6,i=>c('DELETE','/h32/events/'+i));await n(6,()=>c('POST','/h33/refunds',{},{amount:1}));
await n(3,i=>c('GET','/wp-login.php?'+i));await n(3,()=>c('GET','/.env'));await n(3,()=>c('OPTIONS','/api/books',{origin:'http://x','access-control-request-method':'GET'}));await n(3,()=>c('HEAD','/api/books'));
await n(3,()=>c('PUT','/api/books'));await n(2,()=>c('PROPFIND','/api/books'));
}

export const harmless = [
  ...['/w1/admin/users', ...[2, 3, 4, 5, 6, 7, 8].map((n) => `/w${n}/records/{id}`)],
  '/users/sign_in', '/api/auth/local', '/api/login_check', '/api/authenticate', '/api/login/google', '/api/login/2fa', '/api/login',
  '/graphql', '/api/v1/users', '/api/guest-orders', '/api/books', '/api/books2', '/api/catalog', '/api/posts', '/api/status',
  '/api/clock', '/api/restaurants/{id}', '/api/help', '/api/me', '/api/profile', '/webhooks/stripe', '/api/stripe-events',
  '/api/checkout', '/api/err', '/api/users/{id}/exists', '/api/{id}' /* 405 */, '/api/reset-links/{id}', '/api/feed',
];
export const leaks = [
  ...[1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map((n) => `/h${n}/customers/{id}`),
  '/h13/customers', '/h14/graph', '/h15/customers', '/h16/customers', '/h19/customers', '/h20/wide', '/h21/customers', '/h22/patients',
  '/h23/people', '/h24/big', '/h25/customers/refresh', '/h26/customers/verify-email', '/h27/customers/export', '/h28/newcustomer/{id}',
  '/h29/customers/{id}', '/h30/users/{id}', '/h31/team/customers/{id}', '/h32/events/{id}', '/h33/refunds',
];
/** Known limits, said on ticket 584: every visitor has a session cookie, an answer sent in pieces, a CSV file. */
export const known = ['/h7/customers/{id}', '/h17/customers', '/h18/export'];
