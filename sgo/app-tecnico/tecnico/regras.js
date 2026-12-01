const O=7,p=e=>(e<10?"0":"")+e;export function rotulo(e){const o=new Date(e-108e5);return p(o.getUTCDate())+"/"+p(o.getUTCMonth()+1)+" "+p(o.getUTCHours())+":"+p(o.getUTCMinutes())}function v(e){return new Date(e-3*3600*1e3).toISOString().slice(0,10)}const f=(e,o,n,i)=>({qtd:e,nome:o,st:n,prev:i||""}),u=(e,o,n)=>({quando:e,quem:o,acao:n}),b=e=>parseInt(e.qtd,10)||1;function q(e,o){const n=Math.max(0,Math.round((o-e)/6e4));return n<60?n+" min":Math.floor(n/60)+" h "+p(n%60)+" min"}function h(e){if(!e||typeof e!="object")return null;const o=Number(e.lat),n=Number(e.lng),i=Number(e.prec);return!isFinite(o)||!isFinite(n)||Math.abs(o)>90||Math.abs(n)>180?null:{lat:Math.round(o*1e6)/1e6,lng:Math.round(n*1e6)/1e6,prec:isFinite(i)?Math.round(i):null}}const l=(e,o)=>String(e==null?"":e).replace(/\s+/g," ").trim().slice(0,o);function g(e,o,n,i,t,s,r){const d=e.stage,a=Object.assign({},e,{stage:o,pending:null},s||{});o!==6&&e.teste&&!(s&&"teste"in s)&&(a.testeFeito=Object.assign({},e.teste,{saiu:v(Date.now())}),a.teste=null),o<4&&d>=4&&(a.agenda="A reagendar",a.agDate=null,a.hora=null),o<4&&d>=4&&!(r&&r.keepEquipe)&&(a.tecnico=null,a.tecnicoId=null,a.auxiliar=null);let c=e.hist||[];return o<5&&d>=5&&(a.itens=(a.itens||[]).map(m=>m.st==="campo"?f(m.qtd,m.nome,"separado"):m),c=c.concat([u(n,i,"Material devolvido do estoque da "+(e.tecnico||"equipe")+" para o estoque")])),d===1&&o!==1&&(a.fromCompras=!1,a.fromTecnico=!1),o!==4&&!(s&&"envio"in s)&&(a.envio=null),o<5&&(e.ci&&(a.visitas=(e.visitas||[]).concat([{ci:e.ci,co:e.co||null,fim:Date.now()}])),a.ci=null,a.co=null),o===7&&(a.finDate=v(Date.now())),a.hist=c.concat([u(n,i,t)]),a}export const ACOES={ok(e,o,n,i){if(e.stage!==4||!e.envio||e.envio.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 mais aguardando o seu OK."};if(e.envio.div)return{erro:"Voc\xEA reportou diverg\xEAncia nesta OS; aguarde a Assist\xEAncia tratar."};const t=e.envio,s=(e.itens||[]).length,r=[u(i,t.equipe,"T\xE9cnico conferiu "+(s?s+(s===1?" item":" itens"):"a OS")+" e deu OK no app")];s&&r.push(u(i,t.equipe,"Sa\xEDda de material: "+s+(s===1?" item":" itens")+" do estoque \u2192 estoque da "+t.equipe));const d=Object.assign({},e,{hist:(e.hist||[]).concat(r)});return{card:g(d,5,i,t.equipe,"Agendado \u2192 Em execu\xE7\xE3o \xB7 "+t.equipe+(t.troca||""),{tecnico:t.equipe,tecnicoId:n.id,envio:null,ci:null,co:null,itens:(e.itens||[]).map(a=>f(a.qtd,a.nome,"campo"))})}},div(e,o,n,i){if(e.stage!==4||!e.envio||e.envio.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 mais aguardando o seu OK."};const t=l(o.dados&&o.dados.texto,500);return t?{card:Object.assign({},e,{envio:Object.assign({},e.envio,{div:t}),hist:(e.hist||[]).concat([u(i,e.envio.equipe,"T\xE9cnico reportou diverg\xEAncia no app: "+t)])})}:{erro:"Descreva a diverg\xEAncia."}},checkin(e,o,n,i,t){if(e.stage!==5||e.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA."};if(e.ci)return{erro:"O check-in desta OS j\xE1 foi feito."};const s=h(o.dados&&o.dados.gps);return{card:Object.assign({},e,{ci:t,ciGps:s||null,hist:(e.hist||[]).concat([u(i,e.tecnico||"T\xE9cnico","Check-in no local da OS"+(s?" (com localiza\xE7\xE3o)":""))])})}},checkout(e,o,n,i,t){if(e.stage!==5||e.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA."};if(!e.ci)return{erro:"Fa\xE7a o check-in antes do check-out."};if(e.co)return{erro:"O check-out desta OS j\xE1 foi feito."};const s=String(o.dados&&o.dados.texto||"").trim().slice(0,4e3);if(!s)return{erro:"Descreva a resolu\xE7\xE3o antes do check-out."};const diasT=parseInt(o.dados&&o.dados.testeDias,10),motT=l(o.dados&&o.dados.testeMotivo,500),querT=diasT>0;if(querT&&!(diasT>=1&&diasT<=365))return{erro:"Informe entre 1 e 365 dias de teste."};if(querT&&motT.length<5)return{erro:"Descreva o motivo do teste (o que vai ser observado)."};const r=(Array.isArray(o.dados.fotos)?o.dados.fotos:[]).filter(c=>/^[a-z0-9-]{8,40}$/i.test(c)).slice(0,20).map(c=>"/api/fotos/"+e.id+"/"+c+".jpg"),d=e.tecnico||"T\xE9cnico",a=h(o.dados.gps),base=Object.assign({},e,{co:t,coGps:a,rel:{texto:s,fotos:r,por:d,quando:i},hist:(e.hist||[]).concat([u(i,d,"Resolu\xE7\xE3o enviada pelo app"+(r.length?" \xB7 "+r.length+(r.length===1?" foto":" fotos"):"")),u(i,d,"Check-out da OS \xB7 "+q(e.ci,t)+" no local")])});if(!querT)return{card:base};const desde=v(Date.now()),[yy,mm,dd]=desde.split("-").map(Number),ateDt=new Date(Date.UTC(yy,mm-1,dd+diasT)),ate=ateDt.getUTCFullYear()+"-"+p(ateDt.getUTCMonth()+1)+"-"+p(ateDt.getUTCDate()),dm=ate.split("-"),moni=e.moni&&e.moni.conta?{empresa:e.moni.empresa,empresaNome:e.moni.empresaNome||"",codigo:e.moni.codigo,conta:e.moni.conta,particao:e.moni.particao||null,nome:e.moni.nome||"",setores:[]}:null,teste={desde,ate,motivo:motT,por:d,quando:i,moni};return{card:g(base,6,i,d,"Check-out · OS em teste at\xE9 "+dm[2]+"/"+dm[1]+" ("+diasT+(diasT===1?" dia":" dias")+") · "+motT,{teste})}},req(e,o,n,i,T){if(e.stage!==5||e.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA."};const t=(Array.isArray(o.dados&&o.dados.itens)?o.dados.itens:[]).map(c=>({qtd:parseInt(c.qtd,10),nome:l(c.nome,120)})).filter(c=>c.nome&&c.qtd>0).slice(0,30);if(!t.length)return{erro:"Informe pelo menos um produto."};const s=t.map(c=>f(c.qtd+"x",c.nome,"pendente")),r=l(o.dados.obs,300),d=e.tecnico||"T\xE9cnico",a=Object.assign({},e,{co:e.co||(e.ci&&T?T:null),itens:(e.itens||[]).concat(s),hist:(e.hist||[]).concat([u(i,d,"T\xE9cnico solicitou material: "+s.map(c=>c.qtd+" "+c.nome).join(", ")+(r?" \xB7 "+r:"")+" \xB7 OS volta para Separa\xE7\xE3o")])});return{card:g(a,1,i,d,"Em execu\xE7\xE3o \u2192 Em separa\xE7\xE3o (solicita\xE7\xE3o do t\xE9cnico)",{fromTecnico:!0},{keepEquipe:!0})}},extra(e,o,n,i){if(e.stage!==5||e.tecnicoId!==n.id)return{erro:"A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA."};const t=parseInt(o.dados&&o.dados.qtd,10),s=l(o.dados&&o.dados.nome,120),r=o.dados&&o.dados.origem==="empresa"?"empresa":"tecnico";if(!s||!(t>0))return{erro:"Informe o produto e a quantidade."};const d={qtd:t+"x",nome:s,st:"extra",prev:"",origem:r,equipe:e.tecnico},a=r==="tecnico"?"estoque do t\xE9cnico ("+(e.tecnico||"equipe")+")":"estoque da empresa";return{card:Object.assign({},e,{itens:(e.itens||[]).concat([d]),hist:(e.hist||[]).concat([u(i,e.tecnico||"T\xE9cnico","Item adicional: "+d.qtd+" "+s+" \xB7 baixa no "+a+" \xB7 incluir no or\xE7amento")])})}},lev(e,o,n,i){if(e.stage!==5||e.tecnicoId!==n.id||e.tipo!=="visita")return{erro:"Esta OS n\xE3o \xE9 uma visita de or\xE7amento em execu\xE7\xE3o com voc\xEA."};const t=(Array.isArray(o.dados&&o.dados.itens)?o.dados.itens:[]).map(r=>({qtd:(parseInt(r.qtd,10)||0)+"x",nome:l(r.nome,120),obs:l(r.obs,200)})).filter(r=>r.nome&&parseInt(r.qtd,10)>0).slice(0,60);if(!t.length)return{erro:"Inclua pelo menos um equipamento ou servi\xE7o."};const s={itens:t,obs:l(o.dados.obs,1e3)};return{card:Object.assign({},e,{lev:s,hist:(e.hist||[]).concat([u(i,e.tecnico||"T\xE9cnico",(e.lev?"T\xE9cnico atualizou o or\xE7amento: ":"T\xE9cnico registrou or\xE7amento: ")+t.length+(t.length===1?" item":" itens"))])})}},aceitar(e,o,n,i){if(e.stage!==5||e.tecnicoId!==n.id||!e.confPend)return{erro:"N\xE3o h\xE1 confer\xEAncia aguardando o seu aceite."};const t=e.confPend,s=e.tecnico||"T\xE9cnico",r=Object.assign({},e,{itens:t.itens,confBy:{estoque:t.estoque,tecnico:s+" (app) \xB7 "+i},confPend:null,hist:(e.hist||[]).concat([u(i,s,"T\xE9cnico aceitou a confer\xEAncia no app"+(t.devs?" \xB7 devolu\xE7\xE3o ao estoque confirmada":""))])});return{card:g(r,6,i,s,"Em execu\xE7\xE3o \u2192 Executado")}},contestar(e,o,n,i){if(e.stage!==5||e.tecnicoId!==n.id||!e.confPend)return{erro:"N\xE3o h\xE1 confer\xEAncia aguardando o seu aceite."};const t=l(o.dados&&o.dados.motivo,500);if(!t)return{erro:"Explique o que est\xE1 diferente."};const s=e.tecnico||"T\xE9cnico";return{card:Object.assign({},e,{confPend:null,confContest:t,hist:(e.hist||[]).concat([u(i,s,"T\xE9cnico n\xE3o concordou com a confer\xEAncia no app: "+t)])})}}};export function minha(e,o){return!!(e.stage===4&&e.envio&&e.envio.tecnicoId===o.id||e.tecnicoId===o.id&&(e.stage===5||e.stage===6&&e.confPend)||e.tecnicoId===o.id&&e.stage===4)}

/* Checklist no App do Técnico · v27
   Mesma regra do servidor (src/sgo/server/worker.js · ckAplica/ckItemOk/checksAbertos)
   e da OS no escritório (src/sgo/telas/os/logica.js). Mudou lá, muda aqui. */
const ckTxt = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
export function ckAplica(it, c) {
  return !(it && it.so === "monitorado" && !(c && ((c.moni && c.moni.conta) || c.tipo === "monit")));
}
export function ckNum(v) {
  const n = parseFloat(String(v == null ? "" : v).replace(",", "."));
  return isFinite(n) ? n : null;
}
export function ckForaDaFaixa(it) {
  const n = ckNum(it && it.valor);
  return n !== null && ((typeof it.min === "number" && n < it.min) || (typeof it.max === "number" && n > it.max));
}
export function ckItemOk(it, c) {
  if (!it || it.obrigatorio === false || !ckAplica(it, c)) return true;
  const tipo = it.tipo || "check", obs = String(it.obs || "").trim(), nf = Array.isArray(it.fotos) ? it.fotos.length : 0;
  if (tipo === "foto") return nf >= Math.max(1, Number(it.fotoMin) || 1);
  if (tipo === "texto" || tipo === "escolha") return String(it.valor == null ? "" : it.valor).trim() !== "";
  if (tipo === "numero") return ckNum(it.valor) !== null && (!ckForaDaFaixa(it) || !!obs);
  if (it.resultado === "ok") return true;
  if (it.resultado === "na") return !!obs;
  if (it.resultado === "nok") return !it.fotoSeNao || (!!obs && nf > 0);
  return false;
}
export function ckAbertos(c) {
  const nomes = [];
  for (const ch of (c && Array.isArray(c.checks) ? c.checks : [])) {
    const falta = (Array.isArray(ch.itens) ? ch.itens : []).some((i) => !ckItemOk(i, c));
    const semObs = !String(ch.obs || "").trim();
    if (falta || semObs) nomes.push(String(ch.nome || "checklist") + (falta ? "" : " (observação)"));
  }
  return nomes;
}
ACOES.checklist = function (c, a, us, q) {
  const dono = c.tecnicoId === us.id || (c.envio && c.envio.tecnicoId === us.id);
  if (!dono) return { erro: "Esta OS não é sua." };
  if (Number(c.stage) >= 7) return { erro: "OS finalizada." };
  const quem = c.tecnico || us.nome || "Técnico";
  const ckId = String(a.dados && a.dados.checkId || "");
  const respostas = Array.isArray(a.dados && a.dados.itens) ? a.dados.itens : [];
  if (!(c.checks || []).some((ch) => ch.id === ckId)) return { erro: "Checklist não encontrado nesta OS." };
  let nome = "", virou = false;
  const checks = (c.checks || []).map((ch) => {
    if (ch.id !== ckId) return ch;
    nome = ch.nome || "";
    const byId = new Map(respostas.map((r) => [String(r.id), r]));
    const itens = (ch.itens || []).map((it) => {
      const r = byId.get(String(it.id));
      if (!r) return it;
      const resultado = r.resultado === "ok" || r.resultado === "nok" || r.resultado === "na" ? r.resultado : it.resultado || null;
      const obs = r.obs != null ? ckTxt(r.obs, 500) : (it.obs || "");
      const valor = r.valor != null ? ckTxt(r.valor, 200) : (it.valor == null ? null : it.valor);
      const fotos = Array.isArray(r.fotos) ? r.fotos.map(String).filter((f) => /^[a-z0-9-]{8,40}$/i.test(f)).slice(0, 30) : (Array.isArray(it.fotos) ? it.fotos : []);
      return Object.assign({}, it, { resultado, obs, valor, fotos });
    });
    const obsCheck = a.dados.obs != null ? ckTxt(a.dados.obs, 2000) : (ch.obs || "");
    const feito = itens.length > 0 && itens.every((it) => ckItemOk(it, c)) && !!String(obsCheck || "").trim();
    virou = feito && ch.status !== "feito";
    return Object.assign({}, ch, { itens, obs: obsCheck, status: feito ? "feito" : "pendente", por: feito ? quem : null, em: feito ? Date.now() : null });
  });
  return { card: Object.assign({}, c, { checks, hist: (c.hist || []).concat(virou ? [{ quando: q, quem, acao: "Checklist preenchido: " + nome }] : []) }) };
};
