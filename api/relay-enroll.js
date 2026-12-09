// Owner-only, direct HTTPS enrollment. Never send the master or worker keys through MCP.
import { accountId, masterSecret, masterAccounts, derivedSecret } from './_accounts.js';
import { escapeHtml, safeEqual } from './_lib.js';
export const config = { api: { bodyParser: false } };
const ORIGIN='https://gem-muse-mcp-oauth-proxy.vercel.app';
const headers={
  'content-type':'text/html; charset=utf-8',
  'cache-control':'no-store, private, max-age=0',
  'pragma':'no-cache',
  'referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff',
  'x-frame-options':'DENY',
  'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
function page(res,status,html){
  res.writeHead(status,headers);
  res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GEM Muse account enrollment</title><style>body{font:16px system-ui,sans-serif;max-width:36rem;margin:2rem auto;padding:0 1rem;color:#172033;background:#fff;line-height:1.5}label,input,select,button,textarea{display:block;width:100%;box-sizing:border-box;margin:.7rem 0}input,select,button,textarea{font:inherit;padding:.8rem;border:1px solid #9aa4b2;border-radius:.5rem}button{background:#123a70;color:white}textarea{height:6rem;word-break:break-all}a{color:#123a70}</style></head><body><h1>GEM Muse account enrollment</h1>'+html+'</body></html>');
}
async function form(req){
  if (req.body!==undefined){
    if (typeof req.body==='object' && !Buffer.isBuffer(req.body)) {
      if (JSON.stringify(req.body).length>2048) throw Error('too large');
      return req.body;
    }
    const raw=String(req.body);if(Buffer.byteLength(raw)>2048)throw Error('too large');
    return Object.fromEntries(new URLSearchParams(raw));
  }
  let n=0;const chunks=[];
  for await(const chunk of req){const b=Buffer.from(chunk);n+=b.length;if(n>2048)throw Error('too large');chunks.push(b)}
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}
export default async function handler(req,res){
  if (!['GET','POST'].includes(req.method)){page(res,405,'<p>Method not allowed.</p>');return}
  const enabled=masterAccounts();
  if (!enabled.length){page(res,503,'<p>Master enrollment is disabled. Configure RELAY_MASTER_SECRET and RELAY_MASTER_ACCOUNTS in the production project, then redeploy. Existing relay accounts are unaffected.</p>');return}
  if(req.method==='GET'){
    page(res,200,'<p>Enter your owner master secret here only. Select the account you are enrolling. Each account receives a different credential.</p><form method="post" action="/relay/enroll" autocomplete="off"><label for="account">Muse account</label><select id="account" name="account">'+enabled.map(id=>'<option value="'+id+'">Muse Account '+id+'</option>').join('')+'</select><label for="master">Owner master secret</label><input id="master" name="master" type="password" required maxlength="512" autocomplete="off"><button type="submit">Get account credential</button></form><p>Never share the master with any worker.</p>');
    return;
  }
  if(req.headers.origin!==ORIGIN || !String(req.headers['content-type']||'').startsWith('application/x-www-form-urlencoded')){
    page(res,403,'<p>Use the official production enrollment page.</p>');return;
  }
  let body;try{body=await form(req)}catch{page(res,400,'<p>Invalid request.</p>');return}
  const id=accountId(body.account);
  if(typeof body.master!=='string'||body.master.length>512||!safeEqual(body.master,masterSecret())||!id||!enabled.includes(id)){
    page(res,401,'<p>Enrollment authorization failed.</p><a href="/relay/enroll">Try again</a>');return;
  }
  const credential=derivedSecret(id);
  if(!credential){page(res,503,'<p>Enrollment unavailable.</p>');return}
  page(res,200,'<h2>Muse Account '+id+'</h2><p>Copy the scoped credential below directly into this account\'s secure credential store. Never enter it in ordinary chat.</p><label for="credential">Account credential</label><textarea id="credential" readonly spellcheck="false" autocapitalize="off">'+escapeHtml(credential)+'</textarea><p>Use x-muse-account: '+id+' and this value in x-relay-secret. The owner master remains separate.</p><p><a href="/relay/enroll">Return to enrollment</a></p>');
}
