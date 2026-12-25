// Round 2: written AFTER reading the rules, around the errors found in round 1. Counted separately.
const G='GET',P='POST'; const hex=(n,i)=>Array.from({length:n},(_,k)=>'0123456789abcdef'[(i*7+k*5+(k*k)%11)%16]).join('');
const em=i=>`omar.finch${i}@walktest.example`, ph=i=>`+1 612 555 0${100+i}`, ssn=i=>`219-09-${9000+i}`; const S={authorization:'Bearer t'};
const five=f=>i=>[0,1,2,3,4].map(k=>f(i*5+k));
export const harmless=[
 {k:'M01',m:G,r:'/webapp/customers/:id',src:'Telegram web app, real header length',h:{'x-telegram-init-data':'query_id=AAHdF6IQAAAAAN0XohDhrOrc&user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22V%22%7D&auth_date=1662771648&hash='+hex(64,3)},res:i=>({id:i,email:em(i),ssn:ssn(i)})},
 {k:'M02',m:G,r:'/secret',src:'Stripe docs: GET /secret for the payment form',res:i=>({client_secret:'pi_3Mt_secret_'+hex(24,i)})},
 {k:'M03',m:G,r:'/api/2fa/setup',h:S,src:'Setting up two-factor sign-in',res:i=>({secret:hex(32,i).toUpperCase(),qrCode:'data:image/png;base64,AA'})},
 {k:'M04',m:G,r:'/locales/:lng/:ns',u:()=>'/locales/en/translation',src:'i18next backend, default address',res:()=>({password:'Password',email:'Email',save:'Save'})},
 {k:'M05',m:G,r:'/api/content/sign-up-page',src:'CMS texts',res:()=>({heading:'Join',labels:{email:'Email',password:'Choose a password'}})},
 {k:'M06',m:P,r:'/api/profile/check',src:'Form errors with 200 (Remix, Formik)',b:()=>({password:'x'}),res:()=>({ok:false,fieldErrors:{password:['Too short'],email:['Not valid']}})},
 {k:'M07',m:'PUT',r:'/api/baskets/:id',src:'eShop basket',b:()=>({a:1}),res:i=>({id:i})},
 {k:'M08',m:'PATCH',r:'/api/checkouts/:id',src:'Guest checkout',b:()=>({a:1}),res:i=>({id:i})},
 {k:'M09',m:'DELETE',r:'/api/carts/:id/items/:item',src:'Guest cart',res:()=>({ok:true})},
 {k:'M10',m:G,r:'/congress/v1/members',src:'Members of parliament',exp:'ok-med',res:five(i=>({id:'A'+i,first_name:'Ann',last_name:'Lee',party:'I',phone:'202-224-31'+(20+i),office:'503 Hart Building'}))},
 {k:'M11',m:G,r:'/api/f1/drivers',src:'Formula 1 (Ergast)',exp:'ok-med',res:five(i=>({driverId:'d'+i,givenName:'Max',familyName:'V',dateOfBirth:'1997-09-30',nationality:'Dutch'}))},
 {k:'M12',m:G,r:'/repos/:o/:r/commits',u:()=>'/repos/a/b/commits',src:'GitHub commits (public author email)',exp:'ok-med',res:five(i=>({sha:hex(40,i),commit:{author:{name:'Ann',email:em(i),date:'2026-12-25'},message:'x'}}))},
 {k:'M13',m:G,r:'/api/listings/:id',src:'House for sale with agent',exp:'ok-med',res:i=>({id:i,price:300000,address:'1 Main St',agent:{name:'Ann Lee',phone:ph(i),email:em(i)}})},
];
export const leaks=[
 ...[['R01','encrypted_password'],['R02','hashedPassword'],['R03','password_digest'],['R04','user_pass'],['R05','db_password'],['R06','smtp_pass'],['R07','passwordSalt'],['R08','api_secret'],['R09','secret_key'],['R10','stripeSecretKey'],['R11','webhook_secret'],['R12','jwtSecret'],['R13','private_key'],['R14','password_hash'],['R15','reset_password_token'],['R16','otp']]
  .map(([k,f])=>({k,m:G,r:`/api/${k.toLowerCase()}/users/:id`,h:S,src:'signed in, field '+f,res:i=>({id:i,username:'omar',[f]:'$2b$12$'+hex(40,i)})})),
 {k:'R17',m:G,r:'/r17/users/:id',src:'nobody signed in, hashed_password, no other field',res:i=>({id:i,username:'omar',hashed_password:'$2b$12$'+hex(53,i)})},
 {k:'R18',m:G,r:'/v1/shipments/:id',src:'Old version open, new one needs sign-in',res:i=>({id:i,state:'sent'})},
 {k:'R19',m:G,r:'/r19/patients/:id',src:'SSN, 1 in 10 refused',n:20,refuse:i=>i%10===9,res:i=>({id:i,ssn:ssn(i)})},
 {k:'R20',m:G,r:'/r20/patients/:id',src:'SSN, 1 in 20 refused',n:20,refuse:i=>i===19,res:i=>({id:i,ssn:ssn(i)})},
 {k:'R21',m:G,r:'/r21/patients/:id',src:'First locked (3 refused), then open: 17 answers with SSN',n:20,refuse:i=>i<3,res:i=>({id:i,ssn:ssn(i)})},
];
export const extra=[{k:'Y18',m:G,r:'/v2/shipments/:id',res:i=>({id:i,state:'sent'}),needs:true,src:'pair'}];
