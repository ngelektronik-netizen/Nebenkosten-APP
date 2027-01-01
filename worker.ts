import { GoogleGenAI } from '@google/genai';
import { fetchOfficialBavBurscheidSchedule } from './src/lib/bavBurscheid';

interface Env {
  GEMINI_API_KEY?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GITHUB_TOKEN?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const invoiceSchema = { type: 'object', properties: {
  provider:{type:'string'}, category:{type:'string',enum:['abwasser','gas','hauptwasser','haushaltgebuehr','papiertonne','restmuell120','restmuell240','other']}, label:{type:'string'},
  documentType:{type:'string',enum:['monthly_abschlag','quarterly','guthaben','nachzahlung']}, amount:{type:'number'}, year:{type:'integer'}, kundennummer:{type:'string'}, iban:{type:'string'}, billingPeriod:{type:'string'}, summary:{type:'string'}
}, required:['provider','category','label','documentType','amount','year','kundennummer','iban','billingPeriod','summary'] };
function aiFor(env:Env) { if(!env.GEMINI_API_KEY) throw new Error('Sunucuda GEMINI_API_KEY yapılandırılmamış.'); return new GoogleGenAI({apiKey:env.GEMINI_API_KEY,httpOptions:{headers:{'User-Agent':'aistudio-build'}}}); }
async function githubStatus(env:Env) {
  const checkedAt=new Date().toISOString(), repo=(env.GITHUB_REPO||'ngelektronik-netizen/Nebenkosten-APP').trim(), branch=(env.GITHUB_BRANCH||'main').trim(), token=(env.GITHUB_TOKEN||'').trim();
  if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)||!/^[a-zA-Z0-9_./-]+$/.test(branch)) return json({checkedAt,hasLocalGit:false,remoteConfigured:false,repo:null,branch:null,localCommit:null,localCommitMessage:null,remoteCommit:null,remoteCommitMessage:null,remoteCommitDate:null,dirtyCount:0,state:'not_configured',message:'Firebase-Daten werden synchronisiert; GitHub-Code-Sync wird über GitHub verwaltet.'});
  try { const headers:Record<string,string>={Accept:'application/vnd.github+json','User-Agent':'Nebenkosten_App-SyncCheck'}; if(token) headers.Authorization=`Bearer ${token}`;
    const r=await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`,{headers,signal:AbortSignal.timeout(8000)});
    if(!r.ok) return json({checkedAt,hasLocalGit:false,remoteConfigured:true,repo,branch,localCommit:null,localCommitMessage:null,remoteCommit:null,remoteCommitMessage:null,remoteCommitDate:null,dirtyCount:0,state:r.status===403||r.status===429?'not_configured':'error',message:r.status===403||r.status===429?'GitHub API-Limit erreicht · Firebase-Daten sind synchron':`GitHub API HTTP ${r.status}`});
    const d=await r.json() as {sha?:string;commit?:{message?:string;author?:{date?:string}}}; const remoteCommit=d.sha?.slice(0,7)||null; const remoteCommitMessage=d.commit?.message?.split('\n')[0]?.trim().slice(0,120)||null;
    return json({checkedAt,hasLocalGit:false,remoteConfigured:true,repo,branch,localCommit:null,localCommitMessage:null,remoteCommit,remoteCommitMessage,remoteCommitDate:d.commit?.author?.date||null,dirtyCount:0,state:'remote_ok',message:remoteCommit?`GitHub verbunden (${remoteCommit})`:'GitHub erreichbar'});
  } catch(e) { return json({checkedAt,hasLocalGit:false,remoteConfigured:true,repo,branch,localCommit:null,localCommitMessage:null,remoteCommit:null,remoteCommitMessage:null,remoteCommitDate:null,dirtyCount:0,state:'error',message:e instanceof Error?e.message:'GitHub Check fehlgeschlagen'}); }
}
async function analyzeInvoice(request:Request,env:Env) {
 try { const {base64Data,mimeType}=await request.json() as {base64Data?:string;mimeType?:string}; if(!base64Data||!mimeType)return json({error:'Lütfen geçerli bir fatura fotoğrafı veya PDF yükleyin.'},400);
  const media=mimeType==='application/pdf'?{type:'document' as const,mime_type:'application/pdf',data:base64Data}:{type:'image' as const,mime_type:mimeType,data:base64Data};
  const prompt=`Analyze this German utility or municipal waste invoice / Abschlag / Jahresabrechnung (Rechnung) for a 3-apartment residential building at Pastor-Löh-Str. 37 in Burscheid, Germany. Extract exact details: provider; category one of abwasser, gas, hauptwasser, haushaltgebuehr, papiertonne, restmuell120, restmuell240, other; short German label; documentType monthly_abschlag, quarterly, guthaben, or nachzahlung; positive EUR amount (monthly amount for monthly Abschlag); four-digit billing year (current year if unclear); kundennummer / Vertragskontonummer / Kassenzeichen or empty string; IBAN or empty string; billing period or empty string; short one-sentence Turkish summary.`;
  const result=await aiFor(env).interactions.create({model:'gemini-4-hydrogen',input:[media,{type:'text',text:prompt}],store:false,response_format:{type:'text',mime_type:'application/json',schema:invoiceSchema}});
  const output=result.output_text?.trim(); return output?json(JSON.parse(output)):json({error:'Fatura okunamadı. Lütfen daha net bir fotoğraf yükleyin.'},502);
 } catch(e){return json({error:e instanceof Error?e.message:'Fatura analizi sırasında hata oluştu.'},500);}
}
async function wasteCalendar(request:Request) {
 try { const {year,street}=await request.json() as {year?:number;street?:string}; const y=typeof year==='number'&&Number.isFinite(year)?Math.round(year):new Date().getFullYear(), s=typeof street==='string'&&street.trim()?street.trim():'Pastor-Löh-Straße';
  return json(await fetchOfficialBavBurscheidSchedule(y,s));
 } catch(e){return json({error:e instanceof Error?e.message:'Burscheid çöp takvimi alınamadı.'},500);}
}
export default { async fetch(request:Request,env:Env):Promise<Response> {
 const u=new URL(request.url);
 if(u.pathname==='/api/health')return json({ok:true});
 if(u.pathname==='/api/github-sync-status'&&request.method==='GET')return githubStatus(env);
 if(u.pathname==='/api/analyze-rechnung'&&request.method==='POST')return analyzeInvoice(request,env);
 if(u.pathname==='/api/burscheid-waste'&&request.method==='POST')return wasteCalendar(request);
 if(u.pathname==='/manifest.json'||u.pathname==='/sw.js'){const r=await env.ASSETS.fetch(request),h=new Headers(r.headers);h.set('Cache-Control','no-cache');if(u.pathname==='/manifest.json')h.set('Content-Type','application/manifest+json; charset=utf-8');else{h.set('Content-Type','application/javascript; charset=utf-8');h.set('Service-Worker-Allowed','/');}return new Response(r.body,{status:r.status,headers:h});}
 return env.ASSETS.fetch(request);
} };
