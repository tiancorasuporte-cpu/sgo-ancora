// SGO Âncora — servidor (API) portado do Cloudflare Worker v31.
// Roda dentro do TanStack Start; o banco D1 é emulado sobre PostgreSQL (schema sgo) e o R2 sobre pasta local.
/* eslint-disable */
// @ts-nocheck
import { ARQUIVOS } from "./arquivos.js";
import { AsyncLocalStorage } from "node:async_hooks";
const SEG = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "frame-ancestors 'self'",
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self)'
};
function b64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function servirArquivo(caminho) {
  if (caminho.endsWith('.html') && caminho !== '/index.html') caminho = caminho.slice(0, -5);
  let a = ARQUIVOS[caminho];
  if (!a && !/\.[a-z0-9]+$/i.test(caminho)) a = ARQUIVOS['/index.html']; // rotas do app
  if (!a) return new Response('Não encontrado', { status: 404, headers: SEG });
  const cache = a.t.startsWith('text/html') || a.t.startsWith('application/javascript') ? 'no-cache' : 'public, max-age=300';
  return new Response(a.b64 ? b64(a.d) : a.d, { headers: { 'content-type': a.t, 'cache-control': cache, ...SEG } });
}

// src/util.js
var corsDev = {};
function corsDe(request) {
  const origin = request.headers.get("origin") || "";
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?$/.test(origin)) return null;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "content-type, x-sgo, x-sgo-app, x-sgo-sessao",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS"
  };
}
var json = (data, status = 200, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...corsDev, ...extraHeaders }
});
var hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
var deHex = (s) => new Uint8Array(s.match(/../g).map((h2) => parseInt(h2, 16)));
function aleatorio(bytes = 32) {
  const u = new Uint8Array(bytes);
  crypto.getRandomValues(u);
  return hex(u);
}
async function sha256(texto) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
}
async function hashSenha(senha, saltHex, iter = 1e5) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: deHex(saltHex), iterations: iter }, chave, 256);
  return hex(bits);
}
function iguais(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function lerJson(request, limite = 5e4) {
  const t = await request.text();
  if (t.length > limite) throw new Error("grande");
  return JSON.parse(t || "{}");
}
function cookie(request, nome) {
  const c = request.headers.get("cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + nome + "=([^;]+)"));
  return m ? m[1] : null;
}

// src/auth.js
var COOKIE = "sgo_sessao";
var DURACAO = 12 * 3600 * 1e3;
var DURACAO_TECNICO = 400 * 24 * 3600 * 1e3;
var duracao = (perfil) => perfil === "tecnico" ? DURACAO_TECNICO : DURACAO;
var MAX_ERROS = 5;
var BLOQUEIO = 15 * 60 * 1e3;
var PERFIS_TOTAIS = ["superadmin", "administrador"];
var ehAdmin = (u) => !!u && PERFIS_TOTAIS.includes(u.perfil);
function cookieSessao(valor, maxAge) {
  return `${COOKIE}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function tokenDaReq(request) {
  const header = request.headers.get("x-sgo-sessao") || "";
  if (/^[0-9a-f]{64}$/.test(header)) return header;
  // A miniatura do produto vai num <img>, que não manda o cabeçalho da sessão.
  try {
    const u = new URL(request.url);
    const s = u.searchParams.get("s") || "";
    if (/^[0-9a-f]{64}$/.test(s) && /\/foto$/.test(u.pathname)) return s;
  } catch {}
  return cookie(request, COOKIE);
}
async function usuarioDaSessao(request, env) {
  const token = tokenDaReq(request);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const id = await sha256(token);
  const agora = Date.now();
  const u = await env.DB.prepare(
    `SELECT u.id, u.login, u.nome, u.email, u.setor_id, u.perfil, u.equipe, u.vendedor, u.comprador, u.autoriza_sc, u.abre_retrab, u.ver_financeiro, u.ver_fin_os, u.ver_val_ctr, u.bonifica_os, s.nome AS setor_nome, ss.ultimo_uso
       FROM sessoes ss JOIN usuarios u ON u.id = ss.usuario_id LEFT JOIN setores s ON s.id = u.setor_id
      WHERE ss.id = ? AND ss.expira_em > ? AND u.ativo = 1`
  ).bind(id, agora).first();
  if (!u) return null;
  if (agora - u.ultimo_uso > 5 * 60 * 1e3) {
    await env.DB.prepare("UPDATE sessoes SET ultimo_uso = ?, expira_em = ? WHERE id = ?").bind(agora, agora + duracao(u.perfil), id).run();
  }
  u.vendedor = !!u.vendedor;
  u.comprador = !!u.comprador;
  u.autoriza_sc = !!u.autoriza_sc;
  u.ver_financeiro = !!u.ver_financeiro;
  u.ver_fin_os = !!u.ver_fin_os;
  u.ver_val_ctr = !!u.ver_val_ctr;
  u.abre_retrab = !!u.abre_retrab;
  u.bonifica_os = !!u.bonifica_os;
  if (!MENU_RELFIN_ABAS_OK) { try { await garantirAbasRelFin(env); MENU_RELFIN_ABAS_OK = true; } catch (e) { console.warn("[sgo] abas do relatório financeiro:", e && e.message); } }
  const perm = await carregarPermissoesUsuario(env, u);
  /* Relatório financeiro (menu "at-relfin"): aparece para quem tem pelo menos uma das abas dele */
  const abasFin = RELFIN_ABAS.map((a) => a[0]).filter((x) => perm.ids.indexOf(x) >= 0);
  if (abasFin.length) {
    if (perm.ids.indexOf("at-relfin") < 0) { perm.ids.push("at-relfin"); perm.nivel["at-relfin"] = abasFin.some((x) => perm.nivel[x] === "usar") ? "usar" : "ver"; }
  } else if (perm.ids.indexOf("at-relfin") >= 0) {
    perm.ids = perm.ids.filter((x) => x !== "at-relfin"); delete perm.nivel["at-relfin"];
  }
  u.permissoes = perm.ids;
  u.permissoes_nivel = perm.nivel;
  u.permissoes_detalhe = perm.detalhe;
  try {
    const { results: veics } = await env.DB.prepare("SELECT vehicle_id FROM usuario_veiculos WHERE usuario_id = ? ORDER BY vehicle_id").bind(u.id).all();
    u.veiculos_ids = (veics || []).map((r) => Number(r.vehicle_id)).filter((n) => n > 0);
  } catch {
    u.veiculos_ids = [];
  }
  try {
    const { results: sts } = await env.DB.prepare("SELECT setor_id FROM usuario_setores WHERE usuario_id = ?").bind(u.id).all();
    u.setores = (sts || []).map((r) => String(r.setor_id)).filter(Boolean);
  } catch {
    u.setores = [];
  }
  if (!u.setores.length && u.setor_id) u.setores = [String(u.setor_id)];
  try {
    const { results: tr } = await env.DB.prepare("SELECT de, para FROM usuario_os_transicoes WHERE usuario_id = ?").bind(u.id).all();
    u.os_transicoes = (tr || []).map((r) => ({ de: Number(r.de), para: Number(r.para) }));
  } catch {
    u.os_transicoes = [];
  }
  return u;
}
/** Admin = usar tudo. Demais: ver+usar entram em permissoes (compat .includes); nivel em permissoes_nivel. */
async function carregarPermissoesUsuario(env, u) {
  if (u.perfil === "tecnico") return { ids: [], nivel: {}, detalhe: [] };
  if (ehAdmin(u)) {
    const { results: results2 } = await env.DB.prepare("SELECT id FROM menu_itens WHERE ativo = 1").all();
    const ids = results2.map((r) => r.id);
    const nivel = {};
    ids.forEach((id) => { nivel[id] = "usar"; });
    return { ids, nivel, detalhe: ids.map((id) => ({ id, nivel: "usar" })) };
  }
  let results = [];
  try {
    results = (await env.DB.prepare("SELECT item_id, nivel FROM usuario_permissoes WHERE usuario_id = ?").bind(u.id).all()).results || [];
  } catch {
    results = (await env.DB.prepare("SELECT item_id FROM usuario_permissoes WHERE usuario_id = ?").bind(u.id).all()).results || [];
  }
  const nivel = {};
  for (const r of results) {
    const id = r.item_id;
    if (!id || id === "usuarios") continue;
    const n = nivelLimpo(id, r.nivel);
    if (nivel[id] === "usar") continue;
    nivel[id] = n;
  }
  if (u.vendedor) ["com-crm", "com-leads", "com-orc"].forEach((x) => { nivel[x] = "usar"; });
  if (u.comprador) nivel["op-compras"] = "usar";
  // Checklists: a página e a API já valem para quem tem o Quadro de OS; o menu segue a mesma regra
  if (nivel["at-os"] && !nivel["at-check"]) nivel["at-check"] = nivel["at-os"];
  const ids = Object.keys(nivel);
  return { ids, nivel, detalhe: ids.map((id) => ({ id, nivel: nivel[id] })) };
}
/* Nível de acesso: "usar", "ver" ou "proprio" (só o dele · Comissões e Relatórios comerciais) */
/* Em Compras, "proprio" = só solicitação: abre e acompanha as próprias solicitações de compra. */
var PERM_PROPRIO = ["com-comissoes", "com-crm-rel", "op-compras"];
function nivelLimpo(item, n) {
  if (n === "ver") return "ver";
  if (n === "proprio") return PERM_PROPRIO.includes(String(item)) ? "proprio" : "ver";
  return "usar";
}
function soProprio(u, item) {
  return !!u && !ehAdmin(u) && (u.permissoes_nivel || {})[item] === "proprio";
}
function podeVer(u, item) {
  if (!u) return false;
  if (ehAdmin(u)) return true;
  return (u.permissoes || []).includes(item);
}
function podeUsar(u, item) {
  if (!u) return false;
  if (ehAdmin(u)) return true;
  return (u.permissoes_nivel || {})[item] === "usar";
}
function podeUsarAlgum(u, itens) {
  if (!u) return false;
  if (ehAdmin(u)) return true;
  return (itens || []).some((i) => podeUsar(u, i));
}
/** Papéis do Quadro de OS a partir dos setores do usuário. */
function papeisOsDoUsuario(u) {
  if (ehAdmin(u)) return ["Administrador", "Assistência", "Estoque", "Compras"];
  const set = new Set();
  const lista = (u && u.setores && u.setores.length ? u.setores : u && u.setor_id ? [u.setor_id] : []);
  for (const s of lista) {
    if (s === "estoque") set.add("Estoque");
    else if (s === "compras") set.add("Compras");
    else set.add("Assistência");
  }
  if (!set.size) set.add("Assistência");
  return [...set];
}
var OS_STAGE_MOVER = ["Assistência", "Estoque", "Compras", "Assistência", "Assistência", "Assistência", "Assistência", "Assistência"];
/** Setores do usuário (multi-setor + fallback ao primário). */
function setoresDoUsuario(u) {
  if (!u) return [];
  const lista = u.setores && u.setores.length ? u.setores : u.setor_id ? [u.setor_id] : [];
  return lista.map((s) => String(s)).filter(Boolean);
}
/** Admin ou interseção entre setores do usuário e do ticket. */
function podeAgirNoTicket(u, setoresTicket) {
  if (ehAdmin(u)) return true;
  const meus = setoresDoUsuario(u);
  const tk = Array.isArray(setoresTicket) ? setoresTicket.map((s) => String(s)) : [];
  return meus.some((s) => tk.includes(s));
}
function parseSetoresTicket(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s)).filter(Boolean);
  if (typeof raw === "string" && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map((s) => String(s)).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}
/** Regra A: setor (papel) + matriz opcional. Estoque também confere (6→7) e devolve a OS de Compras para Separação quando o último item chega (2→1). */
function podeMoverOsStage(u, de, para, papelAtivo) {
  if (ehAdmin(u)) return true;
  de = Number(de);
  para = Number(para);
  if (!(de >= 0 && de <= 7 && para >= 0 && para <= 7) || de === para) return false;
  const papel = papelAtivo || papeisOsDoUsuario(u)[0] || "Assistência";
  // A coluna Compras é do setor Compras, mas quem confirma a chegada é o Estoque.
  // Sem isso o último "Chegou · dar entrada" muda a etapa 2→1 e o salvamento volta 403.
  if (de === 2 && para === 1 && papel === "Estoque") return true;
  const dono = OS_STAGE_MOVER[de] || "Assistência";
  let setorOk = papel === dono;
  if (de === 6 && para === 7 && (papel === "Estoque" || papel === "Assistência")) setorOk = true;
  if (!setorOk) return false;
  const tr = u.os_transicoes || [];
  if (!tr.length) return true;
  return tr.some((t) => Number(t.de) === de && Number(t.para) === para);
}
async function login(request, env) {
  let dados;
  try {
    dados = await lerJson(request, 2e3);
  } catch {
    return json({ erro: "Dados inv\xE1lidos" }, 400);
  }
  const usuario = String(dados.login || "").trim();
  const senha = String(dados.senha || "");
  const falha = json({ erro: "Usu\xE1rio ou senha incorretos." }, 401);
  if (!usuario || !senha || usuario.length > 80 || senha.length > 200) return falha;
  const u = await env.DB.prepare("SELECT * FROM usuarios WHERE login = ? COLLATE NOCASE").bind(usuario).first();
  const agora = Date.now();
  if (!u) {
    await hashSenha(senha, "00".repeat(16));
    return falha;
  }
  if (!u.ativo) return json({ erro: "Usu\xE1rio desativado. Fale com o administrador." }, 403);
  if (u.bloqueado_ate > agora) {
    const min = Math.ceil((u.bloqueado_ate - agora) / 6e4);
    return json({ erro: `Muitas tentativas erradas. Tente de novo em ${min} min.` }, 429);
  }
  const hash = await hashSenha(senha, u.senha_salt, u.senha_iter);
  if (!iguais(hash, u.senha_hash)) {
    const t = u.tentativas + 1;
    const bloq = t >= MAX_ERROS ? agora + BLOQUEIO : 0;
    await env.DB.prepare("UPDATE usuarios SET tentativas = ?, bloqueado_ate = ? WHERE id = ?").bind(bloq ? 0 : t, bloq, u.id).run();
    if (bloq) return json({ erro: "Muitas tentativas erradas. Acesso bloqueado por 15 min." }, 429);
    return falha;
  }
  const token = aleatorio(32);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessoes (id, usuario_id, criado_em, expira_em, ultimo_uso) VALUES (?,?,?,?,?)").bind(await sha256(token), u.id, agora, agora + duracao(u.perfil), agora),
    env.DB.prepare("UPDATE usuarios SET tentativas = 0, bloqueado_ate = 0, ultimo_acesso = ? WHERE id = ?").bind(agora, u.id),
    env.DB.prepare("DELETE FROM sessoes WHERE expira_em < ?").bind(agora)
  ]);
  if (request.headers.get("x-sgo-app") === "1" && u.perfil !== "tecnico") {
    return json({ erro: "O app é só para o perfil Técnico." }, 403);
  }
  const corpo = {
    ok: true,
    nome: u.nome,
    perfil: u.perfil,
    destino: u.perfil === "tecnico" ? "/app" : null
  };
  if (request.headers.get("x-sgo-app") === "1") corpo.token = token;
  return json(corpo, 200, { "set-cookie": cookieSessao(token, duracao(u.perfil) / 1e3) });
}
async function logout(request, env) {
  const token = tokenDaReq(request);
  if (token && /^[0-9a-f]{64}$/.test(token)) await env.DB.prepare("DELETE FROM sessoes WHERE id = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": cookieSessao("", 0) });
}
async function trocarSenha(request, env, u) {
  let d;
  try {
    d = await lerJson(request, 2e3);
  } catch {
    return json({ erro: "Dados inv\xE1lidos" }, 400);
  }
  const atual = String(d.atual || ""), nova = String(d.nova || "");
  const erro = validarSenha(nova);
  if (erro) return json({ erro }, 400);
  const reg = await env.DB.prepare("SELECT senha_hash, senha_salt, senha_iter FROM usuarios WHERE id = ?").bind(u.id).first();
  if (!iguais(await hashSenha(atual, reg.senha_salt, reg.senha_iter), reg.senha_hash)) return json({ erro: "Senha atual incorreta." }, 400);
  const salt = aleatorio(16);
  const token = cookie(request, COOKIE);
  await env.DB.batch([
    env.DB.prepare("UPDATE usuarios SET senha_hash = ?, senha_salt = ?, senha_iter = 100000, atualizado_em = datetime('now') WHERE id = ?").bind(await hashSenha(nova, salt), salt, u.id),
    // encerra as outras sessões deste usuário
    env.DB.prepare("DELETE FROM sessoes WHERE usuario_id = ? AND id <> ?").bind(u.id, await sha256(token || ""))
  ]);
  return json({ ok: true });
}
function validarSenha(s) {
  if (s.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (s.length > 128) return "Senha longa demais.";
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return "Use letras e n\xFAmeros na senha.";
  return null;
}

// src/usuarios.js
var PERFIS = { superadmin: "Super Admin", administrador: "Administrador", usuario: "Usu\xE1rio", tecnico: "T\xE9cnico" };
async function carregar(env) {
  const [us, setores, itens] = await env.DB.batch([
    env.DB.prepare(`SELECT id, login, nome, email, setor_id, perfil, equipe, ativo, ultimo_acesso, bloqueado_ate, vendedor, comprador, autoriza_sc, abre_retrab, bonifica_os, ver_financeiro, ver_fin_os, ver_val_ctr
                      FROM usuarios ORDER BY perfil = 'superadmin' DESC, nome COLLATE NOCASE`),
    env.DB.prepare("SELECT id, nome FROM setores WHERE ativo = 1 ORDER BY nome"),
    env.DB.prepare("SELECT id, grupo, titulo, ordem, pai, destino FROM menu_itens WHERE ativo = 1 ORDER BY ordem")
  ]);
  let psRows = [];
  try {
    psRows = (await env.DB.prepare("SELECT usuario_id, item_id, nivel FROM usuario_permissoes").all()).results || [];
  } catch {
    psRows = (await env.DB.prepare("SELECT usuario_id, item_id FROM usuario_permissoes").all()).results || [];
  }
  const perm = /* @__PURE__ */ new Map();
  for (const p of psRows) {
    if (!perm.has(p.usuario_id)) perm.set(p.usuario_id, []);
    perm.get(p.usuario_id).push({ id: p.item_id, nivel: nivelLimpo(p.item_id, p.nivel) });
  }
  let veiculos = [];
  let links = [];
  try {
    veiculos = (await env.DB.prepare(
      "SELECT id, name, plate, active FROM public.fleet_vehicles ORDER BY name",
    ).all()).results || [];
    veiculos = veiculos.filter((v) => v.active === true || v.active === 1 || v.active === "t" || v.active == null);
  } catch (e) {
    console.error("[sgo] fleet_vehicles p/ usuarios:", e && e.message ? e.message : e);
    try {
      veiculos = (await env.DB.prepare("SELECT id, name, plate FROM fleet_vehicles ORDER BY name").all()).results || [];
    } catch (e2) {
      console.error("[sgo] fleet_vehicles fallback:", e2 && e2.message ? e2.message : e2);
      veiculos = [];
    }
  }
  try {
    links = (await env.DB.prepare("SELECT usuario_id, vehicle_id FROM usuario_veiculos").all()).results || [];
  } catch (_) {
    links = [];
  }
  const porUser = /* @__PURE__ */ new Map();
  for (const l of links) {
    if (!porUser.has(l.usuario_id)) porUser.set(l.usuario_id, []);
    porUser.get(l.usuario_id).push(Number(l.vehicle_id));
  }
  let setorLinks = [];
  try {
    setorLinks = (await env.DB.prepare("SELECT usuario_id, setor_id FROM usuario_setores").all()).results || [];
  } catch (_) {
    setorLinks = [];
  }
  const setoresPorUser = /* @__PURE__ */ new Map();
  for (const l of setorLinks) {
    if (!setoresPorUser.has(l.usuario_id)) setoresPorUser.set(l.usuario_id, []);
    setoresPorUser.get(l.usuario_id).push(String(l.setor_id));
  }
  let osTr = [];
  try {
    osTr = (await env.DB.prepare("SELECT usuario_id, de, para FROM usuario_os_transicoes").all()).results || [];
  } catch (_) {
    osTr = [];
  }
  const trPorUser = /* @__PURE__ */ new Map();
  for (const t of osTr) {
    if (!trPorUser.has(t.usuario_id)) trPorUser.set(t.usuario_id, []);
    trPorUser.get(t.usuario_id).push({ de: Number(t.de), para: Number(t.para) });
  }
  return {
    usuarios: us.results.map((u) => {
      const setores_ids = setoresPorUser.get(u.id) || (u.setor_id ? [String(u.setor_id)] : []);
      const detalhe = perm.get(u.id) || [];
      return {
        ...u,
        ativo: !!u.ativo,
        vendedor: !!u.vendedor,
        comprador: !!u.comprador,
        autoriza_sc: !!u.autoriza_sc,
        ver_financeiro: !!u.ver_financeiro,
        ver_fin_os: !!u.ver_fin_os,
        ver_val_ctr: !!u.ver_val_ctr,
        abre_retrab: !!u.abre_retrab,
        bonifica_os: !!u.bonifica_os,
        veiculos_ids: porUser.get(u.id) || [],
        setores_ids,
        permissoes: detalhe.map((x) => x.id),
        permissoes_detalhe: detalhe,
        os_transicoes: trPorUser.get(u.id) || [],
      };
    }),
    setores: setores.results,
    itens: itens.results,
    perfis: PERFIS,
    veiculos: veiculos.map((v) => ({ id: Number(v.id), nome: v.name, placa: v.plate || "" })),
    auxiliares: (await env.DB.prepare("SELECT id, nome, ativo FROM auxiliares ORDER BY nome COLLATE NOCASE").all()).results.map((a) => ({
      ...a,
      ativo: !!a.ativo,
    })),
    os_etapas: [
      "OS aberta", "Em separação", "Compras", "Aguardando agendamento",
      "Agendado", "Em execução", "Executado", "Finalizado",
    ],
  };
}
function limparPermissoesEntrada(raw) {
  const out = /* @__PURE__ */ new Map();
  if (!Array.isArray(raw)) return [];
  for (const item of raw) {
    if (item == null) continue;
    if (typeof item === "string") {
      const id = String(item).trim();
      if (id) out.set(id, "usar");
      continue;
    }
    const id = String(item.id || item.item_id || "").trim();
    if (!id) continue;
    const n = nivelLimpo(id, item.nivel);
    if (out.get(id) === "usar") continue;
    out.set(id, n);
  }
  return [...out.entries()].map(([id, nivel]) => ({ id, nivel }));
}
function limpar(d) {
  const veiculos_ids = Array.isArray(d.veiculos_ids)
    ? [...new Set(d.veiculos_ids.map((x) => parseInt(x, 10)).filter((n) => n > 0))]
    : [];
  let setores_ids = Array.isArray(d.setores_ids)
    ? [...new Set(d.setores_ids.map((x) => String(x || "").trim()).filter(Boolean))]
    : [];
  let setor_id = String(d.setor_id || "").trim() || null;
  if (setor_id && !setores_ids.includes(setor_id)) setores_ids = [setor_id, ...setores_ids];
  if (!setor_id && setores_ids.length) setor_id = setores_ids[0];
  const os_transicoes = Array.isArray(d.os_transicoes)
    ? d.os_transicoes
        .map((t) => {
          if (typeof t === "string" && t.includes(">")) {
            const [a, b] = t.split(">");
            return { de: parseInt(a, 10), para: parseInt(b, 10) };
          }
          return { de: parseInt(t.de, 10), para: parseInt(t.para, 10) };
        })
        .filter((t) => t.de >= 0 && t.de <= 7 && t.para >= 0 && t.para <= 7 && t.de !== t.para)
    : [];
  const uniqTr = [];
  const seenTr = new Set();
  for (const t of os_transicoes) {
    const k = t.de + ">" + t.para;
    if (seenTr.has(k)) continue;
    seenTr.add(k);
    uniqTr.push(t);
  }
  return {
    login: String(d.login || "").trim().toLowerCase(),
    nome: String(d.nome || "").trim(),
    email: String(d.email || "").trim() || null,
    setor_id,
    setores_ids,
    perfil: String(d.perfil || "usuario"),
    equipe: String(d.equipe || "").trim() || null,
    ativo: d.ativo === false ? 0 : 1,
    vendedor: d.vendedor ? 1 : 0,
    comprador: d.comprador ? 1 : 0,
    autoriza_sc: d.autoriza_sc ? 1 : 0,
    ver_financeiro: d.ver_financeiro ? 1 : 0,
    ver_fin_os: d.ver_fin_os ? 1 : 0,
    ver_val_ctr: d.ver_val_ctr ? 1 : 0,
    abre_retrab: d.abre_retrab ? 1 : 0,
    bonifica_os: d.bonifica_os ? 1 : 0,
    veiculos_ids,
    senha: d.senha ? String(d.senha) : "",
    permissoes_detalhe: limparPermissoesEntrada(d.permissoes_detalhe || d.permissoes),
    os_transicoes: uniqTr,
  };
}
function enriquecerPermissoesFlags(v) {
  const map = /* @__PURE__ */ new Map((v.permissoes_detalhe || []).map((p) => [p.id, p.nivel]));
  if (v.vendedor) ["com-crm", "com-leads", "com-orc"].forEach((x) => map.set(x, "usar"));
  if (v.comprador) map.set("op-compras", "usar");
  v.permissoes_detalhe = [...map.entries()].map(([id, nivel]) => ({ id, nivel }));
  v.permissoes = v.permissoes_detalhe.map((p) => p.id);
  return v;
}
async function gravarVeiculosUsuario(env, usuarioId, perfil, veiculosIds, flags) {
  const ids = perfil === "tecnico" ? veiculosIds || [] : [];
  try {
    await env.DB.prepare("DELETE FROM usuario_veiculos WHERE usuario_id = ?").bind(usuarioId).run();
    for (const vid of ids) {
      await env.DB.prepare("INSERT INTO usuario_veiculos (usuario_id, vehicle_id) VALUES (?, ?)").bind(usuarioId, vid).run();
    }
  } catch (e) {
    console.error("[sgo] usuario_veiculos", e);
  }
  const first = ids[0] || null;
  const isTec = perfil === "tecnico";
  const isVend = !!(flags && flags.vendedor);
  const isComp = !!(flags && flags.comprador);
  try {
    await env.DB.prepare("DELETE FROM user_vehicles WHERE user_id = ?").bind(usuarioId).run();
    for (const vid of ids) {
      await env.DB.prepare(
        "INSERT INTO user_vehicles (user_id, vehicle_id) VALUES (?, ?) ON CONFLICT (user_id, vehicle_id) DO NOTHING",
      )
        .bind(usuarioId, vid)
        .run();
    }
    await env.DB.prepare(
      "UPDATE users SET default_vehicle_id = ?, is_tecnico = ?, is_vendedor = ?, is_comprador = ? WHERE id = ?",
    )
      .bind(first, isTec, isVend, isComp, usuarioId)
      .run();
  } catch (_) {
    /* espelho public pode ainda nao existir */
  }
}
async function validar(env, v, eu, alvo) {
  if (!v.nome || v.nome.length > 80) return "Informe o nome (at\xE9 80 caracteres).";
  if (!/^[a-z0-9._-]{3,40}$/.test(v.login)) return "Usu\xE1rio de acesso: 3 a 40 caracteres, s\xF3 letras sem acento, n\xFAmeros, ponto, h\xEDfen ou sublinhado.";
  if (v.email && (v.email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))) return "E-mail inv\xE1lido.";
  if (!["administrador", "usuario", "tecnico"].includes(v.perfil) && !(alvo && alvo.perfil === "superadmin")) return "Perfil inv\xE1lido.";
  if (v.perfil === "tecnico") v.equipe = v.equipe ? v.equipe.slice(0, 80) : null;
  else v.equipe = null;
  if (v.setor_id) {
    const s = await env.DB.prepare("SELECT id FROM setores WHERE id = ?").bind(v.setor_id).first();
    if (!s) return "Setor inv\xE1lido.";
  }
  for (const sid of v.setores_ids || []) {
    const s = await env.DB.prepare("SELECT id FROM setores WHERE id = ?").bind(sid).first();
    if (!s) return "Setor inv\xE1lido: " + sid;
  }
  const dup = await env.DB.prepare("SELECT id FROM usuarios WHERE login = ? COLLATE NOCASE AND id <> ?").bind(v.login, alvo ? alvo.id : 0).first();
  if (dup) return "J\xE1 existe um usu\xE1rio com esse nome de acesso.";
  if (alvo && alvo.perfil === "superadmin" && eu.perfil !== "superadmin") return "S\xF3 o Super Admin pode alterar o pr\xF3prio cadastro.";
  if (alvo && alvo.id === eu.id && !v.ativo) return "Voc\xEA n\xE3o pode desativar o seu pr\xF3prio usu\xE1rio.";
  if (alvo && alvo.id === eu.id && alvo.perfil === "administrador" && v.perfil !== "administrador") return "Voc\xEA n\xE3o pode tirar o seu pr\xF3prio perfil de Administrador.";
  if (v.senha) {
    const e = validarSenha(v.senha);
    if (e) return e;
  }
  return null;
}
async function gravarPermissoes(env, id, detalhe) {
  const { results } = await env.DB.prepare("SELECT id FROM menu_itens WHERE ativo = 1").all();
  const validos = new Set(results.map((r) => r.id));
  const ops = [env.DB.prepare("DELETE FROM usuario_permissoes WHERE usuario_id = ?").bind(id)];
  const visto = new Set();
  for (const p of detalhe || []) {
    const item = typeof p === "string" ? p : p.id;
    const nivel = typeof p === "string" ? "usar" : nivelLimpo(item, p.nivel);
    if (!validos.has(item) || item === "usuarios" || visto.has(item)) continue;
    visto.add(item);
    ops.push(env.DB.prepare("INSERT INTO usuario_permissoes (usuario_id, item_id, nivel) VALUES (?, ?, ?)").bind(id, item, nivel));
  }
  await env.DB.batch(ops);
}
async function gravarSetoresUsuario(env, id, setoresIds, principal) {
  const ids = Array.isArray(setoresIds) ? [...new Set(setoresIds.map(String).filter(Boolean))] : [];
  if (principal && !ids.includes(principal)) ids.unshift(principal);
  try {
    await env.DB.prepare("DELETE FROM usuario_setores WHERE usuario_id = ?").bind(id).run();
    for (const sid of ids) {
      await env.DB.prepare("INSERT INTO usuario_setores (usuario_id, setor_id) VALUES (?, ?)").bind(id, sid).run();
    }
  } catch (e) {
    console.error("[sgo] usuario_setores", e);
  }
}
async function gravarOsTransicoes(env, id, lista) {
  try {
    await env.DB.prepare("DELETE FROM usuario_os_transicoes WHERE usuario_id = ?").bind(id).run();
    for (const t of lista || []) {
      await env.DB.prepare("INSERT INTO usuario_os_transicoes (usuario_id, de, para) VALUES (?, ?, ?)").bind(id, t.de, t.para).run();
    }
  } catch (e) {
    console.error("[sgo] usuario_os_transicoes", e);
  }
}
async function rotaUsuarios(request, env, url, eu) {
  const m = url.pathname.match(/^\/api\/usuarios(?:\/(\d+))?$/);
  if (!m) return null;
  const id = m[1] ? parseInt(m[1], 10) : null;
  if (!id && request.method === "GET") return json(await carregar(env));
  if (id && request.method === "DELETE") {
    const alvo = await env.DB.prepare("SELECT id, perfil, login, nome FROM usuarios WHERE id = ?").bind(id).first();
    if (!alvo) return json({ erro: "Usu\u00e1rio n\u00e3o encontrado." }, 404);
    if (alvo.perfil === "superadmin") return json({ erro: "O Super Admin n\u00e3o pode ser apagado." }, 400);
    if (alvo.id === eu.id) return json({ erro: "Voc\u00ea n\u00e3o pode apagar o seu pr\u00f3prio usu\u00e1rio." }, 400);
    try { await env.DB.prepare("DELETE FROM usuario_veiculos WHERE usuario_id = ?").bind(id).run(); } catch (_) {}
    try { await env.DB.prepare("DELETE FROM usuario_setores WHERE usuario_id = ?").bind(id).run(); } catch (_) {}
    try { await env.DB.prepare("DELETE FROM usuario_os_transicoes WHERE usuario_id = ?").bind(id).run(); } catch (_) {}
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessoes WHERE usuario_id = ?").bind(id),
      env.DB.prepare("DELETE FROM usuario_permissoes WHERE usuario_id = ?").bind(id),
      env.DB.prepare("DELETE FROM usuarios WHERE id = ?").bind(id),
    ]);
    try {
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), eu.login, "usuarios", String(id), alvo.login, ("Usu\u00e1rio apagado \u00b7 " + alvo.nome).slice(0, 300)).run();
    } catch (_) {}
    return json({ ok: true });
  }
  let d;
  try {
    d = await lerJson(request, 2e4);
  } catch {
    return json({ erro: "Dados inv\xE1lidos" }, 400);
  }
  const v = limpar(d);
  if (!id && request.method === "POST") {
    const erro = await validar(env, v, eu, null) || (v.senha ? null : "Defina a senha inicial do usu\xE1rio.");
    if (erro) return json({ erro }, 400);
    const salt = aleatorio(16);
    enriquecerPermissoesFlags(v);
    const r = await env.DB.prepare(
      "INSERT INTO usuarios (login, nome, email, setor_id, perfil, equipe, ativo, vendedor, comprador, autoriza_sc, abre_retrab, ver_financeiro, ver_fin_os, ver_val_ctr, bonifica_os, senha_hash, senha_salt, senha_iter) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,100000)"
    ).bind(v.login, v.nome, v.email, v.setor_id, v.perfil, v.equipe, v.ativo, v.vendedor, v.comprador, v.autoriza_sc, v.abre_retrab, v.ver_financeiro, v.ver_fin_os, v.ver_val_ctr, v.bonifica_os, await hashSenha(v.senha, salt), salt).run();
    const novo = r.meta.last_row_id;
    await gravarPermissoes(env, novo, v.perfil === "tecnico" ? [] : v.permissoes_detalhe);
    await gravarSetoresUsuario(env, novo, v.setores_ids, v.setor_id);
    await gravarOsTransicoes(env, novo, v.perfil === "tecnico" ? [] : v.os_transicoes);
    await gravarVeiculosUsuario(env, novo, v.perfil, v.veiculos_ids, v);
    return json({ ok: true, id: novo });
  }
  if (id && request.method === "PUT") {
    const alvo = await env.DB.prepare("SELECT id, perfil, ativo FROM usuarios WHERE id = ?").bind(id).first();
    if (!alvo) return json({ erro: "Usu\xE1rio n\xE3o encontrado." }, 404);
    if (alvo.perfil === "superadmin") {
      v.perfil = "superadmin";
      v.ativo = 1;
    }
    const erro = await validar(env, v, eu, alvo);
    if (erro) return json({ erro }, 400);
    enriquecerPermissoesFlags(v);
    const ops = [env.DB.prepare(
      "UPDATE usuarios SET login = ?, nome = ?, email = ?, setor_id = ?, perfil = ?, equipe = ?, ativo = ?, vendedor = ?, comprador = ?, autoriza_sc = ?, abre_retrab = ?, ver_financeiro = ?, ver_fin_os = ?, ver_val_ctr = ?, bonifica_os = ?, atualizado_em = datetime('now') WHERE id = ?"
    ).bind(v.login, v.nome, v.email, v.setor_id, v.perfil, v.equipe, v.ativo, v.vendedor, v.comprador, v.autoriza_sc, v.abre_retrab, v.ver_financeiro, v.ver_fin_os, v.ver_val_ctr, v.bonifica_os, id)];
    if (v.senha) {
      const salt = aleatorio(16);
      ops.push(env.DB.prepare("UPDATE usuarios SET senha_hash = ?, senha_salt = ?, senha_iter = 100000, tentativas = 0, bloqueado_ate = 0 WHERE id = ?").bind(await hashSenha(v.senha, salt), salt, id));
    }
    if (v.senha || !v.ativo || v.perfil !== alvo.perfil) ops.push(env.DB.prepare("DELETE FROM sessoes WHERE usuario_id = ?").bind(id));
    if (d.desbloquear) ops.push(env.DB.prepare("UPDATE usuarios SET tentativas = 0, bloqueado_ate = 0 WHERE id = ?").bind(id));
    await env.DB.batch(ops);
    if (alvo.perfil !== "superadmin") await gravarPermissoes(env, id, v.perfil === "tecnico" ? [] : v.permissoes_detalhe);
    await gravarSetoresUsuario(env, id, v.setores_ids, v.setor_id);
    await gravarOsTransicoes(env, id, v.perfil === "tecnico" ? [] : v.os_transicoes);
    await gravarVeiculosUsuario(env, id, v.perfil, v.veiculos_ids, v);
    return json({ ok: true });
  }
  return json({ erro: "M\xE9todo n\xE3o permitido" }, 405);
}
async function rotaEquipes(env) {
  const [t, a] = await env.DB.batch([
    env.DB.prepare("SELECT id, nome, equipe FROM usuarios WHERE perfil = 'tecnico' AND ativo = 1 ORDER BY nome COLLATE NOCASE"),
    env.DB.prepare("SELECT id, nome FROM auxiliares WHERE ativo = 1 ORDER BY nome COLLATE NOCASE")
  ]);
  return json({ tecnicos: t.results, auxiliares: a.results });
}
async function rotaAuxiliares(request, env, url) {
  const m = url.pathname.match(/^\/api\/auxiliares(?:\/(\d+))?$/);
  if (!m) return null;
  const id = m[1] ? parseInt(m[1], 10) : null;
  if (!id && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT id, nome, ativo FROM auxiliares ORDER BY nome COLLATE NOCASE").all();
    return json({ auxiliares: results.map((a) => ({ ...a, ativo: !!a.ativo })) });
  }
  let d;
  try {
    d = await lerJson(request, 2e3);
  } catch {
    return json({ erro: "Dados inv\xE1lidos" }, 400);
  }
  const nome = String(d.nome || "").trim().replace(/\s+/g, " ");
  if (!nome || nome.length > 80) return json({ erro: "Informe o nome do auxiliar (at\xE9 80 caracteres)." }, 400);
  const dup = await env.DB.prepare("SELECT id FROM auxiliares WHERE nome = ? COLLATE NOCASE AND id <> ?").bind(nome, id || 0).first();
  if (dup) return json({ erro: "J\xE1 existe um auxiliar com esse nome." }, 400);
  if (!id && request.method === "POST") {
    const r = await env.DB.prepare("INSERT INTO auxiliares (nome) VALUES (?)").bind(nome).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (id && request.method === "PUT") {
    const r = await env.DB.prepare("UPDATE auxiliares SET nome = ?, ativo = ? WHERE id = ?").bind(nome, d.ativo === false ? 0 : 1, id).run();
    if (!r.meta.changes) return json({ erro: "Auxiliar n\xE3o encontrado." }, 404);
    return json({ ok: true });
  }
  return json({ erro: "M\xE9todo n\xE3o permitido" }, 405);
}

// src/docs.js
var COLECOES = {
  os: {
    tabela: "ordens_servico",
    extra: (d) => { const s = Math.trunc(Number(d.stage)); return { stage: Number.isFinite(s) && s >= 0 ? s : 0 }; },
    numero: (n) => String(n).padStart(5, "0"),
    parse: (num) => parseInt(num, 10) || 0
  },
  tickets: {
    tabela: "tickets",
    extra: (d) => ({ status: d.status, setores: JSON.stringify(Array.isArray(d.setores) ? d.setores : []) }),
    numero: (n) => "TK-" + String(n).padStart(4, "0"),
    parse: (num) => parseInt(String(num).replace(/\D/g, ""), 10) || 0
  }
};
var STATUS_TK = ["aberto", "andamento", "encaminhado", "teste", "resolvido", "os"];
async function listarDocs(env, col, desde) {
  const c = COLECOES[col];
  const stmt = desde ? env.DB.prepare(`SELECT id, versao, dados FROM ${c.tabela} WHERE atualizado_em > ? ORDER BY atualizado_em`).bind(desde) : env.DB.prepare(`SELECT id, versao, dados FROM ${c.tabela} ORDER BY num`);
  const { results } = await stmt.all();
  return results.map((r) => ({ id: r.id, versao: r.versao, dados: JSON.parse(r.dados) }));
}
async function proximoNumero(env, col) {
  const c = COLECOES[col];
  const { results } = await env.DB.prepare(`SELECT num FROM ${c.tabela}`).all();
  const max = results.reduce((m, r) => Math.max(m, c.parse(r.num)), 0);
  return c.numero(max + 1);
}
async function salvarDoc(env, request, col, id, email, usuario) {
  const c = COLECOES[col];
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "Identificador inv\xE1lido" }, 400);
  const corpo = await request.text();
  if (corpo.length > (col === "tickets" ? 25e5 : 4e5)) return json({ erro: "Registro grande demais" }, 413);
  let entrada;
  try {
    entrada = JSON.parse(corpo);
  } catch {
    return json({ erro: "JSON inv\xE1lido" }, 400);
  }
  const dados = entrada && entrada.dados;
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return json({ erro: "Dados ausentes" }, 400);
  if (col === "tickets" && !STATUS_TK.includes(dados.status)) return json({ erro: "Status inv\xE1lido" }, 400);
  dados.id = id;
  const agora = Date.now();
  const extra = c.extra(dados);
  const atual = await env.DB.prepare(
    col === "os"
      ? `SELECT versao, num, stage FROM ${c.tabela} WHERE id = ?`
      : col === "tickets"
      ? `SELECT versao, num, status, setores, dados FROM ${c.tabela} WHERE id = ?`
      : `SELECT versao, num FROM ${c.tabela} WHERE id = ?`,
  ).bind(id).first();
  if (col === "os" && usuario && atual && Number.isInteger(Number(dados.stage)) && Number(dados.stage) !== Number(atual.stage)) {
    const papel = String(entrada.papel_os || entrada.role || "").trim();
    const papeis = papeisOsDoUsuario(usuario);
    const papelAtivo = papeis.includes(papel) ? papel : papeis[0];
    if (!podeMoverOsStage(usuario, atual.stage, dados.stage, papelAtivo)) {
      return json({ erro: "Voc\xEA n\xE3o pode mover esta OS de " + (Number(atual.stage) + 1) + " para " + (Number(dados.stage) + 1) + " com o seu setor/libera\xE7\xE3o." }, 403);
    }
    if (!ehAdmin(usuario) && Number(atual.stage) === 2 && Number(dados.stage) === 1) {
      const falta = (Array.isArray(dados.itens) ? dados.itens : []).some((it) => it && (it.st === "comprar" || it.st === "comprado"));
      if (falta) return json({ erro: "Ainda h\xE1 material aguardando compra ou chegada. A OS s\xF3 volta para Separa\xE7\xE3o depois que o Estoque der entrada no \xFAltimo item." }, 409);
    }
  }
  if (col === "tickets" && usuario && atual && !ehAdmin(usuario)) {
    const setoresAnt = parseSetoresTicket(atual.setores);
    const setoresTk = Array.isArray(dados.setores) && dados.setores.length ? dados.setores.map((s) => String(s)) : setoresAnt;
    const statusAnt = String(atual.status || "");
    const statusNovo = String(dados.status || "");
    const fechando = statusNovo === "resolvido" && statusAnt !== "resolvido" && statusAnt !== "os";
    const reabrindo = (statusAnt === "resolvido" || statusAnt === "os") && statusNovo !== "resolvido" && statusNovo !== "os" && STATUS_TK.includes(statusNovo);
    if ((fechando || reabrindo) && !podeAgirNoTicket(usuario, setoresTk)) {
      return json({
        erro: fechando
          ? "S\xF3 o setor respons\xE1vel pode resolver este ticket."
          : "S\xF3 o setor respons\xE1vel pode reabrir este ticket.",
      }, 403);
    }
  }
  const ultimo = (lista) => Array.isArray(lista) && lista.length ? lista[lista.length - 1] : null;
  const h2 = col === "os" ? ultimo(dados.hist) : ultimo(dados.tl);
  const acao = h2 ? String(h2.acao || h2.titulo || "").slice(0, 300) : null;
  if (!atual) {
    if (col === "os" && dados.bonif) delete dados.bonif;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      dados.num = await proximoNumero(env, col);
      const campos = ["id", "num", ...Object.keys(extra), "dados", "versao", "atualizado_em", "atualizado_por"];
      const valores = [id, dados.num, ...Object.values(extra), JSON.stringify(dados), 1, agora, email];
      try {
        await env.DB.batch([
          env.DB.prepare(`INSERT INTO ${c.tabela} (${campos.join(",")}) VALUES (${campos.map(() => "?").join(",")})`).bind(...valores),
          env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, email, col, id, dados.num, acao)
        ]);
        return json({ id, versao: 1, dados });
      } catch (e) {
        if (!/UNIQUE/i.test(String(e && e.message))) throw e;
      }
    }
    return json({ erro: "N\xE3o foi poss\xEDvel gerar o n\xFAmero. Tente de novo." }, 409);
  }
  if (entrada.versao !== atual.versao) {
    const doc = await env.DB.prepare(`SELECT id, versao, dados FROM ${c.tabela} WHERE id = ?`).bind(id).first();
    return json({ erro: "conflito", atual: { id: doc.id, versao: doc.versao, dados: JSON.parse(doc.dados) } }, 409);
  }
  let avisoPush = "";
  if (col === "os" && atual) {
    try {
      const ant = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(id).first();
      const velho = ant && ant.dados ? JSON.parse(ant.dados) : {};
      const novoEnvio = dados.envio && dados.envio.tecnicoId;
      const velhoEnvio = velho.envio && velho.envio.tecnicoId;
      const novoTec = dados.tecnicoId;
      const velhoTec = velho.tecnicoId;
      if (novoEnvio && String(novoEnvio) !== String(velhoEnvio || "")) avisoPush = String(novoEnvio);
      else if (!novoEnvio && novoTec && String(novoTec) !== String(velhoTec || "") && Number(dados.stage) === 4) avisoPush = String(novoTec);
    } catch { avisoPush = ""; }
  }
  if (col === "os" && atual) {
    /* bonificação: só o servidor muda (/api/os/bonificar); o quadro não sobrescreve nem inventa aprovação */
    try {
      const ab = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(id).first();
      const vb = ab && ab.dados ? JSON.parse(ab.dados).bonif : null;
      if (vb) dados.bonif = vb; else delete dados.bonif;
    } catch { /* segue com o que veio */ }
  }
  if (col === "os" && Number(dados.stage) >= 6) {
    const prev = await env.DB.prepare("SELECT stage FROM ordens_servico WHERE id = ?").bind(id).first();
    if (prev && Number(prev.stage) < 6) {
      if (dados.pausa) return json({ erro: "A OS está pausada. Retome antes de concluir." }, 409);
      // Checklist ainda não é obrigatório para concluir a OS.
    }
  }
  dados.num = atual.num;
  const sets = Object.keys(extra).map((k) => `${k} = ?`).concat(["dados = ?", "versao = versao + 1", "atualizado_em = ?", "atualizado_por = ?"]);
  const r = await env.DB.batch([
    env.DB.prepare(`UPDATE ${c.tabela} SET ${sets.join(", ")} WHERE id = ? AND versao = ?`).bind(...Object.values(extra), JSON.stringify(dados), agora, email, id, atual.versao),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, email, col, id, dados.num, acao)
  ]);
  if (!r[0].meta.changes) return json({ erro: "conflito" }, 409);
  if (col === "os" && Number(dados.stage) >= 7) { try { await crmLiberarDaOS(env, dados, email); } catch (e) {} }
  if (col === "os") { try { await crmDaOS(env, dados, email); } catch (e) {} try { await cmpSyncDaOS(env, dados, email); } catch (e) {} try { await estReconciliarOS(env, dados, email); } catch (e) {} if (avisoPush) { try { await avisarTecnicoPush(env, avisoPush, dados); } catch (e) {} } }
  if (col === "tickets") {
    try {
      const bruto = atual.dados;
      const antes = typeof bruto === "string" ? JSON.parse(bruto) : bruto || {};
      const { avisarChamadoWhatsApp } = await import("./ticket-whatsapp.ts");
      await avisarChamadoWhatsApp(antes, dados);
    } catch (e) {
      console.error("[ticket-whatsapp]", e);
    }
  }
  return json({ id, versao: atual.versao + 1, dados });
}
function diaOs(ms) {
  const n = Number(ms);
  if (!n) return "";
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return "";
  const p = (x) => (x < 10 ? "0" : "") + x;
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
function resumoHistorico(d, row) {
  return {
    id: row.id,
    num: d.num || row.num || "",
    cliente: txt(d.cliente, 160),
    cidade: txt(d.cidade, 80),
    servico: txt(d.servico, 200),
    tecnico: txt(d.tecnico, 120),
    tipo: txt(d.tipo, 40),
    sub: txt(d.sub, 80),
    agenda: txt(d.agenda, 80),
    finDate: txt(d.finDate, 10),
    executou: txt(d.fech && Array.isArray(d.fech.pessoas) ? d.fech.pessoas.join(", ") : "", 200),
    quando: Number(row.atualizado_em) || 0
  };
}
function detalheHistorico(d, row) {
  const rel = d.rel && typeof d.rel === "object" ? d.rel : {};
  const fotos = (Array.isArray(rel.fotos) ? rel.fotos : []).filter((f) => typeof f === "string" && (f.startsWith("/api/fotos/") || f.startsWith("data:image"))).slice(0, 30);
  const assinatura = typeof rel.assinatura === "string" && (rel.assinatura.startsWith("/api/fotos/") || rel.assinatura.startsWith("data:image")) ? rel.assinatura : "";
  return Object.assign(resumoHistorico(d, row), {
    obs: txt(d.obs, 2000),
    subproblema: d.subproblema && d.subproblema.nome ? { nome: txt(d.subproblema.nome, 120), problema: txt(d.subproblema.problema, 120) } : null,
    rel: { texto: txt(rel.texto, 4000), fotos, assinatura, assinNome: txt(rel.assinNome, 120), por: txt(rel.por, 120), quando: txt(rel.quando, 40) },
    itens: (Array.isArray(d.itens) ? d.itens : []).slice(0, 80).map((i) => ({
      qtd: txt(i.qtd, 20),
      nome: txt(i.nome, 160),
      st: txt(i.st, 20),
      usado: i.usado == null || i.usado === "" ? null : osQtdNum(i.usado),
      dev: i.dev == null || i.dev === "" ? null : osQtdNum(i.dev)
    })),
    checks: (Array.isArray(d.checks) ? d.checks : []).slice(0, 20).map((ch) => ({
      id: String(ch.id || ""),
      nome: txt(ch.nome, 120),
      status: ch.status === "feito" ? "feito" : "pendente",
      obs: txt(ch.obs, 2000),
      itens: (Array.isArray(ch.itens) ? ch.itens : []).slice(0, 40).map((it) => ({
        id: String(it.id || ""),
        rotulo: txt(it.rotulo, 200),
        resultado: it.resultado === "ok" || it.resultado === "nok" || it.resultado === "na" ? it.resultado : "",
        obs: txt(it.obs, 500),
        valor: it.valor == null ? "" : txt(String(it.valor) + (it.unidade ? " " + it.unidade : ""), 220),
        fotos: (Array.isArray(it.fotos) ? it.fotos : []).map(String).filter((f) => /^[a-z0-9-]{8,40}$/i.test(f)).slice(0, 30).map((f) => "/api/fotos/" + encodeURIComponent(String(row.id || d.id || "")) + "/" + f + ".jpg")
      }))
    })),
    hist: (Array.isArray(d.hist) ? d.hist : []).slice(-40).map((h) => ({ quando: txt(h.quando, 40), quem: txt(h.quem, 80), acao: txt(h.acao, 300) }))
  });
}
/* O Histórico de OS saiu do menu principal: agora abre pelo botão "Histórico de OS" nos Relatórios de OS
 * (e pelo atalho do Quadro de OS). Aqui só desliga o item antigo do menu, se ele existir. */
var MENU_HIST_OK = false;
var MENU_RELFIN_OK = false;
/* Item "Relatório financeiro" logo abaixo de "Relatórios de OS" (quem vê: ver regra do at-relfin no login) */
async function garantirMenuRelFin(env) {
  const ja = await env.DB.prepare("SELECT id FROM menu_itens WHERE id = ?").bind("at-relfin").first();
  if (ja) return;
  const base = await env.DB.prepare("SELECT grupo, ordem, pai FROM menu_itens WHERE id = ?").bind("at-rel").first();
  if (!base) return;
  await env.DB.prepare("UPDATE menu_itens SET ordem = ordem + 1 WHERE ordem > ?").bind(Number(base.ordem || 0)).run();
  await env.DB.prepare("INSERT INTO menu_itens (id, grupo, titulo, ordem, pai, destino, url, ativo) VALUES (?,?,?,?,?,?,?,1)").bind("at-relfin", base.grupo, "Relatório financeiro", Number(base.ordem || 0) + 1, base.pai || null, "novo", "/assistencia/relatorio-financeiro").run();
}
/* ===== Abas do Relatório financeiro como permissões próprias (subitens do menu, como no Estoque) =====
 * Antes o Relatório financeiro inteiro seguia o "Vê análise financeira das OS" do usuário. Agora cada aba tem
 * a sua permissão em Usuários. Na primeira vez: quem tinha o "Vê análise financeira das OS" ganha as três abas,
 * e quem tem o Quadro de OS e ainda não tinha "OS finalizadas" ganha essa tela (antes ela vinha junto sozinha). */
var RELFIN_ABAS = [
  ["at-relfin-os", "Análise das OS", "analise"],
  ["at-relfin-omie", "OS enviadas para a Omie", "omie"],
  ["at-relfin-prev", "Manutenção preventiva", "prev"],
];
var MENU_RELFIN_ABAS_OK = false;
async function garantirAbasRelFin(env) {
  const ja = await env.DB.prepare("SELECT id FROM menu_itens WHERE id = ?").bind(RELFIN_ABAS[0][0]).first();
  if (ja) return;
  await garantirMenuFinalizadas(env);
  await garantirMenuRelFin(env);
  const pai = await env.DB.prepare("SELECT grupo, ordem FROM menu_itens WHERE id = ?").bind("at-relfin").first();
  if (!pai) return;
  await ordenarAssistencia(env);
  const p2 = await env.DB.prepare("SELECT grupo, ordem FROM menu_itens WHERE id = ?").bind("at-relfin").first();
  for (let i = 0; i < RELFIN_ABAS.length; i++) {
    const [id, titulo, aba] = RELFIN_ABAS[i];
    await env.DB.prepare("INSERT INTO menu_itens (id, grupo, titulo, ordem, pai, destino, url, ativo) VALUES (?,?,?,?,?,?,?,1)")
      .bind(id, p2.grupo, titulo, Number(p2.ordem || 0) * 10 + i + 1, "at-relfin", "novo", "/assistencia/relatorio-financeiro?aba=" + aba).run();
    await env.DB.prepare(`INSERT INTO usuario_permissoes (usuario_id, item_id, nivel)
      SELECT u.id, ?, 'usar' FROM usuarios u WHERE u.ver_fin_os = 1
        AND NOT EXISTS (SELECT 1 FROM usuario_permissoes x WHERE x.usuario_id = u.id AND x.item_id = ?)`).bind(id, id).run();
  }
  await env.DB.prepare(`INSERT INTO usuario_permissoes (usuario_id, item_id, nivel)
    SELECT p.usuario_id, 'at-fin', COALESCE(p.nivel, 'usar') FROM usuario_permissoes p WHERE p.item_id = 'at-os'
      AND NOT EXISTS (SELECT 1 FROM usuario_permissoes x WHERE x.usuario_id = p.usuario_id AND x.item_id = 'at-fin')`).run();
}
/* Deixa a Assistência Técnica numa ordem só (no menu e em Usuários), sem itens empatados na mesma posição. */
async function ordenarAssistencia(env) {
  const ordem = ["at-os", "at-fin", "at-agenda", "at-check", "at-equipes", "at-prev", "at-rel", "at-relfin"];
  const { results } = await env.DB.prepare("SELECT id, ordem, pai FROM menu_itens").all();
  const base = results.find((r) => r.id === "at-os");
  if (!base) return;
  const b = Number(base.ordem || 0), ult = b + ordem.length - 1;
  const outros = results.filter((r) => !r.pai && ordem.indexOf(r.id) < 0 && Number(r.ordem) > b);
  const prox = outros.reduce((m, r) => Math.min(m, Number(r.ordem)), Infinity);
  if (prox <= ult) await env.DB.prepare("UPDATE menu_itens SET ordem = ordem + ? WHERE ordem >= ? AND id NOT IN ('" + ordem.join("','") + "')").bind(ult + 1 - prox, prox).run();
  for (let i = 0; i < ordem.length; i++) await env.DB.prepare("UPDATE menu_itens SET ordem = ? WHERE id = ?").bind(b + i, ordem[i]).run();
}
async function garantirMenuHistorico(env) {
  if (MENU_HIST_OK) return;
  await env.DB.prepare("UPDATE menu_itens SET ativo = 0 WHERE id = ? AND ativo <> 0").bind("at-hist").run();
  MENU_HIST_OK = true;
}
/* ===== OS finalizadas (depois do passo 8 · fechamento com o cliente) =====
 * Passo 8 do quadro = "Finalizado / Fechamento com cliente". Quando o fechamento com o cliente é feito, a OS
 * ganha dados.fechCli e sai do quadro para a tela "OS finalizadas", onde fica o envio para a Omie.
 * OS finalizadas antes de FECH_CLI_DESDE contam como já fechadas (não lotam a coluna 8). fechCli === false
 * força a OS de volta para o passo 8. */
var FECH_CLI_DESDE = "2026-12-05";
var MENU_FIN_OK = false;
function osFechadaCli(d) {
  if (!d || Number(d.stage) !== 7) return false;
  if (d.fechCli === false) return false;
  return !!d.fechCli || String(d.finDate || "") < FECH_CLI_DESDE;
}
async function garantirMenuFinalizadas(env) {
  const ja = await env.DB.prepare("SELECT id FROM menu_itens WHERE id = ?").bind("at-fin").first();
  if (ja) return;
  const base = await env.DB.prepare("SELECT grupo, ordem, pai FROM menu_itens WHERE id = ?").bind("at-os").first();
  if (!base) return;
  /* abre espaço logo abaixo do Quadro de OS (desloca os itens seguintes, mantendo a ordem entre eles) */
  await env.DB.prepare("UPDATE menu_itens SET ordem = ordem + 1 WHERE ordem > ?").bind(Number(base.ordem || 0)).run();
  await env.DB.prepare("INSERT INTO menu_itens (id, grupo, titulo, ordem, pai, destino, url, ativo) VALUES (?,?,?,?,?,?,?,1)").bind("at-fin", base.grupo, "OS finalizadas", Number(base.ordem || 0) + 1, base.pai || null, "novo", "/assistencia/finalizadas").run();
  await env.DB.prepare("INSERT INTO usuario_permissoes (usuario_id, item_id) SELECT usuario_id, 'at-fin' FROM usuario_permissoes p WHERE p.item_id = 'at-os' AND NOT EXISTS (SELECT 1 FROM usuario_permissoes x WHERE x.usuario_id = p.usuario_id AND x.item_id = 'at-fin')").run();
}
/* Qtd numérica de item da OS ("100x", 90, "90,5"). */
function osQtdNum(q) {
  const n = parseFloat(String(q == null ? "" : q).replace(",", ".").replace(/x$/i, ""));
  return isFinite(n) ? n : 0;
}
function osNomeNorm(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
/* Mapa nome → quantidade realmente aplicada (conferência técnico/estoque). */
function osUsadoPorNome(d) {
  const out = {};
  for (const t of Array.isArray(d && d.itens) ? d.itens : []) {
    if (!t || !t.nome || t.st !== "aplicado") continue;
    if (t.usado == null || t.usado === "") continue;
    out[osNomeNorm(t.nome)] = Math.max(0, osQtdNum(t.usado));
  }
  return out;
}
/* Prévia do que vai para a Omie (mesma regra do envio: produtos da OS/orçamento + material adicional não coberto;
 * mão de obra do fechamento ou, sem fechamento, a prevista no orçamento). O valor final é conferido no envio.
 * Qtd cobrada: se o item foi conferido como aplicado, usa `usado` (o que realmente ficou no cliente), não a qtd do orçamento/saída. */
function faturamentoPrevio(d) {
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const f = d.fech && typeof d.fech === "object" ? d.fech : {};
  const usadoPorNome = osUsadoPorNome(d);
  const produtos = (Array.isArray(d.produtosOrc) ? d.produtosOrc : []).filter((p) => p && (Number(p.qtd) > 0 || p.nome || p.descricao)).map((p) => {
    const nome = p.descricao || p.nome;
    const qOrc = osQtdNum(p.qtd);
    const k = osNomeNorm(nome);
    const q = Object.prototype.hasOwnProperty.call(usadoPorNome, k) ? usadoPorNome[k] : Math.max(1, Math.round(qOrc || 1));
    const u = Number(p.preco) || (qOrc > 0 ? (Number(p.total) || 0) / qOrc : 0);
    return { descricao: txt(nome, 160), codigo: txt(p.codigo, 40), qtd: q, unit: r2(u), total: r2(u * q), origem: d.orcamento && d.orcamento.num ? "Orçamento " + txt(d.orcamento.num, 30) : "Produtos da OS" };
  }).filter((p) => p.qtd > 0);
  for (const m of Array.isArray(f.mat) ? f.mat : []) {
    if (!m || !(Number(m.qtd) > 0)) continue;
    const u = m.coberto ? 0 : Number(m.preco) || 0;
    produtos.push({ descricao: txt(m.descricao, 160), codigo: txt(m.codigo, 40), qtd: Number(m.qtd), unit: r2(u), total: r2(u * Number(m.qtd)), origem: m.coberto ? "Adicional da OS · coberto" : "Adicional da OS" });
  }
  let servicos, fonteMO;
  if (f.valorMO != null) {
    servicos = (Array.isArray(f.mo) ? f.mo : []).filter((x) => x && Number(x.qtd) > 0).map((x) => ({ descricao: txt(x.descricao, 160), unidade: txt(x.unidade, 20), qtd: Number(x.qtd), unit: r2(x.preco), total: r2(Number(x.qtd) * (Number(x.preco) || 0)) }));
    const soma = servicos.reduce((t, x) => t + x.total, 0);
    if (Math.abs(soma - (Number(f.valorMO) || 0)) > 0.01) servicos = [{ descricao: "Mão de obra" + (f.ajuste ? " (ajustada: " + txt(f.ajuste, 120) + ")" : ""), unidade: "", qtd: 1, unit: r2(f.valorMO), total: r2(f.valorMO) }];
    fonteMO = "fechamento da OS";
  } else {
    servicos = (Array.isArray(d.servicosOrc) ? d.servicosOrc : []).filter((x) => x && Number(x.qtd) > 0).map((x) => ({ descricao: txt(x.descricao, 160), unidade: txt(x.unidade, 20), qtd: Number(x.qtd), unit: r2(x.preco), total: r2(x.total != null ? x.total : Number(x.qtd) * (Number(x.preco) || 0)) }));
    fonteMO = "prevista no orçamento (OS sem fechamento)";
  }
  const bruto = produtos.reduce((t, x) => t + x.total, 0);
  const desconto = r2(Math.min(bruto, Math.max(0, Number(d.descontoProd) || 0)));
  const valorProdutos = r2(bruto - desconto), valorServicos = r2(servicos.reduce((t, x) => t + x.total, 0));
  return { produtos, servicos, desconto, valorProdutos, valorServicos, total: r2(valorProdutos + valorServicos), fonteMO, cobertura: f.cobertura ? f.cobertura.tipo || "contrato" : "" };
}
/* ===== Bonificação da OS (passo 8) =====
 * A OS bonificada não é cobrada do cliente e não vai para a Omie. Quem tem "Pode bonificar OS" (Usuários › Quadro de OS)
 * pede a bonificação com o motivo (o pedido já conta como a 1ª aprovação); outra pessoa autorizada aprova. Com
 * BONIF_MINIMO aprovações de pessoas diferentes a OS sai do quadro para OS finalizadas, marcada como bonificada.
 * dados.bonif = { status: pendente|aprovada|recusada, motivo, pedido:{id,nome,quando}, aprov:[{id,nome,quando}], recusa? }
 * Só o servidor muda dados.bonif (o salvar do quadro mantém o que está no banco). */
var BONIF_MINIMO = 2;
function osBonificada(d) {
  return !!(d && d.bonif && d.bonif.status === "aprovada");
}
async function osBonificarRota(request, env, usuario) {
  const u = usuario && typeof usuario === "object" ? usuario : null;
  if (!u) return json({ erro: "Entre no sistema de novo." }, 401);
  if (!podeBonificar(u)) return json({ erro: "Você não tem a permissão \"Pode bonificar OS\". Peça ao administrador (Usuários › Quadro de OS)." }, 403);
  let b = {}; try { b = await request.json(); } catch (e) { b = {}; }
  const acao = String(b.acao || "");
  if (["pedir", "aprovar", "recusar"].indexOf(acao) < 0) return json({ erro: "Ação inválida." }, 400);
  const motivo = txt(b.motivo, 400).trim();
  if (acao === "pedir" && motivo.length < 3) return json({ erro: "Escreva o motivo da bonificação." }, 400);
  for (let tent = 0; tent < 3; tent++) {
    const row = await env.DB.prepare("SELECT id, num, stage, dados, versao FROM ordens_servico WHERE id = ?").bind(String(b.id || "")).first();
    if (!row) return json({ erro: "OS não encontrada." }, 404);
    let d; try { d = JSON.parse(row.dados || "{}"); } catch (e) { return json({ erro: "OS com dados inválidos." }, 400); }
    d.stage = Number(row.stage);
    if (d.stage !== 7) return json({ erro: "Só a OS no passo 8 (Finalizado / Fechamento com cliente) pode ser bonificada." }, 409);
    if (d.faturamento && d.faturamento.status === "enviado") return json({ erro: "Esta OS já foi enviada para a Omie." }, 409);
    const agora = Date.now(), nome = txt(u.nome || u.login, 80), eu = { id: u.id, nome, quando: agora };
    const bo = d.bonif && typeof d.bonif === "object" ? d.bonif : null;
    let acaoHist = "";
    if (acao === "pedir") {
      if (bo && bo.status === "pendente") return json({ erro: "A bonificação desta OS já está aguardando aprovação." }, 409);
      if (bo && bo.status === "aprovada") return json({ erro: "Esta OS já está bonificada." }, 409);
      if (osFechadaCli(d)) return json({ erro: "Esta OS já está em OS finalizadas." }, 409);
      d.bonif = { status: "pendente", motivo, pedido: eu, aprov: [eu], minimo: BONIF_MINIMO };
      acaoHist = "Bonificação pedida (" + motivo + ") · aguardando a aprovação de mais " + (BONIF_MINIMO - 1) + (BONIF_MINIMO - 1 === 1 ? " pessoa autorizada" : " pessoas autorizadas");
    } else {
      if (!bo || bo.status !== "pendente") return json({ erro: "Não há bonificação aguardando aprovação nesta OS." }, 409);
      const aprov = Array.isArray(bo.aprov) ? bo.aprov : [];
      if (acao === "aprovar") {
        if (aprov.some((a) => String(a.id) === String(u.id))) return json({ erro: "Você já aprovou esta bonificação. Falta outra pessoa autorizada aprovar." }, 409);
        const lista = aprov.concat([eu]);
        const min = Math.max(2, Number(bo.minimo) || BONIF_MINIMO);
        if (lista.length >= min) {
          d.bonif = Object.assign({}, bo, { status: "aprovada", aprov: lista, aprovadaEm: agora });
          d.fechCli = { quando: agora, por: nome, bonificada: true };
          acaoHist = "Bonificação aprovada por " + lista.map((a) => a.nome).join(" e ") + " → OS finalizadas (bonificada, sem cobrança)";
        } else {
          d.bonif = Object.assign({}, bo, { aprov: lista });
          acaoHist = "Bonificação aprovada por " + nome + " (" + lista.length + " de " + min + ")";
        }
      } else {
        const proprio = bo.pedido && String(bo.pedido.id) === String(u.id);
        d.bonif = Object.assign({}, bo, { status: "recusada", recusa: Object.assign({}, eu, { motivo }) });
        acaoHist = (proprio ? "Pedido de bonificação cancelado por " : "Bonificação recusada por ") + nome + (motivo ? " (" + motivo + ")" : "");
      }
    }
    d.hist = (Array.isArray(d.hist) ? d.hist : []).concat([{ quando: rotulo(agora), quem: nome, acao: acaoHist }]);
    const r = await env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(d), agora, u.login, row.id, row.versao).run();
    if (!r.meta.changes) continue;
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", row.id, row.num, acaoHist.slice(0, 300)).run();
    return json({ ok: true, num: row.num, bonif: d.bonif, finalizada: osBonificada(d) });
  }
  return json({ erro: "A OS mudou agora há pouco. Tente de novo." }, 409);
}
/* Escritório inclui foto que o técnico esqueceu (resolução ou item do checklist). O app não usa esta rota. */
async function osIncluirFotos(request, env, u) {
  if (u && !ehAdmin(u) && !podeUsar(u, "at-os") && !podeUsar(u, "at-agenda")) return json({ erro: "Seu acesso é só consulta nesta área." }, 403);
  let b = {};
  try { b = await request.json(); } catch (e) { b = {}; }
  const id = String(b.id || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "OS inválida." }, 400);
  const destino = b.destino === "check" ? "check" : "rel";
  const checkId = String(b.checkId || "");
  const itemId = String(b.itemId || "");
  const urls = (Array.isArray(b.urls) ? b.urls : []).map(String).filter((url) => {
    const m = url.match(/^\/api\/fotos\/([A-Za-z0-9_-]{1,40})\/([a-z0-9-]{8,40})\.jpg$/i);
    return !!(m && m[1] === id);
  }).slice(0, 8);
  if (!urls.length) return json({ erro: "Nenhuma foto válida." }, 400);
  const quem = u ? (u.nome || u.login) : "Assistência";
  for (let tent = 0; tent < 3; tent++) {
    const row = await env.DB.prepare("SELECT id, num, dados, versao FROM ordens_servico WHERE id = ?").bind(id).first();
    if (!row) return json({ erro: "OS não encontrada." }, 404);
    let d;
    try { d = JSON.parse(row.dados || "{}"); } catch (e) { return json({ erro: "OS com dados inválidos." }, 400); }
    if (destino === "rel") {
      const rel = d.rel && typeof d.rel === "object" ? d.rel : { texto: "" };
      const fotos = Array.isArray(rel.fotos) ? rel.fotos.slice() : [];
      for (const url of urls) if (fotos.indexOf(url) < 0) fotos.push(url);
      if (fotos.length > 30) return json({ erro: "Essa resolução já tem o máximo de fotos." }, 400);
      d.rel = Object.assign({}, rel, { fotos: fotos });
    } else {
      let achou = false;
      d.checks = (Array.isArray(d.checks) ? d.checks : []).map((ch) => {
        if (String(ch.id) !== checkId) return ch;
        return Object.assign({}, ch, {
          itens: (Array.isArray(ch.itens) ? ch.itens : []).map((it) => {
            if (String(it.id) !== itemId) return it;
            achou = true;
            const fotos = Array.isArray(it.fotos) ? it.fotos.slice() : [];
            for (const url of urls) {
              const m = url.match(/\/([a-z0-9-]{8,40})\.jpg$/i);
              if (m && fotos.indexOf(m[1]) < 0) fotos.push(m[1]);
            }
            return Object.assign({}, it, { fotos: fotos.slice(0, 30) });
          })
        });
      });
      if (!achou) return json({ erro: "Item do checklist não encontrado." }, 404);
    }
    const agora = Date.now();
    const p2 = (n) => (n < 10 ? "0" : "") + n;
    const dt = new Date(agora - 3 * 36e5);
    const quando = p2(dt.getUTCDate()) + "/" + p2(dt.getUTCMonth() + 1) + " " + p2(dt.getUTCHours()) + ":" + p2(dt.getUTCMinutes());
    const acao = (destino === "rel" ? "Foto incluída na resolução pelo escritório" : "Foto incluída no checklist pelo escritório") + " (" + urls.length + ")";
    d.hist = (Array.isArray(d.hist) ? d.hist : []).concat([{ quando: quando, quem: quem, acao: acao }]);
    const r = await env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(d), agora, u ? u.login : "sistema", row.id, row.versao).run();
    if (!r.meta.changes) continue;
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u ? u.login : "sistema", "os", row.id, row.num, acao.slice(0, 300)).run();
    return json({ ok: true });
  }
  return json({ erro: "A OS mudou agora há pouco. Tente de novo." }, 409);
}
/* OS finalizadas antes de existir o procedimento de envio à Omie: saem da fila "A enviar" sem apagar nada (d.omieDesc). */
function osOmieDesc(d) {
  const x = d && d.omieDesc;
  return x && typeof x === "object" ? { status: "desconsiderada", quando: txt(x.quandoTxt, 40), por: txt(x.por, 80), motivo: txt(x.motivo, 300) } : null;
}
async function osFinalizadasRota(request, env, url, usuario) {
  const u = usuario && typeof usuario === "object" ? usuario : null;
  const pode = !u || ehAdmin(u) || podeVer(u, "at-os") || podeVer(u, "at-fin");
  if (!pode) return json({ erro: "Sem permissão para as OS finalizadas." }, 403);
  if (request.method === "POST" && url.pathname === "/api/os/finalizadas/voltar") {
    if (u && !ehAdmin(u) && !podeUsar(u, "at-os")) return json({ erro: "Seu acesso é só consulta nesta área." }, 403);
    let b = {}; try { b = await request.json(); } catch (e) { b = {}; }
    const row = await env.DB.prepare("SELECT id, num, stage, dados, versao FROM ordens_servico WHERE id = ?").bind(String(b.id || "")).first();
    if (!row) return json({ erro: "OS não encontrada." }, 404);
    let d; try { d = JSON.parse(row.dados || "{}"); } catch (e) { return json({ erro: "OS com dados inválidos." }, 400); }
    if (d.faturamento && d.faturamento.status === "enviado") return json({ erro: "Esta OS já foi enviada para a Omie. Ela não volta para o fechamento com o cliente." }, 409);
    const agora = Date.now(), quem = u ? (u.nome || u.login) : "sistema";
    const p2 = (n) => (n < 10 ? "0" : "") + n, dt = new Date(agora - 3 * 36e5);
    d.fechCli = false;
    const eraBonif = osBonificada(d);
    if (d.bonif) delete d.bonif;
    d.hist = (Array.isArray(d.hist) ? d.hist : []).concat([{ quando: p2(dt.getUTCDate()) + "/" + p2(dt.getUTCMonth() + 1) + " " + p2(dt.getUTCHours()) + ":" + p2(dt.getUTCMinutes()), quem, acao: "Voltou para o passo 8 · fechamento com o cliente" + (eraBonif ? " (a bonificação foi desfeita)" : "") }]);
    const r = await env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(d), agora, u ? u.login : "sistema", row.id, row.versao).run();
    if (!r.meta.changes) return json({ erro: "A OS mudou agora há pouco. Atualize e tente de novo." }, 409);
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u ? u.login : "sistema", "os", row.id, row.num, "OS voltou para o fechamento com o cliente").run();
    return json({ ok: true });
  }
  if (request.method === "POST" && url.pathname === "/api/os/finalizadas/faturamento") {
    /* grava o resultado do envio para a Omie feito pela tela OS finalizadas (no quadro quem grava é o próprio quadro) */
    if (u && !ehAdmin(u) && !podeUsar(u, "at-os")) return json({ erro: "Seu acesso é só consulta nesta área." }, 403);
    let b = {}; try { b = await request.json(); } catch (e) { b = {}; }
    const fat = b.faturamento && typeof b.faturamento === "object" ? b.faturamento : null;
    if (!fat || fat.status !== "enviado" || !fat.omie || typeof fat.omie !== "object") return json({ erro: "Envio para a Omie inválido." }, 400);
    for (let tent = 0; tent < 3; tent++) {
      const row = await env.DB.prepare("SELECT id, num, stage, dados, versao FROM ordens_servico WHERE id = ?").bind(String(b.id || "")).first();
      if (!row) return json({ erro: "OS não encontrada." }, 404);
      let d; try { d = JSON.parse(row.dados || "{}"); } catch (e) { return json({ erro: "OS com dados inválidos." }, 400); }
      const h = b.hist && typeof b.hist === "object" ? { quando: txt(b.hist.quando, 40), quem: txt(b.hist.quem, 120), acao: txt(b.hist.acao, 400) } : null;
      if (osBonificada(d)) return json({ erro: "Esta OS foi bonificada (sem cobrança). Ela não vai para a Omie." }, 409);
      d.faturamento = fat;
      if (h && h.acao) d.hist = (Array.isArray(d.hist) ? d.hist : []).concat([h]);
      const agora = Date.now();
      const r = await env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(d), agora, u ? u.login : "sistema", row.id, row.versao).run();
      if (!r.meta.changes) continue;
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u ? u.login : "sistema", "os", row.id, row.num, "OS enviada para a Omie (OS finalizadas)").run();
      return json({ ok: true });
    }
    return json({ erro: "A OS mudou agora há pouco. Tente de novo." }, 409);
  }
  if (request.method !== "GET") return json({ erro: "Método não permitido" }, 405);
  const idDet = String(url.searchParams.get("id") || "");
  if (idDet) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(idDet)) return json({ erro: "Identificador inválido" }, 400);
    const row = await env.DB.prepare("SELECT id, num, stage, dados, atualizado_em FROM ordens_servico WHERE id = ?").bind(idDet).first();
    if (!row || Number(row.stage) !== 7) return json({ erro: "OS finalizada não encontrada." }, 404);
    let d; try { d = JSON.parse(row.dados || "{}"); } catch (e) { return json({ erro: "OS com dados inválidos." }, 400); }
    const f = d.fech || {}, fat = d.faturamento || null, om = (fat && fat.omie) || {};
    return json({
      os: detalheHistorico(d, row),
      card: Object.assign({}, d, { id: row.id, num: row.num, stage: 7 }),
      fat: faturamentoPrevio(d),
      extra: {
        finDate: d.finDate || "", auxiliar: txt(d.auxiliar || f.auxiliar, 80), equipe: txt(f.equipe || d.tecnico, 80),
        minutos: Number(f.minutos) || 0, orcamento: d.orcamento && d.orcamento.num ? txt(d.orcamento.num, 30) : txt(d.orc, 30),
        bonif: osBonificada(d) ? { motivo: txt(d.bonif.motivo, 400), por: (d.bonif.aprov || []).map((a) => txt(a.nome, 80)), em: Number(d.bonif.aprovadaEm) || null } : null,
        resumoFech: txt(f.resumo, 600), fechEm: d.fechCli && d.fechCli.quando ? Number(d.fechCli.quando) : null, fechPor: d.fechCli && d.fechCli.por ? txt(d.fechCli.por, 80) : "",
        fechMeio: d.fechCli && d.fechCli.meio ? txt(d.fechCli.meio, 60) : "", fechContato: d.fechCli && d.fechCli.contato ? txt(d.fechCli.contato, 80) : "",
        empresa: (d.comodato && d.comodato.ativo) || String(d.omieEmpresa || "").toLowerCase() === "angela" ? "Angela" : "Belfer",
        omie: fat && fat.status === "enviado" ? { status: "enviado", quando: fat.quandoTxt || "", por: fat.por || "", pedido: txt(om.pedidoNumero, 20), os: txt(om.osNumero, 20) } : osOmieDesc(d) || { status: fat ? "plano" : "pendente" }
      }
    });
  }
  try { await garantirMenuFinalizadas(env); } catch (e) { /* a tela continua abrindo pelo link */ }
  const { results } = await env.DB.prepare("SELECT id, num, dados FROM ordens_servico WHERE stage = 7").all();
  const itens = [];
  for (const r of results || []) {
    let d; try { d = JSON.parse(r.dados || "{}"); } catch (e) { continue; }
    d.stage = 7;
    if (!osFechadaCli(d)) continue;
    const f = d.fech || {}, fat = d.faturamento || null, om = (fat && fat.omie) || {};
    const fechEm = d.fechCli && d.fechCli.quando ? Number(d.fechCli.quando) : null;
    itens.push({
      id: r.id, num: r.num, cliente: d.cliente || "", cidade: d.cidade || "", tipo: d.tipo || "pedido", sub: d.sub || "",
      servico: d.servico || "", equipe: d.tecnico || "", finDate: d.finDate || "",
      fechEm, fechPor: d.fechCli && d.fechCli.por ? String(d.fechCli.por) : "", legado: !d.fechCli,
      fechMeio: d.fechCli && d.fechCli.meio ? txt(d.fechCli.meio, 60) : "", fechContato: d.fechCli && d.fechCli.contato ? txt(d.fechCli.contato, 80) : "",
      bonif: osBonificada(d) ? { motivo: txt(d.bonif.motivo, 400), por: (d.bonif.aprov || []).map((a) => txt(a.nome, 80)) } : null,
      valor: faturamentoPrevio(d).total,
      cobertura: f.cobertura ? f.cobertura.tipo || "contrato" : "",
      empresa: (d.comodato && d.comodato.ativo) || String(d.omieEmpresa || "").toLowerCase() === "angela" ? "Angela" : "Belfer",
      omie: fat && fat.status === "enviado"
        ? { status: "enviado", quando: fat.quandoTxt || "", por: fat.por || "", modo: fat.modo || "", pedido: txt(om.pedidoNumero, 20), os: txt(om.osNumero, 20) }
        : osOmieDesc(d) || { status: fat ? "plano" : "pendente" }
    });
  }
  itens.sort((a, b) => ((b.fechEm || 0) - (a.fechEm || 0)) || String(b.finDate).localeCompare(String(a.finDate)) || String(b.num).localeCompare(String(a.num)));
  return json({ itens, desde: FECH_CLI_DESDE });
}
async function historicoOs(env, url) {
  try { await garantirMenuHistorico(env); } catch { /* o atalho do quadro continua valendo */ }
  const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
  const de = String(url.searchParams.get("de") || "");
  const ate = String(url.searchParams.get("ate") || "");
  const id = String(url.searchParams.get("id") || "");
  const pagina = Math.max(1, parseInt(url.searchParams.get("pagina") || "1", 10) || 1);
  const por = Math.min(50, Math.max(10, parseInt(url.searchParams.get("por") || "20", 10) || 20));
  const sit = String(url.searchParams.get("situacao") || "");
  const situacao = sit === "excluidas" || sit === "todas" ? sit : "finalizadas";
  if (id) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "Identificador inválido" }, 400);
    const row = await env.DB.prepare("SELECT id, num, stage, dados, atualizado_em FROM ordens_servico WHERE id = ?").bind(id).first();
    if (!row || Number(row.stage) < 7) return json({ erro: "OS finalizada não encontrada." }, 404);
    let d = {};
    try { d = JSON.parse(row.dados || "{}"); } catch { d = {}; }
    return json({
      os: detalheHistorico(d, row),
      // Card completo para PDF (via do cliente + nossa via) no Histórico / Finalizadas
      card: Object.assign({}, d, { id: row.id, num: row.num, stage: Number(row.stage) || 7 }),
    });
  }
  const todos = [];
  // OS excluídas: a OS some do banco, mas a auditoria guarda o número, quem excluiu e quando
  if (situacao !== "finalizadas") {
    const { results: ex } = await env.DB.prepare("SELECT quando, email, doc_id, num FROM auditoria WHERE colecao = 'os' AND acao = 'OS excluída' ORDER BY quando DESC LIMIT 2000").all();
    const nomes = new Map();
    try {
      const { results: us } = await env.DB.prepare("SELECT login, nome FROM usuarios").all();
      for (const u of us || []) nomes.set(String(u.login || ""), String(u.nome || ""));
    } catch { /* sem nome: mostra o login */ }
    for (const a of ex || []) {
      const dia = diaOs(a.quando);
      if (de && dia && dia < de) continue;
      if (ate && dia && dia > ate) continue;
      const quem = nomes.get(String(a.email || "")) || String(a.email || "");
      const item = { id: "exc-" + String(a.doc_id || "") + "-" + String(a.quando || ""), num: String(a.num || ""), cliente: "", cidade: "", servico: "", tecnico: "", tipo: "", sub: "", agenda: "", finDate: "", executou: "", quando: Number(a.quando) || 0, excluida: true, excluidoPor: txt(quem, 120) };
      if (q && ![item.num, item.excluidoPor, "excluída excluida"].join(" ").toLowerCase().includes(q)) continue;
      todos.push(item);
    }
  }
  const { results } = situacao === "excluidas" ? { results: [] } : await env.DB.prepare("SELECT id, num, stage, dados, atualizado_em FROM ordens_servico WHERE stage >= 7 ORDER BY atualizado_em DESC LIMIT 2000").all();
  for (const row of results || []) {
    let d = {};
    try { d = JSON.parse(row.dados || "{}"); } catch { continue; }
    const dia = diaOs(row.atualizado_em);
    if (de && dia && dia < de) continue;
    if (ate && dia && dia > ate) continue;
    const item = resumoHistorico(d, row);
    if (q) {
      const blob = [item.num, item.cliente, item.cidade, item.servico, item.tecnico, item.tipo, item.sub].join(" ").toLowerCase();
      if (!blob.includes(q)) continue;
    }
    todos.push(item);
  }
  if (situacao === "todas") todos.sort((a, b) => (b.quando || 0) - (a.quando || 0));
  const total = todos.length;
  const totPag = Math.max(1, Math.ceil(total / por) || 1);
  const pag = Math.min(pagina, totPag);
  const ini = (pag - 1) * por;
  return json({ itens: todos.slice(ini, ini + por), total, pagina: pag, por });
}
async function rotaDocs(request, env, url, usuario) {
  const email = typeof usuario === "string" ? usuario : usuario && usuario.login;
  if (url.pathname === "/api/os/historico" && request.method === "GET") {
    try { return await historicoOs(env, url); }
    catch { return json({ erro: "Falha no banco de dados" }, 500); }
  }
  if (url.pathname === "/api/os/bonificar" && request.method === "POST") {
    try { return await osBonificarRota(request, env, usuario); }
    catch (e) { return json({ erro: "Falha na bonificação. Tente de novo." }, 500); }
  }
  if (url.pathname === "/api/os/fotos" && request.method === "POST") {
    try { return await osIncluirFotos(request, env, usuario); }
    catch (e) { return json({ erro: "Falha ao incluir a foto. Tente de novo." }, 500); }
  }
  if (url.pathname === "/api/os/finalizadas" || url.pathname === "/api/os/finalizadas/voltar" || url.pathname === "/api/os/finalizadas/faturamento") {
    try { return await osFinalizadasRota(request, env, url, usuario); }
    catch (e) { return json({ erro: "Falha nas OS finalizadas. Tente de novo." }, 500); }
  }
  const m = url.pathname.match(/^\/api\/(os|tickets)(?:\/([^/]+))?$/);
  if (!m) return null;
  const [, col, id] = m;
  try {
    if (!id && request.method === "GET") {
      const desde = parseInt(url.searchParams.get("desde") || "0", 10) || 0;
      const agora = Date.now();
      return json({ docs: await listarDocs(env, col, desde ? desde - 2e3 : 0), agora });
    }
    if (id && request.method === "DELETE" && col === "os") {
      if (usuario && typeof usuario === "object" && !podeUsar(usuario, "at-os") && !ehAdmin(usuario)) {
        return json({ erro: "Seu acesso \xE9 s\xF3 consulta nesta \xE1rea." }, 403);
      }
      return await excluirOsDoc(env, id, email);
    }
    if (id && request.method === "DELETE" && col === "tickets") {
      if (usuario && typeof usuario === "object" && !podeUsar(usuario, "tickets") && !ehAdmin(usuario)) {
        return json({ erro: "Seu acesso \xE9 s\xF3 consulta nesta \xE1rea." }, 403);
      }
      return await excluirTicketDoc(env, id, email, typeof usuario === "object" ? usuario : null);
    }
    if (id && request.method === "PUT") {
      if (usuario && typeof usuario === "object" && !ehAdmin(usuario)) {
        const okOs = col === "os" && (podeUsar(usuario, "at-os") || podeUsar(usuario, "at-agenda"));
        const okTk = col === "tickets" && podeUsar(usuario, "tickets");
        if (!okOs && !okTk) {
          return json({ erro: "Seu acesso \xE9 s\xF3 consulta nesta \xE1rea. Pe\xE7a libera\xE7\xE3o de uso ao administrador." }, 403);
        }
      }
      return await salvarDoc(env, request, col, id, email, typeof usuario === "object" ? usuario : null);
    }
    return json({ erro: "M\xE9todo n\xE3o permitido" }, 405);
  } catch (e) {
    return json({ erro: "Falha no banco de dados" }, 500);
  }
}

async function excluirOsDoc(env, id, email) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "Identificador inválido" }, 400);
  const row = await env.DB.prepare("SELECT num, stage, dados FROM ordens_servico WHERE id = ?").bind(id).first();
  if (!row) return json({ erro: "OS não encontrada." }, 404);
  if (Number(row.stage) >= 7) return json({ erro: "OS finalizada não pode ser excluída." }, 409);
  const agora = Date.now();
  let d = {};
  try { d = JSON.parse(row.dados || "{}"); } catch { d = {}; }
  const ops = [
    env.DB.prepare("DELETE FROM ordens_servico WHERE id = ?").bind(id),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, email, "os", id, row.num, "OS excluída")
  ];
  try { ops.push(...(await crmDesfazerVendaDaOS(env, id, row.num, d, email, agora))); } catch (e) { /* a OS é excluída mesmo assim */ }
  await env.DB.batch(ops);
  return json({ ok: true });
}
/* Excluir oportunidade (só administrador): apaga a oportunidade e as comissões dela.
 * O orçamento e o lead ligados continuam existindo, só perdem o vínculo; a OS (se houver) não é mexida. */
async function crmExcluir(env, id, u) {
  if (!/^[A-Za-z0-9_-]{2,60}$/.test(String(id))) return json({ erro: "Identificador inválido" }, 400);
  const atual = await env.DB.prepare("SELECT cod, dados FROM crm_oportunidades WHERE id = ?").bind(id).first();
  if (!atual) return json({ erro: "Oportunidade não encontrada." }, 404);
  let d = {};
  try { d = JSON.parse(atual.dados || "{}"); } catch { d = {}; }
  const agora = Date.now();
  const osTxt = d.osInstalacao && d.osInstalacao.num ? " · a OS " + d.osInstalacao.num + " continua no Quadro de OS" : "";
  const ops = [
    env.DB.prepare("DELETE FROM crm_comissoes WHERE op_id = ?").bind(id),
    env.DB.prepare("UPDATE orcamentos SET op_id = NULL, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE op_id = ?").bind(agora, u.login, id),
    env.DB.prepare("DELETE FROM crm_oportunidades WHERE id = ?").bind(id),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "crm", id, atual.cod, ("Oportunidade excluída" + (d.cliente ? " (" + String(d.cliente).slice(0, 80) + ")" : "") + " · comissões removidas" + osTxt).slice(0, 300))
  ];
  try { await env.DB.prepare("SELECT 1 FROM leads LIMIT 1").first(); ops.splice(2, 0, env.DB.prepare("UPDATE leads SET op_id = NULL WHERE op_id = ?").bind(id)); } catch (e) { /* sem tabela de leads */ }
  await env.DB.batch(ops);
  return json({ ok: true });
}
/* Comissão só entra quando a OS principal da venda é finalizada (mês da finalização).
 * op.comLib = { data: "AAAA-MM-DD", os: "00012" } marca a liberação; crm_comissoes recebe as linhas nessa hora. */
function crmLiberarOps(env, opId, op, dataIso, osNum, quem, agora) {
  op.comLib = { data: dataIso, os: String(osNum || "") };
  if (!Array.isArray(op.hist)) op.hist = [];
  op.hist.push({ data: crmHoje(), tipo: "sis", autor: "Sistema", texto: "Comissão liberada: OS " + osNum + " finalizada em " + dataIso.split("-").reverse().join("/") + (quem ? " por " + quem : "") + "." });
  const c = crmCalcComissao(op, op.comRegras || CRM_REGRAS_PADRAO_SEGURO());
  const ops = [env.DB.prepare("DELETE FROM crm_comissoes WHERE op_id = ?").bind(opId)];
  for (const p of c.pessoas) ops.push(env.DB.prepare("INSERT OR REPLACE INTO crm_comissoes (op_id, pessoa, papel, base, venda, equipe, total, regras, fechado_em, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(opId, p.nome || "", p.papel, c.base, p.venda, p.equipe, p.total, JSON.stringify({ regras: op.comRegras, recorrente: c.rec, contrato: c.contrato, unica: c.unica, parcelas: c.parcelas, inicio: c.inicio, implVenda: p.implVenda, implEquipe: p.implEquipe }), dataIso, agora));
  return ops;
}
function CRM_REGRAS_PADRAO_SEGURO() {
  return { execucao: { venda: 0, equipe: 0 }, recorrente: { implantacao: false, inicio: 0 }, contratos: CRM_CONTRATOS_PADRAO, pesos: { auxiliar: 0, apoio: 0 } };
}
async function crmLiberarDaOS(env, os, email) {
  const opId = os && os.crm && os.crm.id ? String(os.crm.id) : "";
  if (!opId) return;
  const atual = await env.DB.prepare("SELECT versao, dados FROM crm_oportunidades WHERE id = ?").bind(opId).first();
  if (!atual) return;
  const op = JSON.parse(atual.dados || "{}");
  if (!(op.res && op.res.st === "ganho") || op.comLib || !op.osInstalacao || String(op.osInstalacao.id || "") !== String(os.id)) return;
  let quem = String(email || "");
  try { const u = await env.DB.prepare("SELECT nome FROM usuarios WHERE login = ?").bind(quem).first(); if (u && u.nome) quem = String(u.nome); } catch (e) {}
  const agora = Date.now();
  const ops = crmLiberarOps(env, opId, op, /^\d{4}-\d{2}-\d{2}$/.test(String(os.finDate || "")) ? String(os.finDate) : isoDia(agora), os.num, quem, agora);
  ops.unshift(env.DB.prepare("UPDATE crm_oportunidades SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(op), agora, String(email || ""), opId, atual.versao));
  await env.DB.batch(ops);
}
/* Ao abrir o CRM: libera a comissão das vendas cuja OS já foi finalizada (inclusive antes desta regra)
 * e, uma vez por início do servidor, apaga as comissões gravadas no fechamento de vendas cuja OS ainda não terminou. */
var CRM_LIMPOU_COMISSOES = false;
async function crmRevisarComissoes(env) {
  const { results } = await env.DB.prepare("SELECT id, versao, dados FROM crm_oportunidades").all();
  const pend = [];
  for (const r of results || []) {
    let op;
    try { op = JSON.parse(r.dados || "{}"); } catch { continue; }
    if (op && op.res && op.res.st === "ganho" && !op.comLib && op.osInstalacao && op.osInstalacao.id) pend.push({ r, op });
  }
  const limpar = [];
  for (const { r, op } of pend) {
    const os = await env.DB.prepare("SELECT num, stage, dados, atualizado_em FROM ordens_servico WHERE id = ?").bind(String(op.osInstalacao.id)).first();
    if (!os) continue; // OS excluída: tratada por crmRevisarOsExcluidas
    if (Number(os.stage) >= 7) {
      let od = {};
      try { od = JSON.parse(os.dados || "{}"); } catch { od = {}; }
      const data = /^\d{4}-\d{2}-\d{2}$/.test(String(od.finDate || "")) ? String(od.finDate) : isoDia(Number(os.atualizado_em) || Date.now());
      const agora = Date.now();
      const ops = crmLiberarOps(env, r.id, op, data, os.num, "", agora);
      ops.unshift(env.DB.prepare("UPDATE crm_oportunidades SET dados = ?, versao = versao + 1, atualizado_em = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(op), agora, r.id, r.versao));
      await env.DB.batch(ops);
    } else if (!CRM_LIMPOU_COMISSOES) limpar.push(env.DB.prepare("DELETE FROM crm_comissoes WHERE op_id = ?").bind(r.id));
  }
  if (limpar.length) await env.DB.batch(limpar);
  CRM_LIMPOU_COMISSOES = true;
}
/* Vendas cuja OS principal foi excluída antes desta regra existir: desfaz do mesmo jeito (uma vez por início do servidor). */
var CRM_REVISOU_EXCLUIDAS = false;
async function crmRevisarOsExcluidas(env) {
  const { results: exc } = await env.DB.prepare("SELECT doc_id, num, email, quando FROM auditoria WHERE colecao = 'os' AND acao = 'OS excluída'").all();
  if (!exc || !exc.length) return;
  const porId = new Map(exc.map((a) => [String(a.doc_id), a]));
  const { results: opsR } = await env.DB.prepare("SELECT id, dados FROM crm_oportunidades").all();
  for (const r of opsR || []) {
    let op;
    try { op = JSON.parse(r.dados || "{}"); } catch { continue; }
    const osId = op && op.res && op.res.st === "ganho" && op.osInstalacao ? String(op.osInstalacao.id || "") : "";
    const a = osId && porId.get(osId);
    if (!a) continue;
    const ainda = await env.DB.prepare("SELECT id FROM ordens_servico WHERE id = ?").bind(osId).first();
    if (ainda) continue;
    const ops = await crmDesfazerVendaDaOS(env, osId, String(a.num || op.osInstalacao.num || ""), { crm: { id: r.id } }, String(a.email || "sistema"), Date.now());
    if (ops.length) await env.DB.batch(ops);
  }
}
/* OS que veio de uma oportunidade do CRM: se for a OS principal da venda, a venda é desfeita
 * (oportunidade "Não fechado", comissões apagadas, orçamento volta a "salvo"); se for outra OS
 * da mesma venda (ex.: conectar monitoramento), só fica anotado no histórico da oportunidade. */
async function crmDesfazerVendaDaOS(env, osId, osNum, d, email, agora) {
  const opId = d && d.crm && d.crm.id ? String(d.crm.id) : "";
  if (!opId) return [];
  const atual = await env.DB.prepare("SELECT versao, cod, dados FROM crm_oportunidades WHERE id = ?").bind(opId).first();
  if (!atual) return [];
  const op = JSON.parse(atual.dados || "{}");
  let quem = String(email || "");
  try { const u = await env.DB.prepare("SELECT nome FROM usuarios WHERE login = ?").bind(quem).first(); if (u && u.nome) quem = String(u.nome); } catch (e) {}
  if (!Array.isArray(op.hist)) op.hist = [];
  const principal = op.osInstalacao && String(op.osInstalacao.id || "") === String(osId);
  const out = [];
  if (principal) {
    const texto = "OS " + osNum + " excluída por " + quem + " · venda desfeita: oportunidade marcada como Não fechado e comissões removidas.";
    op.res = { st: "perdido", motivo: "Outro", obs: "OS " + osNum + " excluída por " + quem + ".", concorrente: "", data: crmHoje(), retomar: "" };
    op.etapa = "final";
    delete op.osInstalacao;
    op.hist.push({ data: crmHoje(), tipo: "sis", autor: "Sistema", texto });
    out.push(env.DB.prepare("DELETE FROM crm_comissoes WHERE op_id = ?").bind(opId));
    out.push(env.DB.prepare("UPDATE orcamentos SET os_id = NULL, os_num = NULL, status = 'salvo', versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE os_id = ?").bind(agora, String(email || ""), osId));
    out.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, String(email || ""), "crm", opId, atual.cod, texto.slice(0, 300)));
  } else {
    op.hist.push({ data: crmHoje(), tipo: "sis", autor: "Sistema", texto: "OS " + osNum + " excluída por " + quem + " (a venda continua valendo)." });
  }
  out.push(env.DB.prepare("UPDATE crm_oportunidades SET etapa = ?, dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(op.etapa || "final", JSON.stringify(op), agora, String(email || ""), opId, atual.versao));
  return out;
}
async function excluirTicketDoc(env, id, email, usuario) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "Identificador inválido" }, 400);
  const row = await env.DB.prepare("SELECT num, status, dados FROM tickets WHERE id = ?").bind(id).first();
  if (!row) return json({ erro: "Ticket não encontrado." }, 404);
  const status = String(row.status || "");
  if (status === "resolvido" || status === "os") {
    return json({ erro: "Ticket resolvido ou com OS não pode ser excluído." }, 409);
  }
  let dados = {};
  try { dados = JSON.parse(row.dados || "{}"); } catch { dados = {}; }
  const porLogin = dados && dados.porLogin ? String(dados.porLogin) : "";
  const por = dados && dados.por ? String(dados.por) : "";
  const login = usuario && usuario.login ? String(usuario.login) : "";
  const nome = usuario && usuario.nome ? String(usuario.nome) : "";
  const ehDono = (porLogin && login && porLogin === login) || (por && nome && por.indexOf(nome) === 0);
  if (usuario && !ehAdmin(usuario) && !ehDono) {
    return json({ erro: "Só quem abriu o ticket pode excluí-lo." }, 403);
  }
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tickets WHERE id = ?").bind(id),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, email, "tickets", id, row.num, "Ticket excluído")
  ]);
  return json({ ok: true });
}
function podeChecklist(u) {
  return ehAdmin(u) || (u.permissoes || []).includes("at-os") || (u.permissoes || []).includes("at-agenda");
}
function idCurto(v, prefixo) {
  const s = String(v || "");
  return /^[A-Za-z0-9_-]{2,40}$/.test(s) ? s : (prefixo + Math.random().toString(36).slice(2, 10));
}
/* Item de modelo de checklist · v27
 * tipo: "check" (Sim / Não / Não se aplica), "foto" (fotoMin), "numero" (min, max, unidade),
 * "texto" ou "escolha" (opcoes). Extras: secao, dica, so: "monitorado", fotoSeNao (no "check").
 * Itens antigos (sem tipo) continuam como "check". */
var CK_TIPOS = ["check", "foto", "numero", "texto", "escolha"];
function limpaItemModelo(it, id) {
  it = it || {};
  const tipo = CK_TIPOS.includes(it.tipo) ? it.tipo : "check";
  const o = { id, rotulo: txt(it.rotulo, 200), obrigatorio: it.obrigatorio !== false, tipo };
  const secao = txt(it.secao, 60);
  if (secao) o.secao = secao;
  const dica = txt(it.dica, 200);
  if (dica) o.dica = dica;
  if (it.so === "monitorado") o.so = "monitorado";
  if (tipo === "check" && it.fotoSeNao) o.fotoSeNao = true;
  if (tipo === "foto") o.fotoMin = Math.min(20, Math.max(1, parseInt(it.fotoMin, 10) || 1));
  if (tipo === "numero") {
    const n = (v) => (v === null || v === undefined || String(v).trim() === "" ? null : Number(String(v).replace(",", ".")));
    const mn = n(it.min), mx = n(it.max);
    if (mn !== null && isFinite(mn)) o.min = mn;
    if (mx !== null && isFinite(mx)) o.max = mx;
    const un = txt(it.unidade, 12);
    if (un) o.unidade = un;
  }
  if (tipo === "escolha") {
    const ops = (Array.isArray(it.opcoes) ? it.opcoes : String(it.opcoes || "").split(/[;,\n]/)).map((x) => txt(x, 60)).filter(Boolean).slice(0, 12);
    if (ops.length >= 2) o.opcoes = ops;
    else o.tipo = "texto";
  }
  return o;
}
/* Modelo piloto "Instalação de CFTV" · criado uma vez só (marca na auditoria).
 * Se alguém apagar ou mudar o modelo depois, ele não volta sozinho. */
var CK_PILOTO_OK = false;
var CK_PILOTO_MARCA = "Modelo piloto criado: Instalação de CFTV";
async function criarPilotoCftv(env, agora) {
  const feito = await env.DB.prepare("SELECT 1 AS x FROM auditoria WHERE colecao = 'os' AND doc_id = 'checklists' AND acao = ? LIMIT 1").bind(CK_PILOTO_MARCA).first();
  if (feito) return;
  // subproblema "Instalação de CFTV" dentro de "Instalação" (se esse problema existir)
  const pai = await env.DB.prepare("SELECT id FROM sgo_problemas WHERE pai_id IS NULL AND (id = 'pb-instalacao' OR lower(nome) = 'instalação') ORDER BY (id = 'pb-instalacao') DESC LIMIT 1").first();
  let subs = [];
  if (pai) {
    const sub = await env.DB.prepare("SELECT id FROM sgo_problemas WHERE pai_id = ? AND lower(nome) = 'instalação de cftv' LIMIT 1").bind(pai.id).first();
    if (sub) subs = [sub.id];
    else {
      const n = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_problemas WHERE pai_id = ?").bind(pai.id).first();
      await env.DB.prepare("INSERT INTO sgo_problemas (id, nome, pai_id, ativo, ordem, atualizado_em) VALUES (?,?,?,1,?,?)").bind("sp-inst-cftv", "Instalação de CFTV", pai.id, Number(n && n.n) + 1, agora).run();
      subs = ["sp-inst-cftv"];
    }
  }
  const F = (id, secao, rotulo, extra) => Object.assign({ id, secao, rotulo, obrigatorio: true, tipo: "foto", fotoMin: 1 }, extra || {});
  const C = (id, secao, rotulo, extra) => Object.assign({ id, secao, rotulo, obrigatorio: true, tipo: "check" }, extra || {});
  const itens = [
    F("c01", "Chegada", "Fachada ou entrada do local", { dica: "Mostra que a equipe esteve no endereço." }),
    F("c02", "Instalação", "DVR/NVR instalado e organizado"),
    F("c03", "Instalação", "Etiqueta do DVR/NVR (modelo e nº de série)"),
    { id: "c04", secao: "Instalação", rotulo: "Nº de série do DVR/NVR", obrigatorio: true, tipo: "texto" },
    F("c05", "Instalação", "Câmeras instaladas", { dica: "Tire uma foto de cada câmera." }),
    F("c06", "Instalação", "Fonte ou nobreak"),
    F("c07", "Instalação", "Caixa de passagem com os conectores protegidos"),
    C("c08", "Instalação", "Cabos etiquetados", { fotoSeNao: true }),
    F("c09", "Testes", "Tela com todas as câmeras ao vivo"),
    F("c10", "Testes", "Gravação reproduzindo com data e hora certas"),
    { id: "c11", secao: "Testes", rotulo: "Dias de gravação estimados", obrigatorio: true, tipo: "numero", min: 7, unidade: "dias", dica: "Abaixo de 7 dias, explique na observação." },
    C("c12", "Testes", "Senha padrão do equipamento trocada", { dica: "Não escreva a senha aqui." }),
    C("c13", "Testes", "Acesso pelo celular configurado com o cliente"),
    C("c14", "Saída", "Funcionamento mostrado ao cliente"),
    C("c15", "Saída", "Local limpo e organizado"),
    F("c16", "Saída", "Serviço pronto")
  ].map((it) => limpaItemModelo(it, it.id));
  const ja = await env.DB.prepare("SELECT id FROM sgo_checklists WHERE id = ?").bind("ck-cftv-inst").first();
  if (!ja) {
    const n = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_checklists").first();
    await env.DB.prepare("INSERT INTO sgo_checklists (id, nome, ativo, ordem, itens, subproblema_ids, atualizado_em) VALUES (?,?,1,?,?,?,?)").bind("ck-cftv-inst", "Instalação de CFTV", Number(n && n.n) + 1, JSON.stringify(itens), JSON.stringify(subs), agora).run();
  }
  await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, "sistema", "os", "checklists", null, CK_PILOTO_MARCA).run();
}
/* Item do modelo -> item da OS (com as respostas vazias) */
function ckItemDaOs(it) {
  return Object.assign(limpaItemModelo(it, txt(it && it.id, 40) || ("i" + Math.random().toString(36).slice(2, 8))), { resultado: null, obs: "", valor: null, fotos: [] });
}
function instanciaChecklist(cat) {
  const itens = (Array.isArray(cat.itens) ? cat.itens : []).slice(0, 40).map(ckItemDaOs).filter((it) => it.rotulo);
  const nome = txt(cat.nome, 120);
  if (!nome || !itens.length) return null;
  return { id: "ck" + Math.random().toString(36).slice(2, 10), checklistId: String(cat.id), nome, status: "pendente", obs: "", itens };
}
async function garantirChecklists(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS sgo_checklists (id TEXT PRIMARY KEY, nome TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, ordem INTEGER NOT NULL DEFAULT 0, itens TEXT NOT NULL, atualizado_em BIGINT NOT NULL)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS sgo_problemas (id TEXT PRIMARY KEY, nome TEXT NOT NULL, pai_id TEXT, ativo INTEGER NOT NULL DEFAULT 1, ordem INTEGER NOT NULL DEFAULT 0, atualizado_em BIGINT NOT NULL)"
  ).run();
  try { await env.DB.prepare("ALTER TABLE sgo_checklists ADD COLUMN IF NOT EXISTS subproblema_ids TEXT").run(); } catch { /* coluna já existe */ }
  const n = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_checklists").first();
  const agora = Date.now();
  if (!n || Number(n.n) === 0) {
    const seeds = [
      { id: "ck-instalacao", nome: "Instalação", ordem: 1, itens: [
        { id: "i1", rotulo: "Alimentação e fixação conferidas", obrigatorio: true },
        { id: "i2", rotulo: "Comunicação testada com a central", obrigatorio: true },
        { id: "i3", rotulo: "Cliente orientado sobre o uso", obrigatorio: true },
        { id: "i4", rotulo: "Local limpo ao finalizar", obrigatorio: true }
      ] },
      { id: "ck-manutencao", nome: "Manutenção", ordem: 2, itens: [
        { id: "m1", rotulo: "Falha reproduzida ou confirmada com o cliente", obrigatorio: true },
        { id: "m2", rotulo: "Causa identificada", obrigatorio: true },
        { id: "m3", rotulo: "Teste final feito com o cliente", obrigatorio: true },
        { id: "m4", rotulo: "Peça ou equipamento substituído", obrigatorio: false }
      ] },
      { id: "ck-visita", nome: "Visita técnica (orçamento)", ordem: 3, itens: [
        { id: "v1", rotulo: "Local e pontos de instalação vistoriados", obrigatorio: true },
        { id: "v2", rotulo: "Necessidade do cliente registrada no orçamento", obrigatorio: true },
        { id: "v3", rotulo: "Cliente ciente do próximo passo", obrigatorio: true }
      ] }
    ];
    for (const s of seeds) {
      await env.DB.prepare("INSERT INTO sgo_checklists (id, nome, ativo, ordem, itens, subproblema_ids, atualizado_em) VALUES (?,?,1,?,?,?,?)").bind(s.id, s.nome, s.ordem, JSON.stringify(s.itens), "[]", agora).run();
    }
  }
  const np = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_problemas").first();
  if (!np || Number(np.n) === 0) {
    const pais = [
      { id: "pb-instalacao", nome: "Instalação", ordem: 1 },
      { id: "pb-manutencao", nome: "Manutenção", ordem: 2 },
      { id: "pb-visita", nome: "Visita técnica", ordem: 3 }
    ];
    for (const p of pais) {
      await env.DB.prepare("INSERT INTO sgo_problemas (id, nome, pai_id, ativo, ordem, atualizado_em) VALUES (?,?,NULL,1,?,?)").bind(p.id, p.nome, p.ordem, agora).run();
    }
    await env.DB.prepare("INSERT INTO sgo_problemas (id, nome, pai_id, ativo, ordem, atualizado_em) VALUES (?,?,?,1,?,?)").bind("sp-cerca", "Manutenção de cerca", "pb-manutencao", 1, agora).run();
    await env.DB.prepare("UPDATE sgo_checklists SET subproblema_ids = ? WHERE id = ? AND (subproblema_ids IS NULL OR subproblema_ids = '' OR subproblema_ids = '[]')").bind(JSON.stringify(["sp-cerca"]), "ck-manutencao").run();
  }
  if (!CK_PILOTO_OK) {
    try { await criarPilotoCftv(env, agora); CK_PILOTO_OK = true; } catch { /* tenta de novo na próxima carga */ }
  }
  try {
    const ja = await env.DB.prepare("SELECT id FROM menu_itens WHERE id = ?").bind("at-check").first();
    if (!ja) {
      const base = await env.DB.prepare("SELECT grupo, ordem, pai FROM menu_itens WHERE id = ?").bind("at-os").first();
      if (base) {
        await env.DB.prepare("INSERT INTO menu_itens (id, grupo, titulo, ordem, pai, destino, url, ativo) VALUES (?,?,?,?,?,?,?,1)").bind("at-check", base.grupo, "Checklists", Number(base.ordem || 0) + 1, base.pai || null, "novo", "/assistencia/checklists").run();
        await env.DB.prepare("INSERT INTO usuario_permissoes (usuario_id, item_id) SELECT usuario_id, 'at-check' FROM usuario_permissoes p WHERE p.item_id = 'at-os' AND NOT EXISTS (SELECT 1 FROM usuario_permissoes x WHERE x.usuario_id = p.usuario_id AND x.item_id = 'at-check')").run();
      }
    }
  } catch { /* menu segue pelo atalho da OS se a tabela tiver outro formato */ }
}
function modeloChecklist(r) {
  let itens = [];
  let subs = [];
  try { itens = JSON.parse(r.itens); } catch { itens = []; }
  try { subs = JSON.parse(r.subproblema_ids || "[]"); } catch { subs = []; }
  return {
    id: r.id,
    nome: r.nome,
    ativo: Number(r.ativo) !== 0,
    ordem: Number(r.ordem) || 0,
    subproblemaIds: (Array.isArray(subs) ? subs : []).map((id) => String(id)),
    itens: (Array.isArray(itens) ? itens : []).map((it) => limpaItemModelo(it, String(it && it.id || ""))).filter((it) => it.rotulo)
  };
}
async function listarModelosChecklist(env, soAtivos) {
  const { results } = await env.DB.prepare("SELECT id, nome, ativo, ordem, itens, subproblema_ids FROM sgo_checklists ORDER BY ordem, nome").all();
  return (results || []).map(modeloChecklist).filter((c) => !soAtivos || c.ativo);
}
async function listarProblemas(env) {
  const { results } = await env.DB.prepare("SELECT id, nome, pai_id, ativo, ordem FROM sgo_problemas ORDER BY ordem, nome").all();
  const pais = (results || []).filter((r) => !r.pai_id).map((r) => ({
    id: r.id, nome: r.nome, ativo: Number(r.ativo) !== 0, ordem: Number(r.ordem) || 0,
    subs: (results || []).filter((s) => s.pai_id === r.id).map((s) => ({ id: s.id, nome: s.nome, ativo: Number(s.ativo) !== 0, ordem: Number(s.ordem) || 0 }))
  }));
  return pais;
}
async function catalogoNoAcao(env, a) {
  await garantirChecklists(env);
  if (a.dados.subproblemaId) {
    const sub = await env.DB.prepare("SELECT s.id, s.nome, s.ativo, p.nome AS problema FROM sgo_problemas s LEFT JOIN sgo_problemas p ON p.id = s.pai_id WHERE s.id = ? AND s.pai_id IS NOT NULL").bind(String(a.dados.subproblemaId)).first();
    if (!sub || Number(sub.ativo) === 0) return "Subproblema não encontrado.";
    const cats = await listarModelosChecklist(env, true);
    a.dados.subproblema = { id: sub.id, nome: sub.nome, problema: sub.problema || "" };
    a.dados.catalogos = cats.filter((c) => (c.subproblemaIds || []).includes(String(sub.id)));
    return null;
  }
  const row = await env.DB.prepare("SELECT id, nome, ativo, ordem, itens, subproblema_ids FROM sgo_checklists WHERE id = ?").bind(String(a.dados.anexar || "")).first();
  if (!row || Number(row.ativo) === 0) return "Checklist não encontrado.";
  a.dados.catalogo = modeloChecklist(row);
  return null;
}
async function rotaChecklists(request, env, u) {
  if (!podeChecklist(u)) return json({ erro: "Sem permissão para checklists." }, 403);
  await garantirChecklists(env);
  if (request.method === "GET") return json({ problemas: await listarProblemas(env), checklists: await listarModelosChecklist(env, false) });
  if (request.method === "POST") return await salvarChecklistConfig(request, env, u);
  if (request.method !== "PUT") return json({ erro: "Método não permitido" }, 405);
  let d;
  try { d = await lerJson(request, 2e5); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const lista = Array.isArray(d.checklists) ? d.checklists.slice(0, 40) : null;
  if (!lista) return json({ erro: "Envie a lista de checklists." }, 400);
  const agora = Date.now();
  const prontos = [];
  for (const c of lista) {
    const nome = txt(c && c.nome, 120);
    if (!nome) return json({ erro: "Todo checklist precisa de um nome." }, 400);
    const itens = (Array.isArray(c.itens) ? c.itens : []).slice(0, 40).map((it) => limpaItemModelo(it, /^[A-Za-z0-9_-]{1,40}$/.test(String(it && it.id || "")) ? String(it.id) : ("i" + Math.random().toString(36).slice(2, 10)))).filter((it) => it.rotulo);
    if (!itens.length) return json({ erro: "O checklist “" + nome + "” precisa de ao menos um item." }, 400);
    const id = /^[A-Za-z0-9_-]{2,40}$/.test(String(c.id || "")) ? String(c.id) : ("ck" + Math.random().toString(36).slice(2, 10));
    const subproblemaIds = (Array.isArray(c.subproblemaIds) ? c.subproblemaIds : []).map((id) => String(id)).filter((id) => /^[A-Za-z0-9_-]{2,40}$/.test(id)).slice(0, 40);
    prontos.push({ id, nome, ativo: c.ativo === false ? 0 : 1, ordem: prontos.length + 1, itens, subproblemaIds });
  }
  const ids = new Set();
  const ops = [env.DB.prepare("DELETE FROM sgo_checklists")];
  for (const c of prontos) {
    if (ids.has(c.id)) return json({ erro: "Há dois checklists com o mesmo identificador." }, 400);
    ids.add(c.id);
    ops.push(env.DB.prepare("INSERT INTO sgo_checklists (id, nome, ativo, ordem, itens, subproblema_ids, atualizado_em) VALUES (?,?,?,?,?,?,?)").bind(c.id, c.nome, c.ativo, c.ordem, JSON.stringify(c.itens), JSON.stringify(c.subproblemaIds || []), agora));
  }
  ops.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", "checklists", null, "Modelos de checklist atualizados (" + prontos.length + ")"));
  await env.DB.batch(ops);
  return json({ ok: true, problemas: await listarProblemas(env), checklists: await listarModelosChecklist(env, false) });
}
async function salvarChecklistConfig(request, env, u) {
  let d;
  try { d = await lerJson(request, 2e5); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const acao = String(d.acao || "");
  const agora = Date.now();
  if (acao === "problema" || acao === "subproblema") {
    const nome = txt(d.nome, 120);
    if (!nome) return json({ erro: "Informe o nome." }, 400);
    const id = idCurto(d.id, acao === "problema" ? "pb" : "sp");
    let pai = null;
    if (acao === "subproblema") {
      pai = String(d.problemaId || "");
      const p = await env.DB.prepare("SELECT id FROM sgo_problemas WHERE id = ? AND pai_id IS NULL").bind(pai).first();
      if (!p) return json({ erro: "Escolha o problema antes do subproblema." }, 400);
    }
    const ja = await env.DB.prepare("SELECT id FROM sgo_problemas WHERE id = ?").bind(id).first();
    if (ja) await env.DB.prepare("UPDATE sgo_problemas SET nome = ?, pai_id = ?, atualizado_em = ? WHERE id = ?").bind(nome, pai, agora, id).run();
    else {
      const n = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_problemas WHERE pai_id IS NOT DISTINCT FROM ?").bind(pai).first();
      await env.DB.prepare("INSERT INTO sgo_problemas (id, nome, pai_id, ativo, ordem, atualizado_em) VALUES (?,?,?,1,?,?)").bind(id, nome, pai, Number(n && n.n) + 1, agora).run();
    }
  } else if (acao === "ativo") {
    const id = String(d.id || "");
    const ativo = d.ativo === false ? 0 : 1;
    if (d.tipo === "checklist") await env.DB.prepare("UPDATE sgo_checklists SET ativo = ?, atualizado_em = ? WHERE id = ?").bind(ativo, agora, id).run();
    else await env.DB.prepare("UPDATE sgo_problemas SET ativo = ?, atualizado_em = ? WHERE id = ?").bind(ativo, agora, id).run();
  } else if (acao === "checklist") {
    const nome = txt(d.nome, 120);
    if (!nome) return json({ erro: "Todo checklist precisa de um nome." }, 400);
    const itens = (Array.isArray(d.itens) ? d.itens : []).slice(0, 40).map((it) => limpaItemModelo(it, idCurto(it && it.id, "i").slice(0, 40))).filter((it) => it.rotulo);
    if (!itens.length) return json({ erro: "O checklist precisa de ao menos um item." }, 400);
    const subproblemaIds = (Array.isArray(d.subproblemaIds) ? d.subproblemaIds : []).map((id) => String(id)).filter((id) => /^[A-Za-z0-9_-]{2,40}$/.test(id)).slice(0, 40);
    if (!subproblemaIds.length) return json({ erro: "Vincule o checklist a um subproblema." }, 400);
    const id = idCurto(d.id, "ck");
    const ja = await env.DB.prepare("SELECT id FROM sgo_checklists WHERE id = ?").bind(id).first();
    if (ja) await env.DB.prepare("UPDATE sgo_checklists SET nome = ?, ativo = ?, itens = ?, subproblema_ids = ?, atualizado_em = ? WHERE id = ?").bind(nome, d.ativo === false ? 0 : 1, JSON.stringify(itens), JSON.stringify(subproblemaIds), agora, id).run();
    else {
      const n = await env.DB.prepare("SELECT COUNT(*)::int AS n FROM sgo_checklists").first();
      await env.DB.prepare("INSERT INTO sgo_checklists (id, nome, ativo, ordem, itens, subproblema_ids, atualizado_em) VALUES (?,?,?,?,?,?,?)").bind(id, nome, 1, Number(n && n.n) + 1, JSON.stringify(itens), JSON.stringify(subproblemaIds), agora).run();
    }
  } else return json({ erro: "Ação desconhecida." }, 400);
  await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", "checklists", null, "Configuração de checklist: " + acao).run();
  return json({ ok: true, problemas: await listarProblemas(env), checklists: await listarModelosChecklist(env, false) });
}

// public/tecnico/regras.js
var LAST = 7;
var pad = (n) => (n < 10 ? "0" : "") + n;
function rotulo(ms) {
  const d = new Date(ms - 3 * 3600 * 1e3);
  return pad(d.getUTCDate()) + "/" + pad(d.getUTCMonth() + 1) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
}
function isoDia(ms) {
  return new Date(ms - 3 * 3600 * 1e3).toISOString().slice(0, 10);
}
function addDiasIso(iso, n) {
  const p = String(iso || "").split("-").map(Number);
  if (p.length !== 3 || !p[0]) return iso;
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + Number(n || 0)));
  return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
}
function dmIso(iso) {
  const p = String(iso || "").split("-");
  return p.length === 3 ? p[2] + "/" + p[1] : String(iso || "");
}
var it = (qtd, nome, st, prev) => ({ qtd, nome, st, prev: prev || "" });
var h = (quando, quem, acao) => ({ quando, quem, acao });
function dur(a, b, pausaMs) {
  const m = Math.max(0, Math.round((b - a - (Number(pausaMs) || 0)) / 6e4));
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + pad(m % 60) + " min";
}
function limpaGps(g) {
  if (!g || typeof g !== "object") return null;
  const lat = Number(g.lat), lng = Number(g.lng), prec = Number(g.prec);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, prec: isFinite(prec) ? Math.round(prec) : null };
}
var txt = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
function mover(card, to, quando, quem, acao, extra, opts) {
  const from = card.stage;
  const upd = Object.assign({}, card, { stage: to, pending: null }, extra || {});
  if (to !== 6 && card.teste && !(extra && "teste" in extra)) {
    upd.testeFeito = Object.assign({}, card.teste, { saiu: isoDia(Date.now()) });
    upd.teste = null;
  }
  if (to < 4 && from >= 4) {
    upd.agenda = "A reagendar";
    upd.agDate = null;
    upd.hora = null;
  }
  if (to < 4 && from >= 4 && !(opts && opts.keepEquipe)) {
    upd.tecnico = null;
    upd.tecnicoId = null;
    upd.auxiliar = null;
  }
  let hist = card.hist || [];
  if (to < 5 && from >= 5) {
    upd.itens = (upd.itens || []).map((i) => i.st === "campo" ? it(i.qtd, i.nome, "separado") : i);
    hist = hist.concat([h(quando, quem, "Material devolvido do estoque da " + (card.tecnico || "equipe") + " para o estoque")]);
  }
  if (from === 1 && to !== 1) {
    upd.fromCompras = false;
    upd.fromTecnico = false;
  }
  if (to !== 4 && !(extra && "envio" in extra)) upd.envio = null;
  // Retorno para Agendado com equipe + material: recria envio para a OS voltar no app do técnico.
  if (
    to === 4 &&
    from > 4 &&
    upd.tecnicoId &&
    (upd.itens || []).length &&
    !(extra && "envio" in extra) &&
    !upd.envio
  ) {
    upd.envio = {
      equipe: upd.tecnico,
      tecnicoId: upd.tecnicoId,
      quando: quando,
      troca: "",
      div: null,
    };
  }
  if (to < 5) {
    if (card.ci) upd.visitas = (card.visitas || []).concat([{ ci: card.ci, co: card.co || null, fim: Date.now(), pausaMs: pausaTotalMs(card, Date.now()) }]);
    upd.ci = null;
    upd.co = null;
    upd.pausaMs = 0;
  }
  if (to === LAST) upd.finDate = isoDia(Date.now());
  upd.hist = hist.concat([h(quando, quem, acao)]);
  return upd;
}
/* Regra única do checklist (igual em sgo/app-tecnico/tecnico/regras.js e src/sgo/telas/os/logica.js) */
function ckAplica(it, c) {
  return !(it && it.so === "monitorado" && !(c && ((c.moni && c.moni.conta) || c.tipo === "monit")));
}
function ckNum(v) {
  const n = parseFloat(String(v == null ? "" : v).replace(",", "."));
  return isFinite(n) ? n : null;
}
function ckItemOk(it, c) {
  if (!it || it.obrigatorio === false || !ckAplica(it, c)) return true;
  const tipo = it.tipo || "check", obs = String(it.obs || "").trim(), nf = Array.isArray(it.fotos) ? it.fotos.length : 0;
  if (tipo === "foto") return nf >= Math.max(1, Number(it.fotoMin) || 1);
  if (tipo === "texto" || tipo === "escolha") return String(it.valor == null ? "" : it.valor).trim() !== "";
  if (tipo === "numero") {
    const n = ckNum(it.valor);
    if (n === null) return false;
    const fora = (typeof it.min === "number" && n < it.min) || (typeof it.max === "number" && n > it.max);
    return !fora || !!obs;
  }
  if (it.resultado === "ok") return true;
  if (it.resultado === "na") return !!obs;
  if (it.resultado === "nok") return !it.fotoSeNao || (!!obs && nf > 0);
  return false;
}
function checksAbertos(c) {
  const lista = c && Array.isArray(c.checks) ? c.checks : [];
  const nomes = [];
  for (const ch of lista) {
    const itens = Array.isArray(ch.itens) ? ch.itens : [];
    const falta = itens.some((i) => !ckItemOk(i, c));
    const semObs = !String(ch.obs || "").trim();
    if (falta || semObs) nomes.push(String(ch.nome || "checklist") + (falta ? "" : " (observação)"));
  }
  return nomes;
}
/* Pausa da OS: o tempo parado depois do check-in não conta como tempo no cliente.
   card.pausaMs = soma das pausas já encerradas na ida atual; card.pausa.em = início da pausa em aberto.
   Cada ida arquivada em card.visitas guarda o próprio pausaMs. Igual em src/sgo/telas/os/logica.js. */
function pausaTrechoMs(c, agora) {
  if (!c || !c.pausa || !c.ci) return 0;
  const ini = Math.max(Number(c.pausa.em) || 0, Number(c.ci) || 0);
  const fim = Math.min(agora, Number(c.co) || agora);
  return ini > 0 && fim > ini ? fim - ini : 0;
}
function pausaTotalMs(c, agora) {
  return Math.max(0, Number(c && c.pausaMs) || 0) + pausaTrechoMs(c, agora);
}
function pausaDurTxt(ms) {
  const min = Math.round(ms / 6e4);
  return min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + String(min % 60).padStart(2, "0") + " min" : "");
}
/* minutos de uma ida (ci → co/fim) sem o tempo pausado */
function idaMin(v) {
  const f = v && (v.co || v.fim);
  if (!f || !(f > v.ci)) return 0;
  return Math.max(0, f - v.ci - (Number(v.pausaMs) || 0)) / 6e4;
}
var ACOES = {
  pausar(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS não está em execução com você." };
    if (c.co) return { erro: "O check-out desta OS já foi feito." };
    if (c.pausa) return { erro: "Esta OS já está pausada." };
    const motivo = txt(a.dados && a.dados.motivo, 300);
    if (motivo.length < 3) return { erro: "Informe o motivo da pausa." };
    const quem = c.tecnico || u.nome || "Técnico";
    return { card: Object.assign({}, c, { pausa: { em: Date.now(), motivo, por: quem }, hist: (c.hist || []).concat([h(q, quem, "OS pausada · " + motivo)]) }) };
  },
  retomar(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS não está em execução com você." };
    if (!c.pausa) return { erro: "Esta OS não está pausada." };
    const quem = c.tecnico || u.nome || "Técnico";
    const motivo = c.pausa.motivo ? " · " + c.pausa.motivo : "";
    const agora = Date.now();
    return { card: Object.assign({}, c, { pausa: null, pausaMs: pausaTotalMs(c, agora), hist: (c.hist || []).concat([h(q, quem, "OS retomada" + motivo + " (parada " + pausaDurTxt(pausaTrechoMs(c, agora)) + ")")]) }) };
  },
  excluir() {
    return { erro: "Só a Assistência técnica pode excluir uma OS." };
  },
  checklist(c, a, u, q) {
    const dono = idTecIgual(c.tecnicoId, u.id) || (c.envio && idTecIgual(c.envio.tecnicoId, u.id));
    if (!dono) return { erro: "Esta OS não é sua." };
    if (Number(c.stage) >= 7) return { erro: "OS finalizada." };
    const quem = c.tecnico || u.nome || "Técnico";
    if (a.dados && a.dados.subproblema) {
      const cats = Array.isArray(a.dados.catalogos) ? a.dados.catalogos : [];
      const usar = a.dados.todos || cats.length <= 1 ? cats : [];
      let checks = Array.isArray(c.checks) ? c.checks.slice() : [];
      const hist = (c.hist || []).slice();
      const sub = a.dados.subproblema;
      hist.push(h(q, quem, "Subproblema: " + (sub.problema ? sub.problema + " · " : "") + (sub.nome || "")));
      for (const cat of usar) {
        if (!cat || checks.some((ch) => ch.checklistId === cat.id)) continue;
        const inst = instanciaChecklist(cat);
        if (!inst) continue;
        checks = checks.concat([inst]);
        hist.push(h(q, quem, "Checklist vinculado: " + inst.nome));
      }
      return { card: Object.assign({}, c, { subproblema: { id: String(sub.id || ""), nome: txt(sub.nome, 120), problema: txt(sub.problema, 120) }, checks, hist }) };
    }
    if (a.dados && a.dados.catalogo) {
      const cat = a.dados.catalogo;
      if ((c.checks || []).some((ch) => ch.checklistId === cat.id)) return { erro: "Esse checklist já está na OS." };
      const inst = {
        id: "ck" + Math.random().toString(36).slice(2, 10),
        checklistId: String(cat.id),
        nome: txt(cat.nome, 120),
        status: "pendente",
        obs: "",
        itens: (Array.isArray(cat.itens) ? cat.itens : []).slice(0, 40).map(ckItemDaOs).filter((it) => it.rotulo)
      };
      if (!inst.nome || !inst.itens.length) return { erro: "Checklist sem itens." };
      return { card: Object.assign({}, c, { checks: (c.checks || []).concat([inst]), hist: (c.hist || []).concat([h(q, quem, "Checklist vinculado: " + inst.nome)]) }) };
    }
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
        const obs = r.obs != null ? txt(r.obs, 500) : (it.obs || "");
        const valor = r.valor != null ? txt(r.valor, 200) : (it.valor == null ? null : it.valor);
        const fotos = Array.isArray(r.fotos) ? r.fotos.map(String).filter((f) => /^[a-z0-9-]{8,40}$/i.test(f)).slice(0, 30) : (Array.isArray(it.fotos) ? it.fotos : []);
        return Object.assign({}, it, { resultado, obs, valor, fotos });
      });
      const obsCheck = a.dados.obs != null ? txt(a.dados.obs, 2000) : (ch.obs || "");
      const itensOk = itens.length > 0 && itens.every((it) => ckItemOk(it, c));
      const feito = itensOk && !!String(obsCheck || "").trim();
      virou = feito && ch.status !== "feito";
      return Object.assign({}, ch, { itens, obs: obsCheck, status: feito ? "feito" : "pendente", por: feito ? quem : null, em: feito ? Date.now() : null });
    });
    const hist = (c.hist || []).concat(virou ? [h(q, quem, "Checklist preenchido: " + nome)] : []);
    return { card: Object.assign({}, c, { checks, hist }) };
  },
  ok(c, a, u, q) {
    if (c.stage !== 4 || !c.envio || !idTecIgual(c.envio.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 mais aguardando o seu OK." };
    if (c.envio.div) return { erro: "Voc\xEA reportou diverg\xEAncia nesta OS; aguarde a Assist\xEAncia tratar." };
    // item "extra" já saiu do estoque do próprio técnico (bolsa/equipe): não é material da empresa indo para a equipe.
    // Antes ele virava "campo" e perdia a origem: a bolsa era estornada e a empresa baixava de novo (item em dobro).
    const e = c.envio, n = (c.itens || []).filter((i) => !(i && i.st === "extra")).length;
    const hs = [h(q, e.equipe, "T\xE9cnico conferiu " + (n ? n + (n === 1 ? " item" : " itens") : "a OS") + " e deu OK no app")];
    if (n) hs.push(h(q, e.equipe, "Sa\xEDda de material: " + n + (n === 1 ? " item" : " itens") + " do estoque \u2192 estoque da " + e.equipe));
    const base = Object.assign({}, c, { hist: (c.hist || []).concat(hs) });
    return { card: mover(base, 5, q, e.equipe, "Agendado \u2192 Em execu\xE7\xE3o \xB7 " + e.equipe + (e.troca || ""), {
      tecnico: e.equipe,
      tecnicoId: Number(u.id) || u.id,
      envio: null,
      ci: null,
      co: null,
      itens: (c.itens || []).map((i) => i && i.st === "extra" ? i : it(i.qtd, i.nome, "campo"))
    }) };
  },
  div(c, a, u, q) {
    if (c.stage !== 4 || !c.envio || !idTecIgual(c.envio.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 mais aguardando o seu OK." };
    const falta = txt(a.dados && a.dados.texto, 500);
    if (!falta) return { erro: "Descreva a diverg\xEAncia." };
    return { card: Object.assign({}, c, { envio: Object.assign({}, c.envio, { div: falta }), hist: (c.hist || []).concat([h(q, c.envio.equipe, "T\xE9cnico reportou diverg\xEAncia no app: " + falta)]) }) };
  },
  checkin(c, a, u, q, t) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA." };
    if (c.ci) return { erro: "O check-in desta OS j\xE1 foi feito." };
    if (c.pausa) return { erro: "A OS está pausada. Retome antes do check-in." };
    const gps = limpaGps(a.dados && a.dados.gps);
    return { card: Object.assign({}, c, { ci: t, ciGps: gps || null, pausaMs: 0, hist: (c.hist || []).concat([h(q, c.tecnico || "T\xE9cnico", "Check-in no local da OS" + (gps ? " (com localiza\xE7\xE3o)" : ""))]) }) };
  },
  checkout(c, a, u, q, t) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA." };
    if (!c.ci) return { erro: "Fa\xE7a o check-in antes do check-out." };
    if (c.co) return { erro: "O check-out desta OS j\xE1 foi feito." };
    if (c.pausa) return { erro: "A OS está pausada. Retome antes do check-out." };
    const texto = String(a.dados && a.dados.texto || "").trim().slice(0, 4e3);
    if (!texto) return { erro: "Descreva a resolu\xE7\xE3o antes do check-out." };
    const diasTeste = parseInt(a.dados && a.dados.testeDias, 10);
    const motivoTeste = txt(a.dados && a.dados.testeMotivo, 500);
    const querTeste = diasTeste > 0;
    if (querTeste && !(diasTeste >= 1 && diasTeste <= 365)) return { erro: "Informe entre 1 e 365 dias de teste." };
    if (querTeste && motivoTeste.length < 5) return { erro: "Descreva o motivo do teste (o que vai ser observado)." };
    const fotos = (Array.isArray(a.dados.fotos) ? a.dados.fotos : []).filter((f) => /^[a-z0-9-]{8,40}$/i.test(f)).slice(0, 20).map((f) => "/api/fotos/" + c.id + "/" + f + ".jpg");
    const quem = c.tecnico || "T\xE9cnico", gps = limpaGps(a.dados.gps);
    const assId = String(a.dados.assinatura || ""), assinatura = /^[a-z0-9-]{8,40}$/i.test(assId) ? "/api/fotos/" + c.id + "/" + assId + ".jpg" : null, assinNome = String(a.dados.assinNome || "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
    const base = Object.assign({}, c, { co: t, coGps: gps, rel: { texto, fotos, por: quem, quando: q, assinatura, assinNome }, hist: (c.hist || []).concat(assinatura ? [h(q, quem, "Assinatura do cliente coletada no app" + (assinNome ? " \xB7 " + assinNome : ""))] : [], [
      h(q, quem, "Resolu\xE7\xE3o enviada pelo app" + (fotos.length ? " \xB7 " + fotos.length + (fotos.length === 1 ? " foto" : " fotos") : "")),
      h(q, quem, "Check-out da OS \xB7 " + dur(c.ci, t, pausaTotalMs(c, t)) + " no local")
    ]) });
    if (!querTeste) return { card: base };
    const desde = isoDia(Date.now());
    const ate = addDiasIso(desde, diasTeste);
    const moni = c.moni && c.moni.conta
      ? {
          empresa: c.moni.empresa,
          empresaNome: c.moni.empresaNome || "",
          codigo: c.moni.codigo,
          conta: c.moni.conta,
          particao: c.moni.particao || null,
          nome: c.moni.nome || "",
          setores: []
        }
      : null;
    const teste = { desde, ate, motivo: motivoTeste, por: quem, quando: q, moni };
    return {
      card: mover(
        base,
        6,
        q,
        quem,
        "Check-out · OS em teste at\xE9 " + dmIso(ate) + " (" + diasTeste + (diasTeste === 1 ? " dia" : " dias") + ") \xB7 " + motivoTeste,
        { teste }
      )
    };
  },
  req(c, a, u, q, t) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA." };
    const rows = (Array.isArray(a.dados && a.dados.itens) ? a.dados.itens : []).map((r) => ({ qtd: parseInt(r.qtd, 10), nome: txt(r.nome, 120) })).filter((r) => r.nome && r.qtd > 0).slice(0, 30);
    if (!rows.length) return { erro: "Informe pelo menos um produto." };
    const novos = rows.map((r) => it(r.qtd + "x", r.nome, "pendente"));
    const obs = txt(a.dados.obs, 300), quem = c.tecnico || "T\xE9cnico";
    const base = Object.assign({}, c, { co: c.co || (c.ci && t ? t : null), itens: (c.itens || []).concat(novos), hist: (c.hist || []).concat([h(
      q,
      quem,
      "T\xE9cnico solicitou material: " + novos.map((i) => i.qtd + " " + i.nome).join(", ") + (obs ? " \xB7 " + obs : "") + " \xB7 OS volta para Separa\xE7\xE3o"
    )]) });
    return { card: mover(base, 1, q, quem, "Em execu\xE7\xE3o \u2192 Em separa\xE7\xE3o (solicita\xE7\xE3o do t\xE9cnico)", { fromTecnico: true }, { keepEquipe: true }) };
  },
  extra(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA." };
    const n = parseInt(a.dados && a.dados.qtd, 10), nome = txt(a.dados && a.dados.nome, 120);
    const origem = a.dados && a.dados.origem === "empresa" ? "empresa" : "tecnico";
    if (!nome || !(n > 0)) return { erro: "Informe o produto e a quantidade." };
    const fonte = a.dados && a.dados.fonte === "bolsa" ? "bolsa" : "eq";
    const localId = parseInt(a.dados && a.dados.local_id, 10);
    const item = {
      qtd: n + "x",
      nome,
      st: "extra",
      prev: "",
      origem,
      equipe: c.tecnico,
      pid: parseInt(a.dados && a.dados.pid, 10) || void 0,
      fonte,
      local_id: localId > 0 ? localId : void 0
    };
    const de = origem === "tecnico" ? "estoque do t\xE9cnico (" + (c.tecnico || "equipe") + ")" : "estoque da empresa";
    return { card: Object.assign({}, c, { itens: (c.itens || []).concat([item]), hist: (c.hist || []).concat([h(q, c.tecnico || "T\xE9cnico", "Item adicional: " + item.qtd + " " + nome + " \xB7 baixa no " + de + " \xB7 incluir no or\xE7amento")]) }) };
  },
  // Devolve ao estoque do técnico um item "extra" que ainda não saiu (só remove a reserva na OS)
  extraDev(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id)) return { erro: "A OS n\xE3o est\xE1 em execu\xE7\xE3o com voc\xEA." };
    if (c.co) return { erro: "Depois do check-out n\xE3o d\xE1 para devolver item por aqui." };
    const idx = parseInt(a.dados && a.dados.idx, 10);
    const itens = Array.isArray(c.itens) ? c.itens.slice() : [];
    if (!(idx >= 0) || idx >= itens.length) return { erro: "Item n\xE3o encontrado na OS." };
    const it = itens[idx];
    if (!it || it.st !== "extra" || it.origem === "empresa") return { erro: "S\xF3 \xE9 poss\xEDvel devolver item tirado do seu estoque." };
    itens.splice(idx, 1);
    const quem = c.tecnico || "T\xE9cnico";
    return {
      card: Object.assign({}, c, {
        itens,
        hist: (c.hist || []).concat([h(q, quem, "Item devolvido ao estoque: " + (it.qtd || "") + " " + (it.nome || "") )])
      })
    };
  },
  moni() {
    return { erro: "Vincule a conta Moni na O.S. pelo SGO (não pelo app)." };
  },
  lev(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id) || c.tipo !== "visita") return { erro: "Esta OS n\xE3o \xE9 uma visita de or\xE7amento em execu\xE7\xE3o com voc\xEA." };
    if (c.confPend) return { erro: "A conferência já foi enviada. O orçamento não pode mais ser alterado." };
    const levs = levsDoPedido(c, a.dados);
    if (!levs.length) return { erro: "Inclua pelo menos um equipamento ou servi\xE7o." };
    const n = levs.reduce((s, o) => s + o.itens.length, 0);
    const lev = { itens: levs[0].itens, obs: levs[0].obs, titulo: levs[0].titulo || "" };
    const quem = c.tecnico || "T\xE9cnico";
    const txtHist = levs.length > 1
      ? "T\xE9cnico registrou " + levs.length + " or\xE7amentos (" + n + (n === 1 ? " item" : " itens") + ")"
      : ((c.lev || (c.levs && c.levs.length)) ? "T\xE9cnico atualizou o or\xE7amento: " : "T\xE9cnico registrou or\xE7amento: ") + n + (n === 1 ? " item" : " itens");
    return { card: Object.assign({}, c, { lev, levs, hist: (c.hist || []).concat([h(q, quem, txtHist)]) }) };
  },
  aceitar(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id) || !c.confPend) return { erro: "N\xE3o h\xE1 confer\xEAncia aguardando o seu aceite." };
    if (c.pausa) return { erro: "A OS está pausada. Retome antes de aceitar a conferência." };
    const p = c.confPend, eq = c.tecnico || "T\xE9cnico";
    const base = Object.assign({}, c, {
      itens: p.itens,
      confBy: { estoque: p.estoque, tecnico: eq + " (app) \xB7 " + q },
      confPend: null,
      hist: (c.hist || []).concat([h(q, eq, "T\xE9cnico aceitou a confer\xEAncia no app" + (p.devs ? " \xB7 devolu\xE7\xE3o ao estoque confirmada" : ""))])
    });
    return { card: mover(base, 6, q, eq, "Em execu\xE7\xE3o \u2192 Executado") };
  },
  contestar(c, a, u, q) {
    if (c.stage !== 5 || !idTecIgual(c.tecnicoId, u.id) || !c.confPend) return { erro: "N\xE3o h\xE1 confer\xEAncia aguardando o seu aceite." };
    const motivo = txt(a.dados && a.dados.motivo, 500);
    if (!motivo) return { erro: "Explique o que est\xE1 diferente." };
    const eq = c.tecnico || "T\xE9cnico";
    return { card: Object.assign({}, c, { confPend: null, confContest: motivo, hist: (c.hist || []).concat([h(q, eq, "T\xE9cnico n\xE3o concordou com a confer\xEAncia no app: " + motivo)]) }) };
  }
};
function idTecIgual(a, b) {
  const x = Number(a), y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && x > 0 && x === y;
}
/** OS do técnico logado: em aberto e também as que ele já resolveu (o app separa as duas listas). */
function minha(c, u) {
  const uid = u && u.id;
  if (c.stage === 4 && c.envio && idTecIgual(c.envio.tecnicoId, uid)) return true;
  if (idTecIgual(c.tecnicoId, uid) && c.stage >= 4 && c.stage <= 7) return true;
  return false;
}

// src/tecnico.js
const localClienteCache = new Map();
function contatoUtil(s) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (!t || t === "—" || t === "-" || t === "–") return "";
  return t;
}
/** Telefone escrito no contato do ticket, ex.: "Breno TI (16) 99645-8004". */
function telNoTexto(s) {
  const m = String(s || "").match(/(?:\(?\d{2}\)?[\s.-]*)?\d{4,5}[\s.-]?\d{4}/);
  if (!m) return "";
  let dig = m[0].replace(/\D+/g, "");
  if (dig.length > 11 && dig.startsWith("55")) dig = dig.slice(2);
  if (dig.length > 11) dig = dig.slice(-11);
  return dig.length >= 10 ? dig : "";
}
async function dadosTicketOs(env, c) {
  const num = String(c && c.ticket || "").trim();
  if (!num) return null;
  try {
    const row = await env.DB.prepare("SELECT dados FROM tickets WHERE num = ?").bind(num).first();
    if (!row || !row.dados) return null;
    return typeof row.dados === "string" ? JSON.parse(row.dados) : row.dados;
  } catch { return null; }
}
/** Quem abriu o ticket e o contato informado nele entram na OS, mesmo quando o cadastro do cliente tem outro telefone. */
async function comContatoDoTicket(env, c, local) {
  const tk = await dadosTicketOs(env, c);
  const contato = contatoUtil(c && c.contato) || contatoUtil(tk && tk.contato) || contatoUtil(local && local.contato);
  const ticketPor = contatoUtil(c && c.ticketPor) || contatoUtil(tk && tk.por);
  const telTk = telNoTexto(contato);
  const telefones = Array.isArray(local && local.telefones) ? local.telefones.slice() : [];
  if (telTk && !telefones.some((x) => mesmoTel(x.numero, telTk))) {
    telefones.unshift({ numero: telTk, rotulo: "Contato do ticket", texto: contato });
  }
  return Object.assign({}, local, {
    contato,
    ticketPor: ticketPor || (local && local.ticketPor) || "",
    telefones,
    telefone: (telefones[0] && (telefones[0].texto || telefones[0].numero)) || (local && local.telefone) || ""
  });
}
/** Endereço digitado no ticket/OS (ou da conta do Moni) vale mais que o do cadastro. */
async function localDoCliente(env, c) {
  const v = await localDoCadastro(env, c);
  const endOs = String(c.endereco || "").replace(/\s+/g, " ").trim();
  const base = !endOs || cadNorm(endOs) === cadNorm(v.endereco || "")
    ? v
    : Object.assign({}, v, { endereco: endOs, enderecoMapa: endOs.replace(/\s*·\s*/g, ", "), lat: null, lng: null });
  return comContatoDoTicket(env, c, base);
}
async function localDoCadastro(env, c) {
  const cidade = c.cidade && c.cidade !== "—" ? String(c.cidade) : "";
  const telOs = String(c.telefone || c.tel || "").replace(/\s+/g, " ").trim();
  const telsOs = Array.isArray(c.telefones) ? c.telefones : (telOs ? [{ numero: digitosTel(telOs), rotulo: "OS", texto: telOs }] : []);
  const chave = cadNorm(c.cliente || "") + "|" + cadNorm(cidade);
  const agora = Date.now();
  const hit = localClienteCache.get(chave);
  if (hit && hit.ate > agora) {
    const base = hit.valor;
    if (!telsOs.length && !telOs) return base;
    const merged = [];
    for (const t of [...telsOs, ...(base.telefones || [])]) {
      const dig = digitosTel(t.numero || t.texto || t);
      if (dig.length < 10 || merged.some((x) => mesmoTel(x.numero, dig))) continue;
      merged.push(typeof t === "object" ? t : { numero: dig, rotulo: "Telefone", texto: String(t) });
    }
    return Object.assign({}, base, { telefone: telOs || base.telefone || (merged[0] && merged[0].texto) || "", telefones: merged });
  }
  const docOs = fmtCpfCnpj(c.documento || c.cpf || c.cnpj || "");
  const vazio = { endereco: "", enderecoMapa: cidade, telefone: telOs, telefones: telsOs, contato: "", email: "", documento: docOs, lat: null, lng: null };
  let valor = vazio;
  try {
    const p = await acharParceiro(env, c.cliente, cidade);
    if (p) {
      const rua = [p.endereco, p.bairro].filter(Boolean).join(" · ");
      const mapa = [p.endereco, p.bairro, p.cidade || cidade, p.uf, p.cep].filter(Boolean).join(", ");
      let lat = null, lng = null;
      try {
        const g = await env.DB.prepare("SELECT lat, lng, preciso FROM geo_pontos WHERE chave = ?").bind("parceiro:" + p.id).first();
        if (g && g.lat != null && Number(g.preciso) === 1) { lat = Number(g.lat); lng = Number(g.lng); }
      } catch { /* coordenada é opcional; o endereço em texto já abre o mapa */ }
      const doCadastro = telsDoParceiro(p);
      const telefones = [];
      for (const t of [...telsOs, ...doCadastro]) {
        const dig = digitosTel(t.numero || t.texto);
        if (dig.length < 10 || telefones.some((x) => mesmoTel(x.numero, dig))) continue;
        telefones.push(t);
      }
      valor = {
        endereco: rua,
        enderecoMapa: mapa || cidade,
        telefone: telOs || (telefones[0] && (telefones[0].texto || telefones[0].numero)) || telDoParceiro(p),
        telefones,
        contato: String(p.contato || "").replace(/\s+/g, " ").trim(),
        email: String(p.email || "").replace(/\s+/g, " ").trim(),
        documento: docOs || fmtCpfCnpj(p.documento || ""),
        lat,
        lng
      };
    }
  } catch { valor = vazio; }
  if (localClienteCache.size > 200) localClienteCache.clear();
  localClienteCache.set(chave, { ate: agora + 60_000, valor });
  return valor;
}
/** Prints/imagens do ticket (timeline) para o app do técnico enxergar na O.S. */
function anexosImagemDeDados(dados) {
  const out = [];
  const seen = new Set();
  const push = (a) => {
    if (!a || typeof a !== "object") return;
    let url = typeof a.url === "string" ? a.url : "";
    if (!url && a.data && String(a.mime || "").indexOf("image/") === 0) {
      url = "data:" + a.mime + ";base64," + a.data;
    }
    if (!url) return;
    const mime = String(a.mime || "");
    const nome = String(a.name || "anexo");
    const isImg =
      url.indexOf("data:image/") === 0 ||
      mime.indexOf("image/") === 0 ||
      /\.(png|jpe?g|gif|webp)$/i.test(nome) ||
      /\/fotos\/.+\.jpg$/i.test(url);
    if (!isImg) return;
    const key = url.slice(0, 96) + "|" + nome;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: nome.slice(0, 120), url, mime: (mime || "image/jpeg").slice(0, 80) });
  };
  const tl = Array.isArray(dados && dados.tl) ? dados.tl : [];
  for (const ev of tl) {
    const ax = Array.isArray(ev && ev.anexos) ? ev.anexos : [];
    for (const a of ax) {
      push(a);
      if (out.length >= 12) return out;
    }
  }
  const diretos = Array.isArray(dados && dados.anexos) ? dados.anexos : [];
  for (const a of diretos) {
    push(a);
    if (out.length >= 12) return out;
  }
  return out;
}
function urlLeve(v) {
  const s = typeof v === "string" ? v : "";
  if (!s || s.indexOf("data:") === 0 || s.length > 300) return "";
  return s;
}
/** O app grava a lista inteira no celular. Foto e anexo em base64 estouram o limite do Android. */
function enxugarOsTecnico(c) {
  const out = Object.assign({}, c);
  delete out.tl;
  if (Array.isArray(out.anexos)) {
    out.anexos = out.anexos.map((a) => ({
      name: a && a.name,
      mime: a && a.mime,
      url: urlLeve(a && a.url)
    })).filter((a) => a.url);
    if (!out.anexos.length) delete out.anexos;
  }
  if (out.rel && typeof out.rel === "object") {
    const fotos = (Array.isArray(out.rel.fotos) ? out.rel.fotos : []).map(urlLeve).filter(Boolean);
    const assinatura = urlLeve(out.rel.assinatura);
    out.rel = Object.assign({}, out.rel, { fotos, assinatura });
  }
  if (Array.isArray(out.checks)) {
    out.checks = out.checks.map((ch) => Object.assign({}, ch, {
      itens: (Array.isArray(ch && ch.itens) ? ch.itens : []).map((it) => Object.assign({}, it, {
        fotos: (Array.isArray(it && it.fotos) ? it.fotos : []).map((f) => {
          const s = String(f || "");
          return s.indexOf("data:") === 0 || s.length > 300 ? "" : s;
        }).filter(Boolean)
      }))
    }));
  }
  if (Array.isArray(out.hist) && out.hist.length > 40) out.hist = out.hist.slice(-40);
  return out;
}
async function anexosDoTicketNum(env, ticketNum) {
  const num = String(ticketNum || "").trim();
  if (!num) return [];
  try {
    const row = await env.DB.prepare("SELECT dados FROM tickets WHERE num = ?").bind(num).first();
    if (!row || !row.dados) return [];
    const d = typeof row.dados === "string" ? JSON.parse(row.dados) : row.dados;
    return anexosImagemDeDados(d);
  } catch {
    return [];
  }
}
function osResolvidaTecnico(c) {
  const stage = Number(c && c.stage);
  if (stage >= 6) return true;
  return stage === 5 && !!c.co && !c.confPend;
}
function osResolvidaDoDia(c, hoje) {
  if (!osResolvidaTecnico(c)) return false;
  const co = Number(c && c.co);
  if (co && isoDia(co) === hoje) return true;
  if (String((c && c.finDate) || "") === hoje) return true;
  if (String((c && c.agDate) || "") === hoje) return true;
  return false;
}
async function listar(env, u) {
  const uid = Number(u.id);
  // Evita falso positivo do LIKE ("tecnicoId":5 bater em 50/51): filtra no JSON e confirma em minha().
  const desdeFin = Date.now() - 45 * 864e5;
  const { results } = await env.DB.prepare(
    `SELECT id, versao, dados FROM ordens_servico
      WHERE (stage BETWEEN 4 AND 6 OR (stage = 7 AND atualizado_em > ?))
        AND (
          dados LIKE ? OR dados LIKE ? OR dados LIKE ? OR dados LIKE ?
        )`
  ).bind(
    desdeFin,
    `%"tecnicoId":${uid}%`,
    `%"tecnicoId": "${uid}"%`,
    `%"tecnicoId":"${uid}"%`,
    `%"tecnicoId": ${uid}%`
  ).all();
  const docs = [];
  const resolvidas = [];
  const cacheTk = new Map();
  const hoje = isoDia(Date.now());
  for (const r of results) {
    let c;
    try { c = JSON.parse(r.dados); } catch { continue; }
    if (!minha(c, u)) continue;
    // reforço: nunca devolver OS de outro técnico por coincidência no JSON
    const dono = idTecIgual(c.tecnicoId, uid) || (c.envio && idTecIgual(c.envio.tecnicoId, uid));
    if (!dono) continue;
    // OS já encerrada não pode atrasar a lista do dia: o técnico com muitas finalizadas estourava o tempo do app.
    if (osResolvidaTecnico(c)) {
      if (osResolvidaDoDia(c, hoje)) resolvidas.push({ versao: r.versao, dados: enxugarOsTecnico(c) });
      continue;
    }
    const local = await localDoCliente(env, c);
    let anexos = anexosImagemDeDados(c);
    if (!anexos.length && c.ticket) {
      const tk = String(c.ticket);
      if (!cacheTk.has(tk)) cacheTk.set(tk, await anexosDoTicketNum(env, tk));
      anexos = cacheTk.get(tk) || [];
    }
    docs.push({ versao: r.versao, dados: enxugarOsTecnico(Object.assign({}, c, local, anexos.length ? { anexos } : {})) });
  }
  return { docs, resolvidas };
}
function diasEntreIso(de, ate) {
  const a = String(de || "").split("-").map(Number);
  const b = String(ate || "").split("-").map(Number);
  if (a.length !== 3 || b.length !== 3 || !a[0] || !b[0]) return 0;
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 864e5);
}
async function membrosEquipeTecnico(env, u) {
  const uid = Number(u.id);
  const ids = new Set();
  if (uid > 0) ids.add(uid);
  let nomeEq = String(u.equipe || u.nome || "").trim();
  try {
    const eq = await eqDoTecnico(env, u);
    if (eq) {
      nomeEq = eq.nome || nomeEq;
      const row = await env.DB.prepare("SELECT membros, principal_id, nome FROM equipes_tecnicas WHERE id = ?").bind(eq.id).first();
      if (row) {
        nomeEq = row.nome || nomeEq;
        let m = row.membros;
        if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = []; } }
        for (const x of Array.isArray(m) ? m : []) {
          const n = Number(x);
          if (n > 0) ids.add(n);
        }
        if (Number(row.principal_id) > 0) ids.add(Number(row.principal_id));
      }
    }
  } catch { /* equipe opcional */ }
  return { ids: [...ids], nomeEq };
}
/** OS em teste (stage 6 + teste) da equipe do técnico logado. */
async function listarTestes(env, u) {
  const { ids, nomeEq } = await membrosEquipeTecnico(env, u);
  const hoje = isoDia(Date.now());
  const eqLow = nomeEq.toLowerCase();
  const { results } = await env.DB.prepare(
    `SELECT id, dados FROM ordens_servico
      WHERE stage = 6 AND dados LIKE '%"teste"%'
      ORDER BY atualizado_em DESC
      LIMIT 400`
  ).all();
  const itens = [];
  for (const r of results || []) {
    let c;
    try { c = JSON.parse(r.dados); } catch { continue; }
    const t = c && c.teste;
    if (!t || !t.ate || Number(c.stage) !== 6) continue;
    const tid = Number(c.tecnicoId);
    const nomeTec = String(c.tecnico || "").trim().toLowerCase();
    if (!(ids.includes(tid) || (eqLow && nomeTec === eqLow))) continue;
    const desde = t.desde || hoje;
    const total = Math.max(1, diasEntreIso(desde, t.ate));
    const falta = diasEntreIso(hoje, t.ate);
    const frac = Math.min(1, Math.max(0, (total - falta) / total));
    const nivel = falta < 0 ? "venc" : falta <= 2 || frac >= 0.8 ? "red" : frac >= 0.5 ? "warn" : "ok";
    const label = falta < 0
      ? "Prazo vencido h\xE1 " + (-falta) + (-falta === 1 ? " dia" : " dias")
      : falta === 0
        ? "Teste termina hoje"
        : "Faltam " + falta + (falta === 1 ? " dia" : " dias");
    itens.push({
      id: c.id,
      num: c.num,
      cliente: c.cliente || "",
      cidade: c.cidade || "",
      endereco: c.endereco || "",
      tecnico: c.tecnico || "",
      tipo: c.tipo || "",
      desde,
      ate: t.ate,
      motivo: t.motivo || "",
      por: t.por || "",
      moni: t.moni && t.moni.conta
        ? { conta: t.moni.conta, particao: t.moni.particao || null, nome: t.moni.nome || "" }
        : null,
      falta,
      total,
      pct: Math.round(frac * 100),
      nivel,
      label,
      vencido: falta < 0
    });
  }
  itens.sort((a, b) => {
    if (a.vencido !== b.vencido) return a.vencido ? -1 : 1;
    return a.ate < b.ate ? -1 : a.ate > b.ate ? 1 : String(a.num).localeCompare(String(b.num));
  });
  return { itens, equipe: nomeEq, hoje };
}
// Trava: o técnico não faz check-in numa OS enquanto outra dele está com check-in e sem check-out (pausada não trava).
// Retomar só trava se a OS retomada já tem check-in (volta a contar tempo no local).
async function osAbertaDoTecnico(env, u, alvo, tipo) {
  if (tipo === "retomar") {
    const d = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(alvo).first();
    let c0 = null;
    try { c0 = d && JSON.parse(d.dados); } catch { c0 = null; }
    if (!c0 || !c0.ci || c0.co) return null;
  }
  const { results } = await env.DB.prepare("SELECT id, num, dados FROM ordens_servico WHERE stage = 5 AND id <> ?").bind(alvo).all();
  for (const r of results || []) {
    let c;
    try { c = JSON.parse(r.dados); } catch { continue; }
    if (c && c.ci && !c.co && !c.pausa && idTecIgual(c.tecnicoId, u.id)) return (c.num || r.num || r.id) + (c.cliente ? " (" + c.cliente + ")" : "");
  }
  return null;
}
// "Usar" item do estoque: conferência de saldo e gravação na OS na mesma vez da fila (dois toques não passam do saldo)
function aplicar(env, u, a) {
  return a && a.tipo === "extra" ? estFila(() => aplicarAgora(env, u, a)) : aplicarAgora(env, u, a);
}
async function aplicarAgora(env, u, a) {
  if (!a || typeof a !== "object" || !/^[A-Za-z0-9_-]{8,64}$/.test(String(a.id || ""))) return { id: a && a.id, status: "erro", motivo: "A\xE7\xE3o inv\xE1lida." };
  const ja = await env.DB.prepare("SELECT status, motivo FROM tecnico_acoes WHERE id = ?").bind(a.id).first();
  if (ja) return { id: a.id, status: ja.status, motivo: ja.motivo, repetida: true };
  if (!a.dados || typeof a.dados !== "object") a.dados = {};
  const fn = ACOES[a.tipo];
  const agora = Date.now();
  let t = parseInt(a.quando, 10);
  if (!(t > agora - 30 * 864e5 && t < agora + 10 * 6e4)) t = agora;
  const q = rotulo(t);
  let status = "erro", motivo = null, versao = null, dados = null;
  if (!fn) motivo = "A\xE7\xE3o desconhecida.";
  let pular = false;
  if (fn && a.tipo === "checklist" && a.dados && (a.dados.anexar || a.dados.subproblemaId)) {
    const erroCat = await catalogoNoAcao(env, a);
    if (erroCat) { status = "recusada"; motivo = erroCat; pular = true; }
  }
  if (fn && (a.tipo === "checkin" || a.tipo === "retomar")) {
    const aberta = await osAbertaDoTecnico(env, u, String(a.os || ""), a.tipo);
    if (aberta) { status = "recusada"; motivo = "Você ainda está no local da OS " + aberta + ". Faça o check-out dela (ou pause) antes de iniciar outra."; pular = true; }
  }
  if (fn && a.tipo === "extra" && !(a.dados && a.dados.origem === "empresa")) {
    const erroEst = await conferirUsoEstoque(env, u, a);
    if (erroEst) { status = "recusada"; motivo = erroEst; pular = true; }
  }
  for (let tentativa = 0; fn && !pular && tentativa < 3; tentativa++) {
    const doc = await env.DB.prepare("SELECT versao, num, dados FROM ordens_servico WHERE id = ?").bind(String(a.os || "")).first();
    if (!doc) {
      motivo = "OS n\xE3o encontrada.";
      break;
    }
    const r = fn(JSON.parse(doc.dados), a, u, q, t);
    if (r.erro) {
      status = "recusada";
      motivo = r.erro;
      break;
    }
    if (r.apagar) {
      const res = await env.DB.batch([
        env.DB.prepare("DELETE FROM ordens_servico WHERE id = ? AND versao = ?").bind(String(a.os), doc.versao),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", a.os, doc.num, "App: OS excluída")
      ]);
      if (res[0].meta.changes) {
        status = "ok";
        versao = doc.versao + 1;
        dados = null;
        break;
      }
      continue;
    }
    if (!r.card) { motivo = "Ação inválida."; break; }
    const card = r.card;
    const ultimo = card.hist && card.hist.length ? card.hist[card.hist.length - 1].acao : null;
    const res = await env.DB.batch([
      env.DB.prepare("UPDATE ordens_servico SET stage = ?, dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(card.stage, JSON.stringify(card), agora, u.login, a.os, doc.versao),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", a.os, doc.num, ("App: " + (ultimo || a.tipo)).slice(0, 300))
    ]);
    if (res[0].meta.changes) {
      status = "ok";
      versao = doc.versao + 1;
      dados = card;
      try { await estReconciliarOS(env, card, card.tecnico || u.login); } catch (e) {}
      break;
    }
  }
  if (fn && status === "erro" && !motivo) motivo = "A OS estava sendo alterada por outra pessoa. Tente de novo.";
  if (status !== "erro") {
    await env.DB.prepare("INSERT OR IGNORE INTO tecnico_acoes (id, usuario_id, os_id, tipo, quando, recebido_em, status, motivo) VALUES (?,?,?,?,?,?,?,?)").bind(a.id, u.id, String(a.os || ""), String(a.tipo), t, agora, status, motivo).run();
  }
  return { id: a.id, status, motivo, os: a.os, versao, dados };
}
async function garantirFotoProduto(env) {
  if (garantirFotoProduto.ok) return;
  await env.DB.prepare("ALTER TABLE produtos ADD COLUMN IF NOT EXISTS foto_em bigint").run();
  garantirFotoProduto.ok = true;
}
async function servirFotoProduto(env, id) {
  if (!env.FOTOS) return json({ erro: "Armazenamento de fotos indisponível." }, 503);
  const obj = await env.FOTOS.get("produto/" + id);
  if (!obj) return json({ erro: "Sem foto" }, 404);
  const tipo = (obj.httpMetadata && obj.httpMetadata.contentType) || "image/jpeg";
  return new Response(obj.body, {
    headers: { "content-type": tipo, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "vary": "Origin", ...corsDev },
  });
}
async function produtoFotoCad(request, env, url, u) {
  const m = url.pathname.match(/^\/api\/cadastros\/produtos\/(\d+)\/foto$/);
  if (!m) return null;
  const id = parseInt(m[1], 10);
  const metodo = request.method;
  if (!cadPode(u, "produtos", metodo !== "GET")) return json({ erro: "Sem permissão para esta área." }, 403);
  await garantirFotoProduto(env);
  const prod = await env.DB.prepare("SELECT id FROM produtos WHERE id = ?").bind(id).first();
  if (!prod) return json({ erro: "Produto não encontrado." }, 404);
  if (metodo === "GET") return servirFotoProduto(env, id);
  if (metodo === "DELETE") {
    if (env.FOTOS) await env.FOTOS.delete("produto/" + id);
    await env.DB.prepare("UPDATE produtos SET foto_em = NULL WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  if (metodo !== "POST" && metodo !== "PUT") return json({ erro: "Não encontrado" }, 404);
  if (!env.FOTOS) return json({ erro: "Armazenamento de fotos indisponível." }, 503);
  const tipo = String(request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (tipo !== "image/jpeg" && tipo !== "image/png" && tipo !== "image/webp") return json({ erro: "Envie a foto em JPG, PNG ou WEBP." }, 400);
  const corpo = await request.arrayBuffer();
  if (!corpo.byteLength || corpo.byteLength > 4 * 1024 * 1024) return json({ erro: "Foto vazia ou maior que 4 MB." }, 400);
  await env.FOTOS.put("produto/" + id, corpo, {
    httpMetadata: { contentType: tipo },
    customMetadata: { usuario: u.login, enviado: String(Date.now()) },
  });
  const agora = Date.now();
  await env.DB.prepare("UPDATE produtos SET foto_em = ? WHERE id = ?").bind(agora, id).run();
  return json({ ok: true, foto_em: agora });
}
async function marcarFotosProdutos(env, itens) {
  if (!itens || !itens.length) return;
  await garantirFotoProduto(env);
  const ids = [...new Set(itens.filter((i) => i.fonte !== "bolsa").map((i) => Number(i.produto_id)).filter((id) => id > 0))];
  const cods = [...new Set(itens.filter((i) => i.fonte === "bolsa").map((i) => String(i.codigo || "").trim().toLowerCase()).filter(Boolean))];
  const porId = {};
  const porCod = {};
  if (ids.length) {
    const { results } = await env.DB.prepare("SELECT id, foto_em FROM produtos WHERE foto_em IS NOT NULL AND id IN (" + ids.map(() => "?").join(",") + ")").bind(...ids).all();
    for (const r of results || []) if (r.foto_em) porId[Number(r.id)] = r;
  }
  if (cods.length) {
    const { results } = await env.DB.prepare("SELECT id, codigo, foto_em FROM produtos WHERE foto_em IS NOT NULL AND lower(codigo) IN (" + cods.map(() => "?").join(",") + ")").bind(...cods).all();
    for (const r of results || []) if (r.foto_em) porCod[String(r.codigo || "").toLowerCase()] = r;
  }
  for (const i of itens) {
    const hit = i.fonte === "bolsa" ? porCod[String(i.codigo || "").trim().toLowerCase()] : porId[Number(i.produto_id)];
    i.foto_id = hit ? Number(hit.id) : null;
    i.foto = hit ? hit.foto_em : null;
  }
}
var FOTO = /^\/api\/(?:tecnico\/)?fotos\/([A-Za-z0-9_-]{1,40})\/([a-z0-9-]{8,40})\.jpg$/i;
async function enviarFoto(request, env, u, osId, fotoId) {
  if (!env.FOTOS) return json({ erro: "Armazenamento de fotos indispon\xEDvel." }, 503);
  const doc = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(osId).first();
  if (!doc) return json({ erro: "OS n\xE3o encontrada." }, 404);
  const c = JSON.parse(doc.dados);
  if (!idTecIgual(c.tecnicoId, u.id) && !(c.envio && idTecIgual(c.envio.tecnicoId, u.id))) return json({ erro: "Esta OS n\xE3o \xE9 sua." }, 403);
  const tam = parseInt(request.headers.get("content-length") || "0", 10);
  if (tam > 3 * 1024 * 1024) return json({ erro: "Foto grande demais (m\xE1x. 3 MB)." }, 413);
  const corpo = await request.arrayBuffer();
  if (!corpo.byteLength || corpo.byteLength > 3 * 1024 * 1024) return json({ erro: "Foto inv\xE1lida." }, 400);
  const b = new Uint8Array(corpo, 0, 3);
  if (!(b[0] === 255 && b[1] === 216 && b[2] === 255)) return json({ erro: "Envie a foto em JPEG." }, 400);
  await env.FOTOS.put("os/" + osId + "/" + fotoId + ".jpg", corpo, {
    httpMetadata: { contentType: "image/jpeg" },
    customMetadata: { usuario: u.login, enviado: String(Date.now()) }
  });
  return json({ ok: true });
}
// Print/anexo que o escritório inclui ao abrir a OS. O arquivo vai para o armazenamento e a OS guarda só o endereço:
// o registro da OS tem limite de tamanho e é baixado inteiro no quadro. A OS pode ainda não existir (o id nasce no navegador).
async function enviarAnexoOs(request, env, u, osId, fotoId) {
  if (!(ehAdmin(u) || podeUsar(u, "at-os") || podeUsar(u, "at-agenda"))) return json({ erro: "Seu acesso \xE9 s\xF3 consulta nesta \xE1rea." }, 403);
  if (!env.FOTOS) return json({ erro: "Armazenamento de fotos indispon\xEDvel." }, 503);
  const tam = parseInt(request.headers.get("content-length") || "0", 10);
  if (tam > 3 * 1024 * 1024) return json({ erro: "Imagem grande demais (m\xE1x. 3 MB)." }, 413);
  const corpo = await request.arrayBuffer();
  if (!corpo.byteLength || corpo.byteLength > 3 * 1024 * 1024) return json({ erro: "Imagem inv\xE1lida." }, 400);
  const b = new Uint8Array(corpo, 0, 3);
  if (!(b[0] === 255 && b[1] === 216 && b[2] === 255)) return json({ erro: "Envie a imagem em JPEG." }, 400);
  const chave = "os/" + osId + "/" + fotoId + ".jpg";
  if (await env.FOTOS.get(chave)) return json({ erro: "J\xE1 existe um arquivo com este nome." }, 409);
  await env.FOTOS.put(chave, corpo, {
    httpMetadata: { contentType: "image/jpeg" },
    customMetadata: { usuario: u.login, enviado: String(Date.now()), origem: "anexo-os" }
  });
  return json({ ok: true, url: "/api/fotos/" + osId + "/" + fotoId + ".jpg" });
}

// src/via-link.js · v25 — link público da via do cliente (OS finalizada)
var VIA_RE = /^\/v\/([A-Za-z0-9_-]{24,48})(?:\/(dados|a|f\/(\d{1,2})))?$/;
var VIA_HDR = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
function viaToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function viaCriarLink(request, env, url, u) {
  if (request.method !== "POST") return json({ erro: "M\xE9todo n\xE3o permitido" }, 405);
  let b = {};
  try { b = await request.json(); } catch {}
  const osId = String(b.os || "").slice(0, 40);
  const doc = await env.DB.prepare("SELECT stage FROM ordens_servico WHERE id = ?").bind(osId).first();
  if (!doc) return json({ erro: "OS n\xE3o encontrada." }, 404);
  if (doc.stage !== 7) return json({ erro: "A via do cliente s\xF3 pode ser compartilhada com a OS finalizada." }, 409);
  let r = await env.DB.prepare("SELECT token FROM os_via_links WHERE os_id = ?").bind(osId).first();
  if (!r) {
    r = { token: viaToken() };
    await env.DB.prepare("INSERT OR IGNORE INTO os_via_links (token, os_id, criado_em, criado_por) VALUES (?,?,?,?)").bind(r.token, osId, Date.now(), String(u.nome || u.login || "")).run();
    r = await env.DB.prepare("SELECT token FROM os_via_links WHERE os_id = ?").bind(osId).first();
  }
  return json({ url: url.origin + "/v/" + r.token });
}
async function viaPrecosOs(env, c) {
  if (Array.isArray(c.produtosOrc) && c.produtosOrc.length) return { itens: c.produtosOrc, desconto: +c.descontoProd || 0 };
  const id = c.orcamento && c.orcamento.id;
  const num = (c.orcamento && c.orcamento.num) || c.orc || "";
  if (!id && !num) return null;
  const row = await env.DB.prepare("SELECT dados FROM orcamentos WHERE excluido = 0 AND (id = ? OR num = ?)").bind(id || "", String(num).toUpperCase()).first();
  if (!row) return null;
  try { return orcProdutos(JSON.parse(row.dados || "{}")); } catch { return null; }
}
function viaDados(c, base, precos) {
  const f = c.fech || {}, rel = c.rel || {};
  const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
  const lista = (precos && precos.itens) || (Array.isArray(c.produtosOrc) ? c.produtosOrc : []);
  const mapa = {};
  for (const p of lista) if (p && p.nome) mapa[cadNorm(p.nome)] = p;
  const precoDe = (nome) => {
    const k = cadNorm(nome);
    if (!k) return null;
    if (mapa[k]) return mapa[k];
    const keys = Object.keys(mapa);
    let hit = null;
    for (const key of keys) {
      if (key === k || key.startsWith(k + " ") || k.startsWith(key + " ")) { if (hit) return null; hit = mapa[key]; }
    }
    return hit;
  };
  return {
    num: c.num, cliente: c.cliente || "", cidade: c.cidade || "", documento: c.documento || "", tipo: c.tipo || "", sub: c.sub || "", servico: c.servico || "",
    orc: c.orc || "", orcamento: c.orcamento && c.orcamento.num ? { num: c.orcamento.num } : null,
    descontoProd: precos ? +precos.desconto || 0 : +c.descontoProd || 0,
    tecnico: c.tecnico || "", auxiliar: c.auxiliar || "", finDate: c.finDate || "", ci: num(c.ci), co: num(c.co), pausaMs: num(c.pausaMs),
    visitas: (Array.isArray(c.visitas) ? c.visitas : []).map((v) => ({ ci: num(v && v.ci), co: num(v && v.co), pausaMs: num(v && v.pausaMs) })),
    itens: (Array.isArray(c.itens) ? c.itens : []).map((t) => {
      const qRaw = t.st === "aplicado" && t.usado != null && t.usado !== "" ? t.usado : t.qtd;
      const qn = parseFloat(String(qRaw == null ? "" : qRaw).replace(",", ".").replace(/x$/i, "")) || 0;
      const p = precoDe(t.nome);
      const unit = p && p.preco != null && isFinite(+p.preco) ? Math.round(+p.preco * 100) / 100 : null;
      return { nome: t.nome, qtd: t.qtd, st: t.st, usado: t.usado, preco: unit, total: unit != null ? Math.round(qn * unit * 100) / 100 : null };
    }),
    fech: c.fech ? {
      minutos: num(f.minutos), quando: num(f.quando), pessoas: Array.isArray(f.pessoas) ? f.pessoas : [], auxiliar: f.auxiliar || "",
      visitas: (Array.isArray(f.visitas) ? f.visitas : []).map((v) => ({ ci: num(v.ci), co: num(v.co), min: num(v.min) })),
      mo: (Array.isArray(f.mo) ? f.mo : []).map((x) => ({ descricao: x.descricao, unidade: x.unidade, qtd: x.qtd, preco: x.preco })),
      valorMO: num(f.valorMO),
      mat: (Array.isArray(f.mat) ? f.mat : []).map((x) => ({ descricao: x.descricao, qtd: x.qtd, preco: x.preco })),
      valorMat: num(f.valorMat), valorTotal: num(f.valorTotal)
    } : null,
    rel: {
      texto: rel.texto || "", quando: rel.quando || "", assinNome: rel.assinNome || null,
      fotos: (Array.isArray(rel.fotos) ? rel.fotos : []).map((x, i) => base + "/f/" + i),
      assinatura: rel.assinatura ? base + "/a" : null
    }
  };
}
async function viaPublica(env, m) {
  const l = await env.DB.prepare("SELECT l.os_id, o.stage, o.dados FROM os_via_links l JOIN ordens_servico o ON o.id = l.os_id WHERE l.token = ?").bind(m[1]).first();
  if (!l || l.stage !== 7) {
    if (m[2]) return json({ erro: "Via n\xE3o dispon\xEDvel." }, 404, VIA_HDR);
    return new Response(VIA_INDISP, { status: 404, headers: Object.assign({ "content-type": "text/html; charset=utf-8" }, VIA_HDR) });
  }
  if (!m[2]) return new Response(VIA_PAGINA, { headers: Object.assign({ "content-type": "text/html; charset=utf-8" }, VIA_HDR) });
  const c = JSON.parse(l.dados || "{}"), base = "/v/" + m[1];
  if (m[2] === "dados") {
    const local = await localDoCliente(env, c);
    return json(viaDados(Object.assign({}, c, local), base, await viaPrecosOs(env, c)), 200, VIA_HDR);
  }
  const rel = c.rel || {};
  const src = m[2] === "a" ? rel.assinatura : (Array.isArray(rel.fotos) ? rel.fotos[Number(m[3])] : null);
  const fm = String(src || "").match(FOTO);
  if (!fm || fm[1] !== l.os_id || !env.FOTOS) return json({ erro: "N\xE3o encontrado" }, 404, VIA_HDR);
  const obj = await env.FOTOS.get("os/" + fm[1] + "/" + fm[2] + ".jpg");
  if (!obj) return json({ erro: "Foto n\xE3o encontrada" }, 404, VIA_HDR);
  return new Response(obj.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
}

// src/estoque.js · v26 — estoque da empresa e das equipes técnicas
// Locais: "empresa", "eq:<id da equipe>", e as pontas "cliente", "ajuste" (contagem) e "compra".
// Toda quantidade nasce de uma movimentação (estoque_mov). O saldo de um local é a soma do que entrou menos o que saiu.
var EST_PERM = { emp: ["op-est-emp"], tec: ["op-est-tec"], mov: ["op-est-mov", "op-est-emp", "op-est-tec"] };
var EST_TIPOS = {
  contagem: "Contagem / ajuste", compra: "Entrada de compra", retirada: "Retirada do técnico", devolucao: "Devolução do técnico",
  os_saida: "Saída para a OS", os_cliente: "Aplicado no cliente", os_retorno: "Sobra da OS devolvida", os_estorno: "Estorno de OS", os_transfer: "Troca de equipe na OS"
};
var estPode = (u, k, write) => ehAdmin(u) || EST_PERM[k].some((p) => (write ? podeUsar(u, p) : podeVer(u, p)));
var estQ = (v) => Math.round((Number(v) || 0) * 1e3) / 1e3;
function estTxt(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
async function estEquipes(env) {
  const { results } = await env.DB.prepare("SELECT e.id, e.nome, e.principal_id, e.ativo, u.nome AS principal FROM equipes_tecnicas e LEFT JOIN usuarios u ON u.id = e.principal_id ORDER BY e.ativo DESC, e.nome").all();
  return results;
}
async function estNomesLocais(env) {
  const m = { empresa: "Estoque da empresa", cliente: "Cliente", ajuste: "Contagem / ajuste", compra: "Compra (fornecedor)" };
  for (const e of await estEquipes(env)) m["eq:" + e.id] = e.nome;
  return m;
}
// saldo de um local: { produto_id: qtd }
async function estSaldoLocal(env, local) {
  const { results } = await env.DB.prepare(
    "SELECT produto_id, SUM(CASE WHEN para = ?1 THEN qtd ELSE -qtd END) AS s FROM estoque_mov WHERE para = ?1 OR de = ?1 GROUP BY produto_id"
  ).bind(local).all();
  const m = {};
  for (const r of results) m[r.produto_id] = estQ(r.s);
  return m;
}
async function estSaldoPonto(env, produtoId, local) {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(CASE WHEN para = ?1 THEN qtd ELSE -qtd END), 0) AS s FROM estoque_mov WHERE produto_id = ?2 AND (para = ?1 OR de = ?1)"
  ).bind(local, produtoId).first();
  return estQ(row && row.s);
}
// ---------- estoque do técnico: regra única de quando o item "extra" sai do estoque ----------
// Sai no check-out do app (OS em execução já com check-out) ou quando a OS vai para Executado/Finalizado.
// Antes disso fica só reservado. Mesma regra para o estoque da equipe (eq) e para a bolsa (team_stock).
function estExtraSaiu(card) {
  const s = Number(card && card.stage);
  return s >= 6 || (s === 5 && !!(card && card.co));
}
// Fila única para tudo que mexe no saldo do técnico (uso em OS, baixa, transferência, devolução).
// Evita baixa em dobro / saldo negativo quando duas gravações chegam ao mesmo tempo (app + painel,
// reenvio da fila offline, dois toques em "Usar"). Reentrante: quem já está na fila não espera de novo.
const estFilaCtx = new AsyncLocalStorage();
let estFilaCauda = Promise.resolve();
function estFila(fn) {
  if (estFilaCtx.getStore()) return fn();
  const vez = estFilaCauda.then(() => estFilaCtx.run(true, fn));
  estFilaCauda = vez.catch(() => {});
  return vez;
}
// material da OS que já está no estoque do técnico e ainda não pode ser usado de novo:
// o separado (campo) entra no estoque quando o técnico dá OK e só sai na conferência;
// o extra escolhido no app fica reservado até o check-out.
async function estReservado(env, eqId) {
  const { results } = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE stage = 5 OR stage = 6").all();
  const res = {}, eqs = await estEquipes(env), eq = eqs.find((e) => Number(e.id) === Number(eqId));
  if (!eq) return res;
  let membros = [Number(eq.principal_id)].filter((id) => id > 0);
  try {
    const row = await env.DB.prepare("SELECT membros, principal_id FROM equipes_tecnicas WHERE id = ?").bind(eq.id).first();
    if (row) {
      membros = eqIds(row.membros);
      const principal = Number(row.principal_id);
      if (principal > 0 && !membros.includes(principal)) membros.unshift(principal);
    }
  } catch { /* membros extras são opcionais; principal já basta */ }
  const itens = [];
  for (const r of results) {
    let c; try { c = JSON.parse(r.dados); } catch { continue; }
    const tid = Number(c.tecnicoId);
    const daEquipe = (tid > 0 && membros.includes(tid)) || c.tecnico === eq.nome || tid === Number(eq.principal_id);
    const stage = Number(c.stage);
    for (const i of c.itens || []) {
      // Separado para a OS: já está no estoque da equipe, mas pertence a esta OS até a conferência.
      if (i && i.st === "campo") {
        if (daEquipe) itens.push({ i, os: c.num });
        continue;
      }
      // bolsa tem saldo próprio em team_stock — não reserva o estoque eq:
      if (!i || i.st !== "extra" || i.origem === "empresa" || i.fonte === "bolsa") continue;
      if (stage !== 5 || estExtraSaiu(c)) continue; // check-out feito: o extra já saiu do saldo
      // item escolhido no app traz a equipe de onde saiu (local_id); itens antigos/do painel seguem a equipe da OS
      const dono = parseInt(i.local_id, 10);
      if (dono > 0 ? dono === Number(eq.id) : daEquipe) itens.push({ i, os: c.num });
    }
  }
  if (!itens.length) return res;
  const mapa = await estMapaProdutos(env, itens.map((x) => x.i));
  for (const { i, os } of itens) {
    const pid = estPid(mapa, i);
    if (!pid) continue;
    const q = parseInt(i.qtd, 10) || 1;
    res[pid] = res[pid] || { qtd: 0, os: [] };
    res[pid].qtd += q;
    if (res[pid].os.indexOf(os) < 0) res[pid].os.push(os);
  }
  return res;
}
// livre no estoque da equipe = saldo − reservado em OS em execução − devoluções aguardando conferência
async function estDispEq(env, eqId) {
  const saldo = await estSaldoLocal(env, "eq:" + eqId), res = await estReservado(env, eqId);
  const { results: abertas } = await env.DB.prepare("SELECT itens FROM estoque_docs WHERE equipe_id = ? AND tipo = 'devolucao' AND status = 'aguardando'").bind(eqId).all();
  const emDev = {};
  for (const a of abertas || []) { let l = []; try { l = JSON.parse(a.itens); } catch {} for (const i of l) emDev[i.produto_id] = estQ((emDev[i.produto_id] || 0) + Number(i.qtd || 0)); }
  const disp = {};
  for (const k of new Set([...Object.keys(saldo), ...Object.keys(res), ...Object.keys(emDev)])) {
    disp[k] = estQ((Number(saldo[k]) || 0) - (res[k] ? res[k].qtd : 0) - (emDev[k] || 0));
  }
  return disp;
}
// descrição do item da OS → produto do cadastro (pelo código, pelo id ou pela descrição; aceita "(observação)" no fim)
function estBaseNome(n) { return String(n || "").replace(/\s*\([^()]*\)\s*$/, "").trim(); }
async function estMapaProdutos(env, itens) {
  const ids = new Set(), nomes = new Set();
  for (const i of itens) {
    if (parseInt(i.pid, 10) > 0) ids.add(parseInt(i.pid, 10));
    const n = String(i.nome || "").trim();
    if (n) { nomes.add(n.toLowerCase()); const b = estBaseNome(n); if (b) nomes.add(b.toLowerCase()); }
  }
  const mapa = { ids: {}, nomes: {} };
  const lista = [...nomes];
  for (let k = 0; k < lista.length; k += 80) {
    const parte = lista.slice(k, k + 80);
    const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, preco_venda FROM produtos WHERE lower(descricao) IN (" + parte.map(() => "?").join(",") + ") ORDER BY id").bind(...parte).all();
    for (const r of results) { const key = String(r.descricao).toLowerCase(); if (!mapa.nomes[key]) mapa.nomes[key] = r; }
  }
  const lid = [...ids];
  for (let k = 0; k < lid.length; k += 80) {
    const parte = lid.slice(k, k + 80);
    const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, preco_venda FROM produtos WHERE id IN (" + parte.map(() => "?").join(",") + ")").bind(...parte).all();
    for (const r of results) mapa.ids[r.id] = r;
  }
  return mapa;
}
function estProd(mapa, i) {
  const pid = parseInt(i.pid, 10);
  if (pid > 0 && mapa.ids[pid]) return mapa.ids[pid];
  const n = String(i.nome || "").trim().toLowerCase();
  return mapa.nomes[n] || mapa.nomes[estBaseNome(n)] || null;
}
function estPid(mapa, i) { const p = estProd(mapa, i); return p ? p.id : null; }

// ---------- OS: onde o material de cada OS deveria estar, comparado ao que já foi lançado ----------
async function estLocalEquipeDaOS(env, card) {
  let r = null;
  if (card.tecnicoId) r = await env.DB.prepare("SELECT id FROM equipes_tecnicas WHERE principal_id = ? ORDER BY ativo DESC, id LIMIT 1").bind(card.tecnicoId).first();
  if (!r && card.tecnico) r = await env.DB.prepare("SELECT id FROM equipes_tecnicas WHERE nome = ? ORDER BY ativo DESC, id LIMIT 1").bind(card.tecnico).first();
  // técnico que é membro (não principal) da equipe
  if (!r && card.tecnicoId) { const e = await eqDoTecnico(env, { id: card.tecnicoId }); if (e) r = e; }
  return r ? "eq:" + r.id : null;
}
// team_stock_moves.os_id é inteiro (FK para assist_os do sistema base); o id da OS do SGO é texto ("os-xxxxxx").
// Gravar o id do SGO em os_id dava erro de tipo, o erro era engolido e a bolsa NUNCA era baixada.
// A OS do SGO fica numa coluna própria.
async function garantirBaixaBolsa(env) {
  if (garantirBaixaBolsa.ok) return;
  await env.DB.prepare("ALTER TABLE public.team_stock_moves ADD COLUMN IF NOT EXISTS sgo_os_id text").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS team_stock_moves_sgo_os_idx ON public.team_stock_moves (sgo_os_id, team_id, product_id)").run();
  garantirBaixaBolsa.ok = true;
}
/** Baixa da bolsa (team_stock) dos itens extra da OS: no check-out do app ou em Executado/Finalizado.
 *  Idempotente: compara o que a OS pede com o que já foi lançado para ela e lança só a diferença
 *  (estorna se a OS voltar para antes do check-out). Nunca deixa o saldo negativo. */
async function baixaBolsaDaOS(env, card, por, faltas) {
  if (!card || !card.id) return 0;
  const faltou = (a, q) => { if (Array.isArray(faltas) && q > 1e-3) faltas.push({ nome: a.nome, qtd: a.q, faltou: estQ(q), motivo: "sem saldo na bolsa do técnico", local: "bolsa:" + a.teamId }); };
  await garantirBaixaBolsa(env);
  const osId = String(card.id);
  const alvo = {};
  if (estExtraSaiu(card)) {
    for (const i of Array.isArray(card.itens) ? card.itens : []) {
      if (!i || i.st !== "extra" || i.origem === "empresa" || i.fonte !== "bolsa") continue;
      const teamId = parseInt(i.local_id, 10), pid = parseInt(i.pid, 10), q = parseInt(i.qtd, 10) || 1;
      if (!(teamId > 0) || !(pid > 0) || !(q > 0)) continue;
      const k = teamId + ":" + pid;
      alvo[k] = alvo[k] || { teamId, pid, q: 0, nome: String(i.nome || "Produto").slice(0, 160) };
      alvo[k].q += q; // o mesmo produto pode entrar mais de uma vez na OS: soma tudo
    }
  }
  const { results: feitos } = await env.DB.prepare(
    "SELECT team_id, product_id, SUM(CASE WHEN tipo = 'uso_os' THEN quantidade ELSE -quantidade END) AS q FROM public.team_stock_moves WHERE sgo_os_id = ? AND tipo IN ('uso_os','estorno_os') GROUP BY team_id, product_id"
  ).bind(osId).all();
  const ja = {};
  for (const r of feitos || []) ja[Number(r.team_id) + ":" + Number(r.product_id)] = { teamId: Number(r.team_id), pid: Number(r.product_id), q: Number(r.q) || 0 };
  const quem = String(por || card.tecnico || "sistema").slice(0, 80);
  let n = 0;
  for (const k of new Set([...Object.keys(alvo), ...Object.keys(ja)])) {
    const want = alvo[k] ? alvo[k].q : 0, done = ja[k] ? ja[k].q : 0;
    const d = estQ(want - done);
    if (Math.abs(d) < 1e-3) continue;
    const teamId = (alvo[k] || ja[k]).teamId, pid = (alvo[k] || ja[k]).pid;
    const nome = alvo[k] ? alvo[k].nome : "Produto";
    if (d > 0) {
      // baixa só o que existe: UPDATE condicional não deixa passar de zero, nem com duas gravações juntas
      const row = await env.DB.prepare("SELECT quantidade FROM public.team_stock WHERE team_id = ? AND product_id = ?").bind(teamId, pid).first();
      const atual = Number(row && row.quantidade) || 0;
      const debit = estQ(Math.min(d, Math.max(0, atual)));
      if (!(debit > 0)) { if (alvo[k]) faltou(alvo[k], d); continue; }
      const up = await env.DB.prepare(
        "UPDATE public.team_stock SET quantidade = quantidade - ?, updated_at = now() WHERE team_id = ? AND product_id = ? AND quantidade >= ? RETURNING quantidade"
      ).bind(debit, teamId, pid, debit).first();
      if (!up) { if (alvo[k]) faltou(alvo[k], d); continue; }
      if (alvo[k]) faltou(alvo[k], estQ(d - debit));
      await env.DB.prepare(
        `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, sgo_os_id, motivo, user_name)
         VALUES (?, ?, 'uso_os', ?, ?, ?, ?, ?, ?)`
      ).bind(teamId, pid, debit, Math.max(0, Number(up.quantidade) || 0), quem, osId, ("Uso na OS " + (card.num || "") + " · " + nome).slice(0, 300), quem).run();
    } else {
      const volta = estQ(-d);
      const up = await env.DB.prepare(
        "UPDATE public.team_stock SET quantidade = quantidade + ?, updated_at = now() WHERE team_id = ? AND product_id = ? RETURNING quantidade"
      ).bind(volta, teamId, pid).first();
      if (!up) continue;
      await env.DB.prepare(
        `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, sgo_os_id, motivo, user_name)
         VALUES (?, ?, 'estorno_os', ?, ?, ?, ?, ?, ?)`
      ).bind(teamId, pid, volta, Math.max(0, Number(up.quantidade) || 0), quem, osId, ("Estorno da OS " + (card.num || "") + " (voltou para antes do check-out)").slice(0, 300), quem).run();
    }
    n++;
  }
  return n;
}
// Toda reconciliação de estoque da OS passa pela fila: a OS pode ser gravada pelo app e pelo painel ao mesmo tempo.
function estReconciliarOS(env, card, por) {
  return estFila(() => estReconciliarOSAgora(env, card, por));
}
// Item "extra" do técnico sem origem de estoque (lançado pelo painel/Estoque na conferência, ou por versão antiga do app):
// se o produto está na bolsa Assist do técnico (team_stock), a baixa é na bolsa. Sem isso o item ia para o estoque
// da equipe do SGO (vazio) e nada era baixado.
function estNomeChave(s) {
  return String(s || "").replace(/\s*\([^)]*\)\s*$/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
async function estResolverBolsa(env, card) {
  const itens = Array.isArray(card && card.itens) ? card.itens : [];
  let sem = itens.filter((i) => i && i.st === "extra" && i.origem !== "empresa" && !i.fonte && !(parseInt(i.pid, 10) > 0) && !(parseInt(i.local_id, 10) > 0));
  if (!sem.length) return card;
  // o que já saiu do estoque de uma equipe do SGO nesta OS continua de lá (não troca a origem de baixa já feita)
  const { results: jaEq } = await env.DB.prepare(
    "SELECT DISTINCT p.descricao FROM estoque_mov m JOIN produtos p ON p.id = m.produto_id WHERE m.os_id = ? AND m.de LIKE 'eq:%' AND m.para = 'cliente'"
  ).bind(String(card.id)).all();
  const noEq = new Set((jaEq || []).map((r) => estNomeChave(r.descricao)));
  sem = sem.filter((i) => !noEq.has(estNomeChave(i.nome)));
  if (!sem.length) return card;
  let u = null;
  if (Number(card.tecnicoId) > 0) u = await env.DB.prepare("SELECT id, nome, login, equipe FROM usuarios WHERE id = ?").bind(Number(card.tecnicoId)).first();
  if (!u && card.tecnico) u = { nome: card.tecnico, equipe: card.tecnico };
  if (!u) return card;
  const ids = (await timesAssistDoTecnico(env, u)).map((t) => Number(t.id)).filter((id) => id > 0);
  if (!ids.length) return card;
  const { results } = await env.DB.prepare(
    "SELECT team_id, product_id, nome FROM public.team_stock WHERE team_id IN (" + ids.map(() => "?").join(",") + ") ORDER BY quantidade DESC, team_id"
  ).bind(...ids).all();
  const porNome = {};
  for (const r of results || []) { const k = estNomeChave(r.nome); if (k && !porNome[k]) porNome[k] = r; }
  let mudou = false;
  const novos = itens.map((i) => {
    if (!sem.includes(i)) return i;
    const hit = porNome[estNomeChave(i.nome)];
    if (!hit) return i;
    mudou = true;
    return Object.assign({}, i, { fonte: "bolsa", local_id: Number(hit.team_id), pid: Number(hit.product_id) });
  });
  return mudou ? Object.assign({}, card, { itens: novos }) : card;
}
async function estReconciliarOSAgora(env, card, por) {
  if (!card || !card.id) return { lancados: 0 };
  try { card = await estResolverBolsa(env, card); } catch (e) { console.error("[estoque] bolsa do técnico não identificada na OS " + (card.num || card.id) + ":", e && e.message ? e.message : e); }
  if (por && !/\s/.test(por)) { try { const us = await env.DB.prepare("SELECT nome FROM usuarios WHERE login = ?").bind(por).first(); if (us && us.nome) por = us.nome; } catch (e) {} }
  const itens = Array.isArray(card.itens) ? card.itens : [];
  const alvo = {};
  const soma = (pid, local, q) => { const k = pid + "|" + local; alvo[k] = estQ((alvo[k] || 0) + q); };
  const mover = (pid, de, para, q) => { if (!(q > 0) || de === para) return; soma(pid, de, -q); soma(pid, para, q); };
  const usa = itens.filter((i) => i.st === "campo" || i.st === "aplicado" || (i.st === "extra" && estExtraSaiu(card)));
  if (usa.length) {
    const eq = await estLocalEquipeDaOS(env, card);
    const mapa = await estMapaProdutos(env, usa);
    for (const i of usa) {
      const pid = estPid(mapa, i);
      if (!pid) continue;
      const q = parseInt(i.qtd, 10) || 1;
      if (i.st === "campo") { if (eq) mover(pid, "empresa", eq, q); }
      else if (i.st === "aplicado") {
        const usado = Math.max(0, parseInt(i.usado, 10) || 0);
        if (eq) { mover(pid, "empresa", eq, q); mover(pid, eq, "cliente", usado); mover(pid, eq, "empresa", Math.max(0, q - usado)); }
        else mover(pid, "empresa", "cliente", usado);
      } else if (i.st === "extra") {
        if (i.fonte === "bolsa") continue; // baixa em team_stock (baixaBolsaDaOS)
        if (i.origem === "empresa") { mover(pid, "empresa", "cliente", q); continue; }
        // sai do estoque da equipe de onde o técnico escolheu o item (local_id); itens antigos/do painel: equipe da OS.
        // Sem equipe identificada não baixa da empresa por engano (antes caía no estoque da empresa).
        const dono = parseInt(i.local_id, 10) > 0 ? "eq:" + parseInt(i.local_id, 10) : eq;
        if (dono) mover(pid, dono, "cliente", q);
      }
    }
  }
  const faltas = [];
  try { await baixaBolsaDaOS(env, card, por, faltas); } catch (e) { console.error("[estoque] baixa da bolsa falhou na OS " + (card.num || card.id) + ":", e && e.message ? e.message : e); }
  const { results } = await env.DB.prepare("SELECT produto_id, de, para, qtd FROM estoque_mov WHERE os_id = ?").bind(card.id).all();
  const atual = {};
  for (const r of results) {
    atual[r.produto_id + "|" + r.de] = estQ((atual[r.produto_id + "|" + r.de] || 0) - r.qtd);
    atual[r.produto_id + "|" + r.para] = estQ((atual[r.produto_id + "|" + r.para] || 0) + r.qtd);
  }
  const porProd = {};
  for (const k of new Set([...Object.keys(alvo), ...Object.keys(atual)])) {
    const d = estQ((alvo[k] || 0) - (atual[k] || 0));
    if (Math.abs(d) < 1e-3) continue;
    const [pid, local] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
    (porProd[pid] = porProd[pid] || []).push({ local, d });
  }
  const agora = Date.now(), ops = [], gastoNesta = {};
  const tipoDe = (de, para) => para === "cliente" ? "os_cliente" : de === "cliente" ? "os_estorno" : de === "empresa" ? "os_saida" : para === "empresa" ? "os_retorno" : "os_transfer";
  for (const pid of Object.keys(porProd)) {
    const sai = porProd[pid].filter((x) => x.d < 0).map((x) => ({ local: x.local, q: -x.d }));
    const entra = porProd[pid].filter((x) => x.d > 0).map((x) => ({ local: x.local, q: x.d }));
    let a = 0, b = 0;
    while (a < sai.length && b < entra.length) {
      let q = estQ(Math.min(sai[a].q, entra[b].q));
      if (q > 0 && String(sai[a].local).startsWith("eq:")) {
        const chave = pid + "|" + sai[a].local;
        const livre = (await estSaldoPonto(env, parseInt(pid, 10), sai[a].local)) - (gastoNesta[chave] || 0);
        if (!(livre > 1e-9)) { sai[a].q = 0; a++; continue; }
        if (livre + 1e-9 < q) q = estQ(livre);
      }
      if (!(q > 0)) { sai[a].q = 0; a++; continue; }
      if (String(sai[a].local).startsWith("eq:")) {
        const chave = pid + "|" + sai[a].local;
        gastoNesta[chave] = estQ((gastoNesta[chave] || 0) + q);
      }
      ops.push(env.DB.prepare("INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .bind(agora, parseInt(pid, 10), q, sai[a].local, entra[b].local, tipoDe(sai[a].local, entra[b].local), card.id, String(card.num || ""), null, String(por || "sistema").slice(0, 80), estTxt("OS " + (card.num || "") + " · " + (card.cliente || ""), 160)));
      sai[a].q = estQ(sai[a].q - q); entra[b].q = estQ(entra[b].q - q);
      if (sai[a].q < 1e-3) a++;
      if (entra[b].q < 1e-3) b++;
    }
  }
  if (ops.length) await env.DB.batch(ops);
  // material do técnico que já devia ter saído e não saiu (sem saldo / sem estoque identificado): fica registrado e aparece no painel
  try {
    if (estExtraSaiu(card)) {
      const exEq = itens.filter((i) => i && i.st === "extra" && i.origem !== "empresa" && i.fonte !== "bolsa");
      if (exEq.length) {
        const eqOS = await estLocalEquipeDaOS(env, card);
        const mapa = await estMapaProdutos(env, exEq);
        const quer = {};
        for (const i of exEq) {
          const q = parseInt(i.qtd, 10) || 1;
          const pid = estPid(mapa, i);
          const dono = parseInt(i.local_id, 10) > 0 ? "eq:" + parseInt(i.local_id, 10) : eqOS;
          if (!pid) { faltas.push({ nome: i.nome, qtd: q, faltou: q, motivo: "produto não encontrado na bolsa nem no cadastro de estoque", local: "" }); continue; }
          if (!dono) { faltas.push({ nome: i.nome, qtd: q, faltou: q, motivo: "técnico sem equipe/bolsa identificada", local: "" }); continue; }
          const k = pid + "|" + dono;
          quer[k] = quer[k] || { nome: i.nome, q: 0, pid, dono };
          quer[k].q += q;
        }
        for (const x of Object.values(quer)) {
          const row = await env.DB.prepare(
            "SELECT COALESCE(SUM(CASE WHEN de = ? AND para = 'cliente' THEN qtd WHEN de = 'cliente' AND para = ? THEN -qtd ELSE 0 END), 0) AS q FROM estoque_mov WHERE os_id = ? AND produto_id = ?"
          ).bind(x.dono, x.dono, card.id, x.pid).first();
          const falta = estQ(x.q - (Number(row && row.q) || 0));
          if (falta > 1e-3) faltas.push({ nome: x.nome, qtd: x.q, faltou: falta, motivo: "sem saldo no estoque da equipe do técnico", local: x.dono });
        }
      }
    }
    await estGravarPend(env, card, faltas);
  } catch (e) { console.error("[estoque] falha ao registrar pendência da OS " + (card.num || card.id) + ":", e && e.message ? e.message : e); }
  return { lancados: ops.length, pendentes: faltas.length };
}
// Pendências de baixa do estoque do técnico (uma linha por item que não pôde sair). Some sozinha quando a baixa entra.
async function garantirEstPend(env) {
  if (garantirEstPend.ok) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS estoque_pend (os_id text NOT NULL, seq integer NOT NULL, os_num text, tecnico text, nome text, qtd numeric, faltou numeric, motivo text, local text, desde bigint, PRIMARY KEY (os_id, seq))"
  ).run();
  garantirEstPend.ok = true;
}
async function estGravarPend(env, card, faltas) {
  await garantirEstPend(env);
  const osId = String(card.id);
  const { results: antes } = await env.DB.prepare("SELECT nome, faltou, desde FROM estoque_pend WHERE os_id = ? ORDER BY seq").bind(osId).all();
  const igual = (antes || []).length === faltas.length && faltas.every((f, n) => antes[n].nome === String(f.nome || "") && Math.abs(Number(antes[n].faltou) - Number(f.faltou)) < 1e-3);
  if (igual) return;
  const desde = antes && antes.length ? Number(antes[0].desde) || Date.now() : Date.now();
  const ops = [env.DB.prepare("DELETE FROM estoque_pend WHERE os_id = ?").bind(osId)];
  faltas.forEach((f, n) => ops.push(env.DB.prepare(
    "INSERT INTO estoque_pend (os_id, seq, os_num, tecnico, nome, qtd, faltou, motivo, local, desde) VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(osId, n, String(card.num || ""), String(card.tecnico || ""), String(f.nome || "").slice(0, 160), Number(f.qtd) || 0, Number(f.faltou) || 0, String(f.motivo || "").slice(0, 160), String(f.local || ""), desde)));
  await env.DB.batch(ops);
  if (faltas.length) console.warn("[estoque] OS " + (card.num || osId) + " (" + (card.tecnico || "?") + "): material sem baixa: " + faltas.map((f) => f.faltou + " " + f.nome + " (" + f.motivo + ")").join("; "));
  else if (antes && antes.length) console.log("[estoque] OS " + (card.num || osId) + ": pendência de baixa resolvida");
}
// Compras: pedido entregue → entrada no estoque da empresa (uma vez por pedido)
async function estEntradaCompra(env, p, pd, u) {
  const ja = await env.DB.prepare("SELECT 1 FROM estoque_mov WHERE doc_id = ? AND tipo = 'compra' LIMIT 1").bind(p.id).first();
  if (ja) return 0;
  const itens = (pd.itens || []).map((i) => ({ pid: i.produto_id, nome: i.nome, qtd: i.qtd }));
  const mapa = await estMapaProdutos(env, itens), agora = Date.now(), ops = [];
  for (const i of itens) {
    const pid = estPid(mapa, i), q = estQ(i.qtd);
    if (pid && q > 0) ops.push(env.DB.prepare("INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(agora, pid, q, "compra", "empresa", "compra", null, null, p.id, String(u.nome || u.login || ""), estTxt(p.num + " · " + (pd.fornecedor || ""), 160)));
  }
  if (ops.length) await env.DB.batch(ops);
  return ops.length;
}

// ---------- documentos: retirada (estoque → equipe, o técnico confirma) e devolução (equipe → estoque, o Estoque confere) ----------
async function estProxNum(env, prefixo) {
  const r = await env.DB.prepare("SELECT num FROM estoque_docs WHERE num LIKE ? ORDER BY num DESC LIMIT 1").bind(prefixo + "-%").first();
  const n = r ? (parseInt(String(r.num).split("-")[1], 10) || 0) + 1 : 1;
  return prefixo + "-" + String(n).padStart(4, "0");
}
function estDocSaida(r, nomes) {
  let itens = []; try { itens = JSON.parse(r.itens); } catch {}
  return { id: r.id, num: r.num, tipo: r.tipo, equipe_id: r.equipe_id, equipe: nomes["eq:" + r.equipe_id] || "Equipe " + r.equipe_id, status: r.status, itens, obs: r.obs, divergencia: r.divergencia, criado_em: r.criado_em, criado_por: r.criado_por, fechado_em: r.fechado_em, fechado_por: r.fechado_por };
}
async function estItensValidos(env, lista) {
  const ids = [...new Set((Array.isArray(lista) ? lista : []).map((i) => parseInt(i.produto_id, 10)).filter((n) => n > 0))].slice(0, 200);
  if (!ids.length) return [];
  const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade FROM produtos WHERE id IN (" + ids.map(() => "?").join(",") + ")").bind(...ids).all();
  const p = {}; for (const r of results) p[r.id] = r;
  const out = [];
  for (const i of lista) {
    const pr = p[parseInt(i.produto_id, 10)], q = estQ(i.qtd);
    if (!pr || !(q > 0)) continue;
    const ex = out.find((x) => x.produto_id === pr.id);
    if (ex) ex.qtd = estQ(ex.qtd + q);
    else out.push({ produto_id: pr.id, codigo: pr.codigo, descricao: pr.descricao, unidade: pr.unidade, qtd: q });
  }
  return out;
}
async function estCriarDoc(env, tipo, eqId, itens, obs, quem) {
  const agora = Date.now();
  for (let t = 0; t < 3; t++) {
    const num = await estProxNum(env, tipo === "retirada" ? "RET" : "DEV"), id = "ed-" + aleatorio(8);
    try {
      await env.DB.prepare("INSERT INTO estoque_docs (id, num, tipo, equipe_id, status, itens, obs, criado_em, criado_por) VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(id, num, tipo, eqId, "aguardando", JSON.stringify(itens), obs || null, agora, quem).run();
      return { id, num };
    } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; }
  }
  throw new Error("numeração");
}
function estMovDoc(env, doc, itens, de, para, tipo, quem, qtdDe) {
  const agora = Date.now();
  return itens.filter((i) => (qtdDe ? qtdDe(i) : i.qtd) > 0).map((i) => env.DB.prepare("INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .bind(agora, i.produto_id, estQ(qtdDe ? qtdDe(i) : i.qtd), de, para, tipo, null, null, doc.id, quem, doc.num));
}

// ---------- rotas do SGO (/api/estoque/...) ----------
async function estoqueRotas(request, env, url, u) {
  const c = url.pathname, m = request.method, quem = String(u.nome || u.login || "");
  // material de OS que não pôde sair do estoque do técnico (aviso no quadro de OS)
  if (c === "/api/estoque/pendencias" && m === "GET") {
    await garantirEstPend(env);
    const { results } = await env.DB.prepare("SELECT os_id, os_num, tecnico, nome, qtd, faltou, motivo, local, desde FROM estoque_pend ORDER BY desde, os_num, seq").all();
    return json({ itens: results || [] });
  }
  // saldo do estoque do técnico da OS (bolsa Assist + equipe do SGO), para o painel lançar item adicional
  if (c === "/api/estoque/bolsa-os" && m === "GET") {
    const id = estTxt(url.searchParams.get("os"), 64);
    const row = id ? await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(id).first() : null;
    if (!row) return json({ erro: "OS não encontrada." }, 404);
    let card = {}; try { card = JSON.parse(row.dados) || {}; } catch {}
    let tu = null;
    if (Number(card.tecnicoId) > 0) tu = await env.DB.prepare("SELECT id, nome, login, equipe FROM usuarios WHERE id = ?").bind(Number(card.tecnicoId)).first();
    if (!tu && card.tecnico) tu = { nome: card.tecnico, equipe: card.tecnico };
    if (!tu) return json({ tecnico: "", itens: [] });
    const times = await timesAssistDoTecnico(env, tu);
    const bolsa = (await bolsaAssist(env, tu, times)).map((i) => ({ fonte: "bolsa", local_id: i.local_id, pid: Number(i.produto_id), nome: i.descricao, codigo: i.codigo, unidade: i.unidade, saldo: i.saldo, livre: estQ(i.saldo - (i.reservado || 0)) }));
    const eq = tu.id ? await eqDoTecnico(env, tu) : null;
    let daEquipe = [];
    if (eq) {
      const livre = await estDispEq(env, eq.id), saldo = await estSaldoLocal(env, "eq:" + eq.id);
      const ids = Object.keys(saldo).map(Number).filter((pid) => (Number(saldo[pid]) || 0) > 0);
      for (let k = 0; k < ids.length; k += 90) {
        const parte = ids.slice(k, k + 90);
        const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade FROM produtos WHERE id IN (" + parte.map(() => "?").join(",") + ")").bind(...parte).all();
        for (const p of results || []) daEquipe.push({ fonte: "eq", local_id: Number(eq.id), pid: Number(p.id), nome: p.descricao, codigo: p.codigo, unidade: p.unidade, saldo: Number(saldo[p.id]) || 0, livre: Number(livre[p.id]) || 0 });
      }
    }
    return json({ tecnico: card.tecnico || tu.nome || "", itens: bolsa.concat(daEquipe).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR")) });
  }
  const nomes = await estNomesLocais(env);
  if (c === "/api/estoque/locais" && m === "GET") {
    const eqs = await estEquipes(env);
    const { results } = await env.DB.prepare("SELECT tipo, equipe_id, COUNT(*) AS n FROM estoque_docs WHERE status = 'aguardando' GROUP BY tipo, equipe_id").all();
    const pend = {}; for (const r of results) { pend[r.equipe_id] = pend[r.equipe_id] || {}; pend[r.equipe_id][r.tipo] = r.n; }
    return json({ locais: [{ id: "empresa", nome: nomes.empresa, tipo: "empresa" }].concat(eqs.map((e) => ({ id: "eq:" + e.id, equipe_id: e.id, nome: e.nome, principal: e.principal, ativo: !!e.ativo, tipo: "equipe", aguardando: pend[e.id] || {} }))) });
  }
  if (c === "/api/estoque/saldo" && m === "GET") {
    const local = String(url.searchParams.get("local") || "empresa");
    if (!(local === "empresa" || /^eq:\d+$/.test(local)) || !nomes[local]) return json({ erro: "Local inválido." }, 400);
    const q = estTxt(url.searchParams.get("q"), 80).toLowerCase(), todos = url.searchParams.get("todos") === "1";
    const saldo = await estSaldoLocal(env, local);
    let emEquipes = {};
    if (local === "empresa") {
      const { results } = await env.DB.prepare("SELECT produto_id, SUM(CASE WHEN para LIKE 'eq:%' THEN qtd ELSE 0 END) - SUM(CASE WHEN de LIKE 'eq:%' THEN qtd ELSE 0 END) AS s FROM estoque_mov WHERE para LIKE 'eq:%' OR de LIKE 'eq:%' GROUP BY produto_id").all();
      for (const r of results) emEquipes[r.produto_id] = estQ(r.s);
    }
    const reservado = local.startsWith("eq:") ? await estReservado(env, parseInt(local.slice(3), 10)) : {};
    let rows;
    if (q || todos) {
      const like = "%" + q.replace(/[%_]/g, "") + "%";
      ({ results: rows } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, familia, preco_venda FROM produtos WHERE situacao = 'Ativo' AND (? = '%%' OR lower(codigo) LIKE ? OR lower(descricao) LIKE ? OR busca LIKE ?) ORDER BY descricao LIMIT 300").bind(like, like, like, like).all());
    } else {
      const ids = [...new Set([...Object.keys(saldo), ...Object.keys(emEquipes), ...Object.keys(reservado)].map(Number))].filter((id) => (saldo[id] || 0) !== 0 || (emEquipes[id] || 0) !== 0 || reservado[id]);
      rows = [];
      for (let k = 0; k < ids.length; k += 90) {
        const parte = ids.slice(k, k + 90);
        const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, familia, preco_venda FROM produtos WHERE id IN (" + parte.map(() => "?").join(",") + ")").bind(...parte).all();
        rows = rows.concat(results);
      }
      rows.sort((a, b) => String(a.descricao).localeCompare(String(b.descricao), "pt-BR"));
    }
    return json({ local, nome: nomes[local], itens: rows.map((r) => ({ produto_id: r.id, codigo: r.codigo, descricao: r.descricao, unidade: r.unidade, familia: r.familia, preco: r.preco_venda, saldo: saldo[r.id] || 0, em_equipes: emEquipes[r.id] || 0, reservado: reservado[r.id] ? reservado[r.id].qtd : 0, reservado_os: reservado[r.id] ? reservado[r.id].os : [] })) });
  }
  if (c === "/api/estoque/produtos" && m === "GET") {
    const q = estTxt(url.searchParams.get("q"), 80).toLowerCase();
    if (q.length < 2) return json({ itens: [] });
    const like = "%" + q.replace(/[%_]/g, "") + "%";
    const { results } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, preco_venda FROM produtos WHERE situacao = 'Ativo' AND (lower(codigo) LIKE ? OR lower(descricao) LIKE ? OR busca LIKE ?) ORDER BY descricao LIMIT 30").bind(like, like, like).all();
    const saldo = await estSaldoLocal(env, "empresa");
    return json({ itens: results.map((r) => ({ produto_id: r.id, codigo: r.codigo, descricao: r.descricao, unidade: r.unidade, preco: r.preco_venda, saldo: saldo[r.id] || 0 })) });
  }
  if (c === "/api/estoque/precos" && m === "POST") {
    let b = {}; try { b = await request.json(); } catch {}
    const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 200).map((i) => ({ nome: estTxt(i.nome, 160), pid: i.pid }));
    const mapa = await estMapaProdutos(env, itens);
    return json({ itens: itens.map((i) => { const p = estProd(mapa, i); return p ? { nome: i.nome, produto_id: p.id, codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, preco: p.preco_venda } : { nome: i.nome, produto_id: null }; }) });
  }
  if (c === "/api/estoque/mov" && m === "GET") {
    if (!estPode(u, "mov")) return json({ erro: "Sem permissão para ver as movimentações." }, 403);
    const sp = url.searchParams, w = [], v = [];
    const local = sp.get("local"); if (local) { w.push("(m.de = ? OR m.para = ?)"); v.push(local, local); }
    const os = sp.get("os"); if (os) { w.push("(m.os_num = ? OR m.os_id = ?)"); v.push(os.replace(/^OS\s*/i, ""), os); }
    const prod = parseInt(sp.get("produto"), 10); if (prod > 0) { w.push("m.produto_id = ?"); v.push(prod); }
    const tipo = sp.get("tipo"); if (tipo && EST_TIPOS[tipo]) { w.push("m.tipo = ?"); v.push(tipo); }
    const q = estTxt(sp.get("q"), 80).toLowerCase(); if (q) { w.push("(lower(p.descricao) LIKE ? OR lower(p.codigo) LIKE ? OR lower(m.obs) LIKE ?)"); const l = "%" + q.replace(/[%_]/g, "") + "%"; v.push(l, l, l); }
    const de = Date.parse(sp.get("de") || ""), ate = Date.parse(sp.get("ate") || "");
    if (de) { w.push("m.quando >= ?"); v.push(de + 3 * 36e5); }
    if (ate) { w.push("m.quando < ?"); v.push(ate + 864e5 + 3 * 36e5); }
    const lim = Math.min(2000, parseInt(sp.get("limite"), 10) || 500);
    const { results } = await env.DB.prepare("SELECT m.*, p.codigo, p.descricao, p.unidade FROM estoque_mov m LEFT JOIN produtos p ON p.id = m.produto_id" + (w.length ? " WHERE " + w.join(" AND ") : "") + " ORDER BY m.quando DESC, m.id DESC LIMIT " + lim).bind(...v).all();
    return json({ tipos: EST_TIPOS, nomes, itens: results });
  }
  if (c === "/api/estoque/contagem" && m === "POST") {
    if (!estPode(u, "emp", true)) return json({ erro: "Sem permissão para ajustar o estoque da empresa." }, 403);
    let b = {}; try { b = await request.json(); } catch {}
    const lista = (Array.isArray(b.itens) ? b.itens : []).slice(0, 300).map((i) => ({ produto_id: parseInt(i.produto_id, 10), contado: estQ(i.contado) })).filter((i) => i.produto_id > 0 && i.contado >= 0);
    if (!lista.length) return json({ erro: "Informe pelo menos uma quantidade contada." }, 400);
    const saldo = await estSaldoLocal(env, "empresa"), agora = Date.now(), obs = estTxt(b.obs, 200) || "Contagem de estoque", ops = [];
    for (const i of lista) {
      const d = estQ(i.contado - (saldo[i.produto_id] || 0));
      if (Math.abs(d) < 1e-3) continue;
      ops.push(env.DB.prepare("INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .bind(agora, i.produto_id, Math.abs(d), d > 0 ? "ajuste" : "empresa", d > 0 ? "empresa" : "ajuste", "contagem", null, null, null, quem, obs));
    }
    if (ops.length) await env.DB.batch(ops);
    return json({ ok: true, ajustados: ops.length });
  }
  if (c === "/api/estoque/docs" && m === "GET") {
    const sp = url.searchParams, w = [], v = [];
    const eq = parseInt(sp.get("equipe"), 10); if (eq > 0) { w.push("equipe_id = ?"); v.push(eq); }
    const st = sp.get("status"); if (st) { w.push("status = ?"); v.push(st); }
    const { results } = await env.DB.prepare("SELECT * FROM estoque_docs" + (w.length ? " WHERE " + w.join(" AND ") : "") + " ORDER BY criado_em DESC LIMIT 200").bind(...v).all();
    return json({ itens: results.map((r) => estDocSaida(r, nomes)) });
  }
  if (c === "/api/estoque/retiradas" && m === "POST") {
    if (!estPode(u, "tec", true)) return json({ erro: "Sem permissão para lançar retirada." }, 403);
    let b = {}; try { b = await request.json(); } catch {}
    const eqId = parseInt(b.equipe_id, 10);
    if (!nomes["eq:" + eqId]) return json({ erro: "Escolha a equipe técnica." }, 400);
    const itens = await estItensValidos(env, b.itens);
    if (!itens.length) return json({ erro: "Inclua pelo menos um produto com quantidade." }, 400);
    const d = await estCriarDoc(env, "retirada", eqId, itens, estTxt(b.obs, 300), quem);
    return json({ ok: true, id: d.id, num: d.num });
  }
  const dm = c.match(/^\/api\/estoque\/docs\/(ed-[a-z0-9]{8,32})\/(cancelar|conferir)$/);
  if (dm && m === "POST") {
    if (!estPode(u, "tec", true)) return json({ erro: "Sem permissão." }, 403);
    const r = await env.DB.prepare("SELECT * FROM estoque_docs WHERE id = ?").bind(dm[1]).first();
    if (!r) return json({ erro: "Documento não encontrado." }, 404);
    const doc = estDocSaida(r, nomes), agora = Date.now();
    let b = {}; try { b = await request.json(); } catch {}
    if (dm[2] === "cancelar") {
      if (!(r.status === "aguardando" || r.status === "divergencia")) return json({ erro: "Este documento já foi " + r.status + "." }, 409);
      await env.DB.prepare("UPDATE estoque_docs SET status = 'cancelada', fechado_em = ?, fechado_por = ?, divergencia = COALESCE(divergencia, ?) WHERE id = ? AND status = ?").bind(agora, quem, estTxt(b.motivo, 300) || null, r.id, r.status).run();
      return json({ ok: true });
    }
    if (r.tipo !== "devolucao" || r.status !== "aguardando") return json({ erro: "Só devoluções aguardando podem ser conferidas." }, 409);
    const rec = {}; for (const i of Array.isArray(b.itens) ? b.itens : []) rec[parseInt(i.produto_id, 10)] = estQ(i.recebido);
    const itens = doc.itens.map((i) => Object.assign({}, i, { recebido: Math.max(0, Math.min(i.qtd, rec[i.produto_id] != null ? rec[i.produto_id] : i.qtd)) }));
    // a equipe não pode devolver mais do que tem: senão o estoque dela fica negativo
    const saldoEq = await estSaldoLocal(env, "eq:" + r.equipe_id);
    const semSaldo = itens.filter((i) => i.recebido > (Number(saldoEq[i.produto_id]) || 0) + 1e-6);
    if (semSaldo.length) return json({ erro: "A equipe não tem saldo para esta devolução: " + semSaldo.map((i) => i.descricao + " (tem " + Math.max(0, Number(saldoEq[i.produto_id]) || 0) + ", devolução " + i.recebido + ")").join(", ") + ". Confira se o material já foi baixado em alguma OS." }, 409);
    const falta = itens.filter((i) => i.recebido < i.qtd).map((i) => estQ(i.qtd - i.recebido) + " " + i.descricao);
    const div = falta.length ? "Não chegou: " + falta.join(", ") + (estTxt(b.obs, 200) ? " · " + estTxt(b.obs, 200) : "") : estTxt(b.obs, 200) || null;
    const up = await env.DB.prepare("UPDATE estoque_docs SET status = 'conferida', itens = ?, divergencia = ?, fechado_em = ?, fechado_por = ? WHERE id = ? AND status = 'aguardando'").bind(JSON.stringify(itens), div, agora, quem, r.id).run();
    if (!up.meta.changes) return json({ erro: "Esta devolução acabou de ser alterada. Atualize a tela." }, 409);
    const ops = estMovDoc(env, doc, itens, "eq:" + r.equipe_id, "empresa", "devolucao", quem, (i) => i.recebido);
    if (ops.length) await env.DB.batch(ops);
    return json({ ok: true, divergencia: div });
  }
  return json({ erro: "Não encontrado" }, 404);
}

// ---------- rotas do App do Técnico (/api/tecnico/estoque...) ----------
async function timesAssistDoTecnico(env, u) {
  const nome = String(u.nome || u.login || "").trim();
  const equipe = String(u.equipe || "").trim();
  if (!nome && !equipe) return [];
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT t.id, t.name AS nome
       FROM public.assist_teams t
       LEFT JOIN public.assist_team_members m
         ON m.team_id = t.id AND COALESCE(m.active, true) = true
      WHERE COALESCE(t.active, true) = true
        AND (
          lower(trim(coalesce(m.name, ''))) = lower(?)
          OR lower(trim(t.name)) = lower(?)
          OR lower(trim(t.name)) = lower(?)
        )`
  ).bind(nome, nome, equipe || nome).all();
  return results || [];
}
let colunaRecebidoItem = false;
async function garantirRecebidoItem(env) {
  if (colunaRecebidoItem) return;
  await env.DB.prepare("ALTER TABLE public.mat_saida_itens ADD COLUMN IF NOT EXISTS recebido_em timestamptz").run();
  await env.DB.prepare("ALTER TABLE public.mat_saida_itens ADD COLUMN IF NOT EXISTS recusado_em timestamptz").run();
  colunaRecebidoItem = true;
}
async function saidasParaTecnico(env, u, times) {
  await garantirRecebidoItem(env);
  const nome = String(u.nome || "").trim();
  const ids = times.map((t) => Number(t.id)).filter((id) => id > 0);
  if (!nome && !ids.length) return [];
  let q = `SELECT s.id, s.num, s.team_id, s.tecnico_nome, s.created_by_name, s.status
             FROM public.mat_saidas s
            WHERE s.status = 'aguardando' AND (lower(trim(coalesce(s.tecnico_nome, ''))) = lower(?)`;
  const args = [nome];
  if (ids.length) {
    q += " OR s.team_id IN (" + ids.map(() => "?").join(",") + ")";
    args.push(...ids);
  }
  q += ") ORDER BY s.id";
  const { results } = await env.DB.prepare(q).bind(...args).all();
  const saidas = results || [];
  if (!saidas.length) return [];
  const { results: linhas } = await env.DB.prepare(
    `SELECT i.id, i.saida_id, i.product_id, i.nome, i.qtd, i.recebido_em, i.recusado_em, p.unidade, p.codigo_interno
       FROM public.mat_saida_itens i
       LEFT JOIN public.omie_products p ON p.id = i.product_id
      WHERE i.saida_id IN (${saidas.map(() => "?").join(",")})
      ORDER BY i.id`
  ).bind(...saidas.map((s) => s.id)).all();
  const porSaida = {};
  for (const linha of linhas || []) {
    const lista = porSaida[linha.saida_id] || (porSaida[linha.saida_id] = []);
    lista.push({
      id: linha.id,
      qtd: Number(linha.qtd),
      unidade: linha.unidade || "UN",
      descricao: linha.nome,
      produto_id: linha.product_id,
      codigo: linha.codigo_interno || "",
      recebido: !!linha.recebido_em,
      recusado: !!linha.recusado_em
    });
  }
  return saidas.map((s) => ({
    id: "sd-" + s.id,
    num: s.num,
    tipo: "retirada",
    status: "aguardando",
    itens: porSaida[s.id] || [],
    obs: s.tecnico_nome ? "Para " + s.tecnico_nome : "",
    criado_por: s.created_by_name || "",
    team_id: s.team_id
  }));
}
// extras de bolsa em OS abertas: chave "teamId:productId" → { qtd, os }
async function estReservadoBolsa(env, teamIds) {
  const ids = (teamIds || []).map(Number).filter((id) => id > 0);
  const res = {};
  if (!ids.length) return res;
  const set = new Set(ids);
  const { results } = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE stage = 5").all();
  for (const r of results || []) {
    let c; try { c = JSON.parse(r.dados); } catch { continue; }
    if (estExtraSaiu(c)) continue; // check-out feito: já foi baixado da bolsa
    for (const i of c.itens || []) {
      if (i.st !== "extra" || i.origem === "empresa" || i.fonte !== "bolsa") continue;
      const teamId = parseInt(i.local_id, 10);
      const pid = parseInt(i.pid, 10);
      if (!(teamId > 0) || !(pid > 0) || !set.has(teamId)) continue;
      const q = parseInt(i.qtd, 10) || 1;
      const k = teamId + ":" + pid;
      res[k] = res[k] || { qtd: 0, os: [] };
      res[k].qtd += q;
      if (res[k].os.indexOf(c.num) < 0) res[k].os.push(c.num);
    }
  }
  return res;
}
async function bolsaAssist(env, u, times) {
  const nome = String(u.nome || "").trim();
  const ids = times.map((t) => Number(t.id)).filter((id) => id > 0);
  if (!ids.length && !nome) return [];
  let onde = "1 = 0";
  const args = [];
  if (ids.length) {
    onde = "ts.team_id IN (" + ids.map(() => "?").join(",") + ")";
    args.push(...ids);
  }
  if (nome) {
    onde += " OR ts.team_id IN (SELECT team_id FROM public.mat_saidas WHERE lower(trim(coalesce(tecnico_nome, ''))) = lower(?))";
    args.push(nome);
  }
  const { results } = await env.DB.prepare(
    `SELECT ts.team_id, ts.product_id, ts.nome, ts.quantidade, p.unidade, p.codigo_interno
       FROM public.team_stock ts
       LEFT JOIN public.omie_products p ON p.id = ts.product_id
      WHERE ts.quantidade > 0 AND (${onde})`
  ).bind(...args).all();
  const teamIds = [...new Set((results || []).map((r) => Number(r.team_id)).filter((id) => id > 0))];
  const reservado = await estReservadoBolsa(env, teamIds.length ? teamIds : ids);
  return (results || []).map((r) => {
    const k = Number(r.team_id) + ":" + Number(r.product_id);
    const rv = reservado[k];
    return {
      produto_id: r.product_id,
      codigo: r.codigo_interno || "",
      descricao: r.nome,
      unidade: r.unidade || "UN",
      saldo: Math.max(0, Number(r.quantidade) || 0),
      reservado: rv ? rv.qtd : 0,
      reservado_os: rv ? rv.os : [],
      fonte: "bolsa",
      local_id: Number(r.team_id)
    };
  });
}
let tabelaTransfEstoque = false;
async function garantirTransfEstoque(env) {
  if (tabelaTransfEstoque) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS estoque_transferencias (
      id text primary key,
      num text,
      produto_id integer not null,
      descricao text,
      codigo text,
      unidade text,
      qtd numeric not null,
      fonte text not null,
      de_id integer not null,
      para_id integer not null,
      de_nome text,
      para_nome text,
      status text not null,
      criado_em bigint,
      criado_por text,
      fechado_em bigint
    )`
  ).run();
  tabelaTransfEstoque = true;
}
function diaFiltro(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || "").trim());
  if (!m) return 0;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return Number.isFinite(t) ? t : 0;
}
async function transfProxNum(env) {
  const r = await env.DB.prepare("SELECT num FROM estoque_transferencias WHERE num LIKE 'TRF-%' ORDER BY num DESC LIMIT 1").first();
  const n = r ? (parseInt(String(r.num).split("-")[1], 10) || 0) + 1 : 1;
  return "TRF-" + String(n).padStart(4, "0");
}
async function fecharSaidaSeCompleta(env, u, saida) {
  const resumo = await env.DB.prepare(
    `SELECT count(*) AS total, count(recebido_em) AS recebidos, count(recusado_em) AS recusados
       FROM public.mat_saida_itens WHERE saida_id = ?`
  ).bind(saida.id).first();
  const total = Number(resumo && resumo.total);
  const recebidos = Number(resumo && resumo.recebidos);
  const recusados = Number(resumo && resumo.recusados);
  const completo = total > 0 && recebidos + recusados >= total;
  if (!completo) return false;
  const pub = await env.DB.prepare("SELECT id FROM public.users WHERE id = ?").bind(u.id).first();
  const status = recebidos > 0 ? "recebida" : "recusada";
  await env.DB.prepare(
    `UPDATE public.mat_saidas
        SET status = ?, confirmed_at = now(), confirmed_by = ?, confirmed_by_name = ?
      WHERE id = ? AND status = 'aguardando'`
  ).bind(status, pub ? pub.id : null, String(u.nome || u.login || "Técnico"), saida.id).run();
  return true;
}
async function confirmarItemSaidaAssist(env, u, saidaId, itemId, acao) {
  await garantirRecebidoItem(env);
  const times = await timesAssistDoTecnico(env, u);
  const nome = String(u.nome || "").trim();
  const saida = await env.DB.prepare(
    "SELECT id, num, team_id, tecnico_nome, status, os_id FROM public.mat_saidas WHERE id = ?"
  ).bind(saidaId).first();
  if (!saida) return json({ erro: "Saída não encontrada." }, 404);
  const daEquipe = times.some((t) => Number(t.id) === Number(saida.team_id));
  const paraMim = nome && String(saida.tecnico_nome || "").trim().toLowerCase() === nome.toLowerCase();
  if (!daEquipe && !paraMim) return json({ erro: "Esta saída não é da sua equipe." }, 403);
  if (saida.status === "recebida" || saida.status === "recusada") return json({ ok: true, completo: true });
  if (saida.status !== "aguardando") return json({ erro: "Esta saída já está " + saida.status + "." }, 409);
  const item = await env.DB.prepare(
    "SELECT id, product_id, nome, qtd, recebido_em, recusado_em FROM public.mat_saida_itens WHERE id = ? AND saida_id = ?"
  ).bind(itemId, saida.id).first();
  if (!item) return json({ erro: "Produto não encontrado nesta saída." }, 404);
  const recusar = acao === "recusar";
  if (recusar) {
    if (item.recebido_em) return json({ erro: "Este item já foi confirmado." }, 409);
    if (!item.recusado_em) {
      await env.DB.prepare(
        "UPDATE public.mat_saida_itens SET recusado_em = now() WHERE id = ? AND saida_id = ? AND recebido_em IS NULL AND recusado_em IS NULL"
      ).bind(item.id, saida.id).run();
    }
  } else if (!item.recebido_em) {
    if (item.recusado_em) return json({ erro: "Este item já foi marcado como não confirmado." }, 409);
    const marca = await env.DB.prepare(
      "UPDATE public.mat_saida_itens SET recebido_em = now() WHERE id = ? AND saida_id = ? AND recebido_em IS NULL AND recusado_em IS NULL"
    ).bind(item.id, saida.id).run();
    if (marca.meta.changes) {
      const qtd = Number(item.qtd);
      const pub = await env.DB.prepare("SELECT id FROM public.users WHERE id = ?").bind(u.id).first();
      const userId = pub ? pub.id : null;
      const quem = String(u.nome || u.login || "Técnico");
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO public.team_stock (team_id, product_id, nome, quantidade, updated_at)
           VALUES (?, ?, ?, 0, now())
           ON CONFLICT (team_id, product_id) DO UPDATE SET nome = EXCLUDED.nome`
        ).bind(saida.team_id, item.product_id, item.nome),
        env.DB.prepare(
          `UPDATE public.team_stock
              SET quantidade = quantidade + ?, updated_at = now()
            WHERE team_id = ? AND product_id = ?`
        ).bind(qtd, saida.team_id, item.product_id),
        env.DB.prepare(
          `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, os_id, saida_id, motivo, user_id, user_name)
           SELECT ?, ?, 'entrada_pdv', ?, quantidade, ?, ?, ?, ?, ?, ?
             FROM public.team_stock
            WHERE team_id = ? AND product_id = ?`
        ).bind(saida.team_id, item.product_id, qtd, saida.tecnico_nome || quem, saida.os_id, saida.id, "Confirmação " + saida.num + " · " + item.nome, userId, quem, saida.team_id, item.product_id)
      ]);
    }
  }
  const completo = await fecharSaidaSeCompleta(env, u, saida);
  return json({ ok: true, completo });
}
async function estoqueTecnico(request, env, url, u) {
  if (u.perfil !== "tecnico") return json({ erro: "Disponível só para o perfil Técnico." }, 403);
  const eq = await eqDoTecnico(env, u);
  const times = await timesAssistDoTecnico(env, u);
  if (!eq && !times.length) return json({ erro: "Você não pertence a nenhuma equipe técnica ativa." }, 404);
  const c = url.pathname, m = request.method, local = eq ? "eq:" + eq.id : "", quem = String(u.nome || u.login || (eq && eq.nome) || "Técnico");
  const itemSd = c.match(/^\/api\/tecnico\/estoque\/retirada\/sd-(\d+)\/item\/(\d+)$/);
  if (itemSd && m === "POST") {
    let b = {}; try { b = await request.json(); } catch {}
    return confirmarItemSaidaAssist(env, u, parseInt(itemSd[1], 10), parseInt(itemSd[2], 10), b.acao === "recusar" ? "recusar" : "confirmar");
  }
  const sd = c.match(/^\/api\/tecnico\/estoque\/retirada\/sd-(\d+)$/);
  if (sd && m === "POST") {
    let b = {}; try { b = await request.json(); } catch {}
    if (b.acao === "divergencia") return json({ erro: "Para esta saída, peça ao estoque para cancelar e enviar de novo." }, 400);
    return json({ erro: "Confirme cada produto separadamente." }, 400);
  }
  if (c === "/api/tecnico/estoque/colegas" && m === "GET") {
    const fonte = url.searchParams.get("fonte") === "bolsa" ? "bolsa" : "eq";
    if (fonte === "bolsa") {
      const meus = times.map((t) => Number(t.id)).filter((id) => id > 0);
      const { results } = await env.DB.prepare(
        `SELECT t.id, t.name AS nome
           FROM public.assist_teams t
          WHERE COALESCE(t.active, true) = true
          ORDER BY t.name`
      ).all();
      return json({ itens: (results || []).filter((t) => !meus.includes(Number(t.id))).map((t) => ({ id: Number(t.id), nome: t.nome, fonte: "bolsa" })) });
    }
    const meu = eq ? Number(eq.id) : 0;
    const { results } = await env.DB.prepare(
      `SELECT e.id, e.nome, u.nome AS principal
         FROM equipes_tecnicas e
         LEFT JOIN usuarios u ON u.id = e.principal_id
        WHERE e.ativo = 1 AND e.id <> ?
        ORDER BY e.nome`
    ).bind(meu).all();
    return json({
      itens: (results || []).map((e) => ({
        id: Number(e.id),
        nome: e.principal ? e.principal + " · " + e.nome : e.nome,
        fonte: "eq"
      }))
    });
  }
  if (c === "/api/tecnico/estoque/transferir" && m === "POST") {
    let b = {};
    try { b = await request.json(); } catch { return json({ erro: "Dados inválidos" }, 400); }
    await garantirTransfEstoque(env);
    const pid = parseInt(b.productId, 10);
    const qtd = estQ(String(b.qtd ?? "").replace(",", "."));
    const para = parseInt(b.paraId ?? b.paraTeamId, 10);
    const de = parseInt(b.deId, 10);
    const fonte = b.fonte === "bolsa" ? "bolsa" : "eq";
    if (!(pid > 0) || !(qtd > 0) || !(para > 0) || !(de > 0)) return json({ erro: "Informe o produto, a quantidade e o técnico." }, 400);
    if (de === para) return json({ erro: "Escolha outro técnico." }, 400);
    const quem = String(u.nome || u.login || "Técnico");
    let descricao = "", codigo = "", unidade = "UN", deNome = "", paraNome = "";
    if (fonte === "eq") {
      if (!eq || Number(eq.id) !== de) return json({ erro: "Esse estoque não é da sua equipe." }, 403);
      const dest = await env.DB.prepare(
        "SELECT e.id, e.nome, u.nome AS principal FROM equipes_tecnicas e LEFT JOIN usuarios u ON u.id = e.principal_id WHERE e.id = ? AND e.ativo = 1"
      ).bind(para).first();
      if (!dest) return json({ erro: "Técnico de destino não encontrado." }, 404);
      // reservado em OS e devolução aguardando não podem ser transferidos (senão a OS fica sem baixa e o saldo negativo)
      const livre = await estDispEq(env, de);
      const disp = Number(livre[pid]) || 0;
      if (disp + 1e-6 < qtd) return json({ erro: disp > 0 ? "Você tem " + disp + " livre para transferir (o resto está reservado em OS ou em devolução)." : "Saldo insuficiente no seu estoque." }, 400);
      const prod = await env.DB.prepare("SELECT codigo, descricao, unidade FROM produtos WHERE id = ?").bind(pid).first();
      if (!prod) return json({ erro: "Produto não encontrado." }, 404);
      descricao = prod.descricao;
      codigo = prod.codigo || "";
      unidade = prod.unidade || "UN";
      deNome = eq.nome;
      paraNome = dest.principal || dest.nome;
    } else {
      const meus = times.map((t) => Number(t.id)).filter((id) => id > 0);
      if (!meus.includes(de)) return json({ erro: "Essa bolsa não é sua." }, 403);
      const dest = await env.DB.prepare("SELECT id, name FROM public.assist_teams WHERE id = ? AND COALESCE(active, true) = true").bind(para).first();
      if (!dest) return json({ erro: "Equipe de destino não encontrada." }, 404);
      const origem = await env.DB.prepare(
        "SELECT nome, quantidade FROM public.team_stock WHERE team_id = ? AND product_id = ? AND quantidade >= ?"
      ).bind(de, pid, qtd).first();
      if (!origem) return json({ erro: "Saldo insuficiente na sua bolsa." }, 400);
      const baixa = await env.DB.prepare(
        "UPDATE public.team_stock SET quantidade = quantidade - ?, updated_at = now() WHERE team_id = ? AND product_id = ? AND quantidade >= ?"
      ).bind(qtd, de, pid, qtd).run();
      if (!baixa.meta.changes) return json({ erro: "O saldo mudou. Atualize e tente de novo." }, 409);
      const saldoOrigem = await env.DB.prepare("SELECT quantidade FROM public.team_stock WHERE team_id = ? AND product_id = ?").bind(de, pid).first();
      await env.DB.prepare(
        `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, motivo, user_name)
         VALUES (?,?,?,?,?,?,?,?)`
      ).bind(de, pid, "transferencia_saida", qtd, Number(saldoOrigem && saldoOrigem.quantidade || 0), quem, "Aguardando " + dest.name, quem).run();
      descricao = origem.nome;
      deNome = quem;
      paraNome = dest.name;
    }
    let doc = null;
    for (let t = 0; t < 3 && !doc; t++) {
      const num = await transfProxNum(env);
      const id = "tr-" + aleatorio(8);
      try {
        await env.DB.prepare(
          `INSERT INTO estoque_transferencias (id, num, produto_id, descricao, codigo, unidade, qtd, fonte, de_id, para_id, de_nome, para_nome, status, criado_em, criado_por)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(id, num, pid, descricao, codigo, unidade, qtd, fonte, de, para, deNome, paraNome, "aguardando", Date.now(), quem).run();
        doc = { id, num };
      } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; }
    }
    if (!doc) return json({ erro: "Não foi possível registrar a transferência." }, 500);
    if (fonte === "eq") {
      await env.DB.prepare(
        "INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(Date.now(), pid, qtd, "eq:" + de, "tr:" + doc.id, "transferencia", null, null, doc.id, quem, doc.num + " · para " + paraNome).run();
    }
    return json({ ok: true, num: doc.num, aguardando: paraNome });
  }
  if (c === "/api/tecnico/estoque/transferir/responder" && m === "POST") {
    let b = {};
    try { b = await request.json(); } catch { return json({ erro: "Dados inválidos" }, 400); }
    await garantirTransfEstoque(env);
    const id = String(b.id || "");
    const aceitar = b.acao !== "recusar";
    const row = await env.DB.prepare("SELECT * FROM estoque_transferencias WHERE id = ?").bind(id).first();
    if (!row) return json({ erro: "Transferência não encontrada." }, 404);
    if (row.status !== "aguardando") return json({ erro: "Esta transferência já foi " + row.status + "." }, 409);
    const souDestino = row.fonte === "eq"
      ? !!(eq && Number(eq.id) === Number(row.para_id))
      : times.some((t) => Number(t.id) === Number(row.para_id));
    if (!souDestino) return json({ erro: "Só quem recebe pode aprovar." }, 403);
    const marca = await env.DB.prepare(
      "UPDATE estoque_transferencias SET status = ?, fechado_em = ? WHERE id = ? AND status = 'aguardando'"
    ).bind(aceitar ? "aceita" : "recusada", Date.now(), row.id).run();
    if (!marca.meta.changes) return json({ erro: "Esta transferência acabou de ser alterada." }, 409);
    const qtd = estQ(row.qtd);
    const quem = String(u.nome || u.login || "Técnico");
    if (row.fonte === "eq") {
      const para = aceitar ? "eq:" + row.para_id : "eq:" + row.de_id;
      await env.DB.prepare(
        "INSERT INTO estoque_mov (quando, produto_id, qtd, de, para, tipo, os_id, os_num, doc_id, por, obs) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(Date.now(), row.produto_id, qtd, "tr:" + row.id, para, "transferencia", null, null, row.id, quem, row.num + (aceitar ? " · aceita" : " · recusada")).run();
    } else if (aceitar) {
      await env.DB.prepare(
        `INSERT INTO public.team_stock (team_id, product_id, nome, quantidade, updated_at)
         VALUES (?, ?, ?, 0, now())
         ON CONFLICT (team_id, product_id) DO UPDATE SET nome = EXCLUDED.nome`
      ).bind(row.para_id, row.produto_id, row.descricao).run();
      await env.DB.prepare(
        "UPDATE public.team_stock SET quantidade = quantidade + ?, updated_at = now() WHERE team_id = ? AND product_id = ?"
      ).bind(qtd, row.para_id, row.produto_id).run();
      const saldo = await env.DB.prepare("SELECT quantidade FROM public.team_stock WHERE team_id = ? AND product_id = ?").bind(row.para_id, row.produto_id).first();
      await env.DB.prepare(
        `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, motivo, user_name)
         VALUES (?,?,?,?,?,?,?,?)`
      ).bind(row.para_id, row.produto_id, "transferencia_entrada", qtd, Number(saldo && saldo.quantidade || 0), quem, "Aceito de " + (row.de_nome || ""), quem).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO public.team_stock (team_id, product_id, nome, quantidade, updated_at)
         VALUES (?, ?, ?, 0, now())
         ON CONFLICT (team_id, product_id) DO UPDATE SET nome = EXCLUDED.nome`
      ).bind(row.de_id, row.produto_id, row.descricao).run();
      await env.DB.prepare(
        "UPDATE public.team_stock SET quantidade = quantidade + ?, updated_at = now() WHERE team_id = ? AND product_id = ?"
      ).bind(qtd, row.de_id, row.produto_id).run();
      const saldo = await env.DB.prepare("SELECT quantidade FROM public.team_stock WHERE team_id = ? AND product_id = ?").bind(row.de_id, row.produto_id).first();
      await env.DB.prepare(
        `INSERT INTO public.team_stock_moves (team_id, product_id, tipo, quantidade, saldo_apos, tecnico_nome, motivo, user_name)
         VALUES (?,?,?,?,?,?,?,?)`
      ).bind(row.de_id, row.produto_id, "transferencia_entrada", qtd, Number(saldo && saldo.quantidade || 0), row.de_nome || "", "Recusado por " + quem, quem).run();
    }
    return json({ ok: true, status: aceitar ? "aceita" : "recusada" });
  }
  if (c === "/api/tecnico/estoque/transferencias" && m === "GET") {
    await garantirTransfEstoque(env);
    const equipe = parseInt(url.searchParams.get("equipe") || "0", 10) || 0;
    const ini = diaFiltro(url.searchParams.get("de"));
    const fim = diaFiltro(url.searchParams.get("ate"));
    let q = "SELECT * FROM estoque_transferencias WHERE 1 = 1";
    const args = [];
    if (equipe > 0) {
      q += " AND fonte = 'eq' AND (de_id = ? OR para_id = ?)";
      args.push(equipe, equipe);
    }
    if (ini) { q += " AND criado_em >= ?"; args.push(ini); }
    if (fim) { q += " AND criado_em < ?"; args.push(fim + 86400000); }
    q += " ORDER BY criado_em DESC LIMIT 200";
    const { results } = await env.DB.prepare(q).bind(...args).all();
    const { results: eqs } = await env.DB.prepare(
      `SELECT e.id, e.nome, u.nome AS principal
         FROM equipes_tecnicas e
         LEFT JOIN usuarios u ON u.id = e.principal_id
        WHERE e.ativo = 1
        ORDER BY e.nome`
    ).all();
    return json({
      equipes: (eqs || []).map((e) => ({ id: Number(e.id), nome: e.principal ? e.principal + " · " + e.nome : e.nome })),
      itens: (results || []).map((r) => ({
        id: r.id,
        num: r.num,
        qtd: Number(r.qtd),
        descricao: r.descricao || "",
        unidade: r.unidade || "UN",
        de_nome: r.de_nome || "",
        para_nome: r.para_nome || "",
        status: r.status || "",
        quando: Number(r.criado_em) || 0,
        fechado_em: Number(r.fechado_em) || null,
        criado_por: r.criado_por || ""
      }))
    });
  }
  if (c === "/api/tecnico/estoque" && m === "GET") {
    let itens = [];
    let docs = [];
    if (eq) {
      const saldo = await estSaldoLocal(env, local), res = await estReservado(env, eq.id);
      const ids = [...new Set([...Object.keys(saldo), ...Object.keys(res)].map(Number))].filter((id) => Math.max(0, saldo[id] || 0) !== 0 || res[id]);
      let prods = [];
      if (ids.length) ({ results: prods } = await env.DB.prepare("SELECT id, codigo, descricao, unidade, preco_venda FROM produtos WHERE id IN (" + ids.map(() => "?").join(",") + ")").bind(...ids).all());
      itens = prods.map((p) => ({ produto_id: p.id, codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, saldo: Math.max(0, Number(saldo[p.id]) || 0), reservado: res[p.id] ? res[p.id].qtd : 0, reservado_os: res[p.id] ? res[p.id].os : [], fonte: "eq", local_id: eq.id }));
      const nomes = { ["eq:" + eq.id]: eq.nome };
      const { results: antigos } = await env.DB.prepare("SELECT * FROM estoque_docs WHERE equipe_id = ? AND (status IN ('aguardando','divergencia') OR fechado_em > ?) ORDER BY criado_em DESC LIMIT 30").bind(eq.id, Date.now() - 7 * 864e5).all();
      docs = (antigos || []).map((r) => estDocSaida(r, nomes));
    }
    const pendentes = await saidasParaTecnico(env, u, times);
    const bolsa = await bolsaAssist(env, u, times);
    itens = itens.concat(bolsa);
    itens.sort((a, b) => String(a.descricao).localeCompare(String(b.descricao), "pt-BR"));
    try { await marcarFotosProdutos(env, itens); } catch { /* foto é opcional: a lista de estoque segue sem imagem */ }
    let transferencias = [];
    try {
      await garantirTransfEstoque(env);
      const meusEq = eq ? [Number(eq.id)] : [];
      const meusTimes = times.map((t) => Number(t.id)).filter((id) => id > 0);
      const partes = [];
      const args = [];
      if (meusEq.length) {
        partes.push("(fonte = 'eq' AND (de_id = ? OR para_id = ?))");
        args.push(meusEq[0], meusEq[0]);
      }
      if (meusTimes.length) {
        const marks = meusTimes.map(() => "?").join(",");
        partes.push("(fonte = 'bolsa' AND (de_id IN (" + marks + ") OR para_id IN (" + marks + ")))");
        args.push(...meusTimes, ...meusTimes);
      }
      if (partes.length) {
        const { results } = await env.DB.prepare(
          "SELECT * FROM estoque_transferencias WHERE status = 'aguardando' AND (" + partes.join(" OR ") + ") ORDER BY criado_em DESC"
        ).bind(...args).all();
        transferencias = (results || []).map((r) => {
          const recebo = r.fonte === "eq" ? meusEq.includes(Number(r.para_id)) : meusTimes.includes(Number(r.para_id));
          return {
            id: r.id,
            num: r.num,
            qtd: Number(r.qtd),
            descricao: r.descricao,
            unidade: r.unidade || "UN",
            de_nome: r.de_nome || "",
            para_nome: r.para_nome || "",
            lado: recebo ? "receber" : "enviada"
          };
        });
      }
    } catch { transferencias = []; }
    return json({
      equipe: { id: eq ? eq.id : (times[0] ? times[0].id : ""), nome: (eq && eq.nome) || (times[0] && times[0].nome) || "Meu estoque" },
      itens,
      docs: pendentes.concat(docs),
      transferencias,
      agora: Date.now()
    });
  }
  const rm = c.match(/^\/api\/tecnico\/estoque\/retirada\/(ed-[a-z0-9]{8,32})$/);
  if (rm && m === "POST") {
    if (!eq) return json({ erro: "Retirada não encontrada." }, 404);
    let b = {}; try { b = await request.json(); } catch {}
    const r = await env.DB.prepare("SELECT * FROM estoque_docs WHERE id = ? AND equipe_id = ? AND tipo = 'retirada'").bind(rm[1], eq.id).first();
    if (!r) return json({ erro: "Retirada não encontrada." }, 404);
    if (r.status !== "aguardando") return json({ erro: "Esta retirada já está " + r.status + "." }, 409);
    const agora = Date.now();
    if (b.acao === "divergencia") {
      const t = estTxt(b.texto, 400);
      if (!t) return json({ erro: "Descreva o que está diferente." }, 400);
      await env.DB.prepare("UPDATE estoque_docs SET status = 'divergencia', divergencia = ? WHERE id = ? AND status = 'aguardando'").bind(t, r.id).run();
      return json({ ok: true });
    }
    const up = await env.DB.prepare("UPDATE estoque_docs SET status = 'confirmada', fechado_em = ?, fechado_por = ? WHERE id = ? AND status = 'aguardando'").bind(agora, quem, r.id).run();
    if (!up.meta.changes) return json({ erro: "Esta retirada acabou de ser alterada." }, 409);
    const doc = estDocSaida(r, {});
    const ops = estMovDoc(env, doc, doc.itens, "empresa", local, "retirada", quem);
    if (ops.length) await env.DB.batch(ops);
    return json({ ok: true });
  }
  if (c === "/api/tecnico/estoque/devolucao" && m === "POST") {
    if (!eq) return json({ erro: "A devolução desta bolsa ainda não está disponível no app." }, 400);
    let b = {}; try { b = await request.json(); } catch {}
    const itens = await estItensValidos(env, b.itens);
    if (!itens.length) return json({ erro: "Informe o que você está devolvendo." }, 400);
    const livre = await estDispEq(env, eq.id);
    for (const i of itens) {
      const disp = estQ(Number(livre[i.produto_id]) || 0);
      if (i.qtd > disp + 1e-3) return json({ erro: "Você tem " + Math.max(0, disp) + " " + (i.unidade || "un").toLowerCase() + " de " + i.descricao + " para devolver." }, 400);
    }
    const d = await estCriarDoc(env, "devolucao", eq.id, itens, estTxt(b.obs, 300), quem);
    return json({ ok: true, num: d.num });
  }
  return json({ erro: "Não encontrado" }, 404);
}
async function eqDoTecnico(env, u) {
  const uid = Number(u.id);
  let eq = await env.DB.prepare("SELECT id, nome FROM equipes_tecnicas WHERE principal_id = ? AND ativo = 1 ORDER BY id LIMIT 1").bind(uid).first();
  if (eq) return eq;
  const { results } = await env.DB.prepare("SELECT id, nome, principal_id, membros FROM equipes_tecnicas WHERE ativo = 1 ORDER BY id").all();
  for (const r of results || []) {
    const ids = eqIds(r.membros);
    if (!ids.includes(Number(r.principal_id))) ids.unshift(Number(r.principal_id));
    if (ids.includes(uid)) return { id: r.id, nome: r.nome };
  }
  return null;
}
async function conferirUsoEstoque(env, u, a) {
  const n = parseInt(a.dados && a.dados.qtd, 10);
  const pid = parseInt(a.dados && a.dados.pid, 10);
  if (!(n > 0) || !(pid > 0)) return "Escolha um equipamento do seu estoque e a quantidade.";
  const fonte = a.dados && a.dados.fonte === "bolsa" ? "bolsa" : "eq";
  if (fonte === "bolsa") {
    const times = await timesAssistDoTecnico(env, u);
    if (!times.length) return "Você não tem bolsa de estoque Assist.";
    const teamId = parseInt(a.dados.local_id, 10) || Number(times[0].id);
    if (!times.some((t) => Number(t.id) === teamId)) return "Essa bolsa não é sua.";
    const row = await env.DB.prepare(
      "SELECT quantidade, nome FROM public.team_stock WHERE team_id = ? AND product_id = ?"
    ).bind(teamId, pid).first();
    const saldo = Number(row && row.quantidade) || 0;
    const reservado = await estReservadoBolsa(env, [teamId]);
    const rv = reservado[teamId + ":" + pid];
    const disp = estQ(saldo - (rv ? rv.qtd : 0));
    if (n > disp + 1e-3) return "Você tem " + Math.max(0, disp) + " disponível desse equipamento.";
    // bolsa usa product_id do Omie; pode não existir em produtos do SGO
    const p = await env.DB.prepare("SELECT descricao FROM produtos WHERE id = ?").bind(pid).first();
    const nome = txt((p && p.descricao) || (row && row.nome) || a.dados.nome, 120);
    if (!nome) return "Equipamento não encontrado no estoque.";
    a.dados.nome = nome;
    a.dados.origem = "tecnico";
    a.dados.pid = pid;
    a.dados.qtd = n;
    a.dados.fonte = "bolsa";
    a.dados.local_id = teamId;
    return null;
  }
  const eq = await eqDoTecnico(env, u);
  if (!eq) return "Você não pertence a nenhuma equipe técnica ativa.";
  const livre = await estDispEq(env, eq.id);
  const disp = Number(livre[pid]) || 0;
  if (n > disp + 1e-3) return "Você tem " + Math.max(0, disp) + " disponível desse equipamento.";
  const p = await env.DB.prepare("SELECT descricao FROM produtos WHERE id = ?").bind(pid).first();
  if (!p) return "Equipamento não encontrado no estoque.";
  a.dados.nome = p.descricao;
  a.dados.origem = "tecnico";
  a.dados.pid = pid;
  a.dados.qtd = n;
  a.dados.fonte = "eq";
  a.dados.local_id = eq.id;
  return null;
}
var VIA_PAGINA = "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex, nofollow\"><meta name=\"theme-color\" content=\"#141414\"><link rel=\"icon\" href=\"/img/logo-ancora.png\"><title>Via do cliente · Âncora Segurança</title></head><body style=\"margin:0;font:15px system-ui,sans-serif\"><p id=\"vc-car\" style=\"padding:28px\">Carregando a via do cliente…</p><script>/* Via do cliente da OS · montagem, PDF e página pública · v26\r\n   Usado na tela de OS (botões da via) e na página pública /v/<link> que o cliente abre.\r\n   Mostra só o que o cliente precisa: atendimento, tempo no local, produtos, valor fechado,\r\n   resolução, fotos e assinatura. Não mostra histórico interno nem motivo de ajuste. */\r\n(function () {\r\n  \"use strict\";\r\n  var H2P = \"https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js\";\r\n  function esc(s) { return String(s == null ? \"\" : s).replace(/[&<>\"']/g, function (c) { return { \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\", \"'\": \"&#39;\" }[c]; }); }\r\n  function brl(v) { return (Number(v) || 0).toLocaleString(\"pt-BR\", { style: \"currency\", currency: \"BRL\" }); }\r\n  function p2(n) { return (n < 10 ? \"0\" : \"\") + n; }\r\n  var TZ = { timeZone: \"America/Sao_Paulo\" };\r\n  function data(ms) { try { return new Date(ms).toLocaleDateString(\"pt-BR\", TZ); } catch (e) { var d = new Date(ms); return p2(d.getDate()) + \"/\" + p2(d.getMonth() + 1) + \"/\" + d.getFullYear(); } }\r\n  function hora(ms) { try { return new Date(ms).toLocaleTimeString(\"pt-BR\", { timeZone: \"America/Sao_Paulo\", hour: \"2-digit\", minute: \"2-digit\" }); } catch (e) { var d = new Date(ms); return p2(d.getHours()) + \":\" + p2(d.getMinutes()); } }\r\n  function dataIso(s) { var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(s || \"\"); return m ? m[3] + \"/\" + m[2] + \"/\" + m[1] : \"\"; }\r\n  function durTxt(min) { min = Math.max(0, Math.round(min || 0)); var h = Math.floor(min / 60), m = min % 60; return h ? h + \" h\" + (m ? \" \" + p2(m) + \" min\" : \"\") : m + \" min\"; }\r\n  function qtdTxt(q) { var s = String(q == null ? \"\" : q).trim(); return s.replace(/x$/i, \"\"); }\r\n  function tipoTxt(c) {\r\n    if (c.tipo === \"ret\" || c.tipo === \"gar\") return (c.tipo === \"ret\" ? \"Retrabalho\" : \"Garantia\") + (c.vinculo && c.vinculo.origemNum ? \" da OS \" + c.vinculo.origemNum : \"\") + (c.sub ? \" · \" + c.sub : \"\");\r\n    if (c.tipo === \"prev\") return \"Manutenção preventiva\" + (c.sub ? \" · \" + c.sub : \"\");\r\n    if (c.tipo === \"manut\") return \"Manutenção\" + (c.sub ? \" · \" + c.sub : \"\");\r\n    if (c.tipo === \"monit\") return \"Monitoramento\" + (c.sub ? \" · \" + c.sub : \"\");\r\n    if (c.tipo === \"visita\") return \"Visita técnica / orçamento\";\r\n    return \"Instalação\";\r\n  }\r\n  function docCampo(c) {\r\n    var raw = String(c.documento || c.cpf || c.cnpj || \"\").trim();\r\n    var d = raw.replace(/\\D+/g, \"\");\r\n    if (!raw) return { label: \"CPF/CNPJ\", valor: \"—\" };\r\n    if (d.length === 14) return { label: \"CNPJ\", valor: d.replace(/^(\\d{2})(\\d{3})(\\d{3})(\\d{4})(\\d{2})$/, \"$1.$2.$3/$4-$5\") };\r\n    if (d.length === 11) return { label: \"CPF\", valor: d.replace(/^(\\d{3})(\\d{3})(\\d{3})(\\d{2})$/, \"$1.$2.$3-$4\") };\r\n    return { label: \"CPF/CNPJ\", valor: raw };\r\n  }\r\n\r\n  function visitas(c) {\r\n    var v = (c.fech && c.fech.visitas && c.fech.visitas.length ? c.fech.visitas : (c.visitas || [])).filter(function (x) { return x && x.ci; });\r\n    if (!v.length && c.ci) v = [{ ci: c.ci, co: c.co, pausaMs: c.pausaMs }];\r\n    return v.map(function (x) { return { ci: x.ci, co: x.co, min: x.min != null ? x.min : (x.co ? Math.max(0, x.co - x.ci - (Number(x.pausaMs) || 0)) / 6e4 : 0) }; });\r\n  }\r\n  function chave(s) { return String(s || \"\").normalize(\"NFD\").replace(/[\\u0300-\\u036f]/g, \"\").toLowerCase().replace(/[^a-z0-9]+/g, \" \").trim(); }\r\n  function qtdNum(q) { var n = parseFloat(String(q == null ? \"\" : q).replace(\",\", \".\").replace(/x$/i, \"\")); return isFinite(n) ? n : 0; }\r\n  function acharPreco(tabela, nome) {\r\n    var k = chave(nome);\r\n    if (!k) return null;\r\n    if (tabela[k]) return tabela[k];\r\n    var keys = Object.keys(tabela), i, hit = null;\r\n    for (i = 0; i < keys.length; i++) {\r\n      if (keys[i] === k || keys[i].indexOf(k + \" \") === 0 || k.indexOf(keys[i] + \" \") === 0) { if (hit) return null; hit = tabela[keys[i]]; }\r\n    }\r\n    return hit;\r\n  }\r\n  function produtos(c) {\r\n    var tabela = {};\r\n    (c.produtosVia || c.produtosOrc || []).forEach(function (p) { if (p && p.nome) tabela[chave(p.nome)] = p; });\r\n    return (c.itens || []).map(function (t) {\r\n      var q = t.st === \"aplicado\" && t.usado != null && t.usado !== \"\" ? t.usado : t.qtd;\r\n      var qn = qtdNum(q);\r\n      var via = acharPreco(tabela, t.nome);\r\n      var unit = t.preco != null && t.preco !== \"\" ? Number(t.preco) : via && via.preco != null ? Number(via.preco) : null;\r\n      var total = unit != null && isFinite(unit) ? Math.round(qn * unit * 100) / 100 : null;\r\n      return { qtd: qtdTxt(q), nome: t.nome, preco: unit != null && isFinite(unit) ? unit : null, total: total };\r\n    }).filter(function (t) { return t.nome && String(t.qtd) !== \"0\"; });\r\n  }\r\n\r\n  function partes(c, opts) {\r\n    opts = opts || {};\r\n    var f = c.fech || {}, rel = c.rel || {}, V = visitas(c), P = produtos(c);\r\n    var minutos = f.minutos != null ? f.minutos : V.reduce(function (s, v) { return s + (v.min || 0); }, 0);\r\n    var fotos = (rel.fotos || []).filter(function (u) { return String(u).charAt(0) === \"/\"; });\r\n    var mo = (f.mo || []).filter(function (x) { return x.qtd > 0; });\r\n    var valor = f.valorMO != null ? f.valorMO : null;\r\n    var somaMO = mo.reduce(function (s, x) { return s + x.qtd * (x.preco || 0); }, 0);\r\n    var tecnicos = (f.pessoas && f.pessoas.length ? f.pessoas.join(\", \") : \"\") || c.tecnico || \"—\";\r\n    var aux = f.auxiliar || c.auxiliar;\r\n    var quando = c.finDate ? dataIso(c.finDate) : (f.quando ? data(f.quando) : data(Date.now()));\r\n    var css = \"@page{size:A4;margin:12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}\" +\r\n      \"body{margin:0;font:12px/1.45 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#141414}\" +\r\n      \".top{display:flex;align-items:center;gap:14px;border-bottom:4px solid #FFD200;padding-bottom:10px}.top img{width:58px;height:58px;object-fit:contain}\" +\r\n      \".top .emp{flex:1}.top .emp b{display:block;font-size:17px;letter-spacing:.3px}.top .emp span{color:#555;font-size:11px}\" +\r\n      \".top .os{text-align:right}.top .os .k{display:inline-block;background:#141414;color:#FFD200;font-weight:800;font-size:10.5px;letter-spacing:.6px;text-transform:uppercase;padding:3px 8px;border-radius:4px}\" +\r\n      \".top .os .n{font-size:20px;font-weight:800;margin-top:4px}.top .os .d{color:#555;font-size:11px}\" +\r\n      \"h2{font-size:11px;letter-spacing:.7px;text-transform:uppercase;color:#141414;margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid #ddd}\" +\r\n      \".g{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px}.g .l{font-size:9.5px;letter-spacing:.5px;text-transform:uppercase;color:#666}.g .v{font-weight:600}\" +\r\n      \"table{width:100%;border-collapse:collapse}th{font-size:9.5px;letter-spacing:.5px;text-transform:uppercase;color:#666;text-align:left;font-weight:600;padding:4px 6px;border-bottom:1px solid #ccc}\" +\r\n      \"td{padding:5px 6px;border-bottom:1px solid #eee;vertical-align:top}td.n,th.n{text-align:right;white-space:nowrap}td.q{width:60px;font-weight:700}\" +\r\n      \".tot{display:flex;justify-content:space-between;align-items:center;background:#141414;color:#fff;border-radius:6px;padding:9px 12px;margin-top:8px}.tot b{color:#FFD200;font-size:17px}\" +\r\n      \".tempo{display:flex;justify-content:space-between;background:#f4f4f0;border-radius:6px;padding:7px 10px;margin-top:6px;font-weight:600}\" +\r\n      \".rel{white-space:pre-wrap;background:#f7f7f3;border-left:3px solid #FFD200;padding:8px 10px;border-radius:0 6px 6px 0}\" +\r\n      \".fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.fotos img{width:100%;height:150px;object-fit:cover;border-radius:6px;border:1px solid #ddd;display:block}\" +\r\n      \".ass{display:grid;grid-template-columns:1.3fr 1fr;gap:24px;margin-top:6px;align-items:end;break-inside:avoid}\" +\r\n      \".ass .cx{border-bottom:1.5px solid #141414;height:90px;display:flex;align-items:flex-end;justify-content:center}.ass .cx img{max-height:86px;max-width:100%}\" +\r\n      \".ass .leg{font-size:10.5px;color:#444;margin-top:4px}.vazio{color:#777;font-style:italic}\" +\r\n      \".rod{margin-top:18px;border-top:1px solid #ddd;padding-top:6px;font-size:10px;color:#666;display:flex;justify-content:space-between;gap:10px}\" +\r\n      \"section{break-inside:avoid}.quebra{break-inside:auto}\" +\r\n      \".folha{max-width:186mm;margin:0 auto;background:#fff}\" +\r\n      \"@media screen{body{background:#ecece8}.folha{padding:14mm 12mm;margin:16px auto;box-shadow:0 2px 14px #0000001f;border-radius:4px}}\" +\r\n      \".vbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#141414;color:#fff;padding:10px 16px;border-bottom:4px solid #FFD200}.vbar .t{flex:1;min-width:180px;font-weight:700}.vbar .t small{display:block;font-weight:500;color:#bdbdb5}\" +\r\n      \".vbar button{font:700 14px Inter,system-ui,sans-serif;min-height:44px;padding:0 16px;border-radius:9px;border:0;cursor:pointer;background:#fff;color:#141414}.vbar button.y{background:#FFD200}.vbar button:focus-visible{outline:3px solid #FFD200;outline-offset:2px}.vbar button:disabled{opacity:.55;cursor:wait}\" +\r\n      \"@media print{.vbar{display:none}body{background:#fff}.folha{padding:0;margin:0;box-shadow:none;max-width:none}}\" +\r\n      \"@media screen and (max-width:640px){.folha{padding:16px 14px;margin:0;border-radius:0;box-shadow:none}.g{grid-template-columns:1fr 1fr}.top{flex-wrap:wrap}.top .os{text-align:left;width:100%}.fotos{grid-template-columns:1fr 1fr}.fotos img{height:120px}.ass{grid-template-columns:1fr}td,th{padding:5px 4px}}\";\r\n    var h = '<div class=\"folha\">';\r\n    h += '<div class=\"top\"><img src=\"/img/logo-ancora.png\" alt=\"\"><div class=\"emp\"><b>ÂNCORA SEGURANÇA</b><span>Portaria remota · monitoramento · segurança eletrônica</span></div>' +\r\n      '<div class=\"os\"><span class=\"k\">Via do cliente</span><div class=\"n\">OS Nº ' + esc(c.num) + '</div><div class=\"d\">Finalizada em ' + esc(quando) + '</div></div></div>';\r\n    var doc = docCampo(c);\r\n    h += '<section><h2>Cliente e serviço</h2><div class=\"g\">' +\r\n      '<div><div class=\"l\">Cliente</div><div class=\"v\">' + esc(c.cliente || \"—\") + '</div></div>' +\r\n      '<div><div class=\"l\">' + esc(doc.label) + '</div><div class=\"v\">' + esc(doc.valor) + '</div></div>' +\r\n      '<div><div class=\"l\">Cidade</div><div class=\"v\">' + esc(c.cidade || \"—\") + '</div></div>' +\r\n      '<div><div class=\"l\">Tipo de atendimento</div><div class=\"v\">' + esc(tipoTxt(c)) + '</div></div>' +\r\n      '<div style=\"grid-column:span 2\"><div class=\"l\">Serviço</div><div class=\"v\">' + esc(c.servico || \"—\") + '</div></div>' +\r\n      '<div><div class=\"l\">Orçamento</div><div class=\"v\">' + esc((c.orcamento && c.orcamento.num) || c.orc || \"—\") + '</div></div>' +\r\n      '</div></section>';\r\n    h += '<section><h2>Atendimento no local</h2><div class=\"g\" style=\"margin-bottom:6px\">' +\r\n      '<div><div class=\"l\">Equipe técnica</div><div class=\"v\">' + esc(c.tecnico || \"—\") + '</div></div>' +\r\n      '<div><div class=\"l\">Técnico(s)</div><div class=\"v\">' + esc(tecnicos) + '</div></div>' +\r\n      '<div><div class=\"l\">Auxiliar</div><div class=\"v\">' + esc(aux || \"—\") + '</div></div></div>';\r\n    if (V.length) {\r\n      h += '<table><tr><th>Data</th><th>Chegada</th><th>Saída</th><th class=\"n\">Tempo</th></tr>' + V.map(function (v) {\r\n        return \"<tr><td>\" + data(v.ci) + \"</td><td>\" + hora(v.ci) + \"</td><td>\" + (v.co ? hora(v.co) : \"—\") + '</td><td class=\"n\">' + (v.co ? durTxt(v.min) : \"—\") + \"</td></tr>\";\r\n      }).join(\"\") + \"</table>\";\r\n    }\r\n    h += '<div class=\"tempo\"><span>Tempo total no local</span><span>' + (minutos > 0 ? durTxt(minutos) : \"—\") + \"</span></div></section>\";\r\n    h += '<section><h2>O que foi feito</h2><div class=\"rel\">' + (rel.texto ? esc(rel.texto) : '<span class=\"vazio\">Sem descrição registrada.</span>') + \"</div></section>\";\r\n    var comPreco = P.some(function (t) { return t.total != null; });\r\n    h += '<section class=\"quebra\"><h2>Produtos utilizados</h2>' + (P.length\r\n      ? '<table><tr><th>Qtd</th><th>Produto</th>' + (comPreco ? '<th class=\"n\">Valor unit.</th><th class=\"n\">Total</th>' : \"\") + \"</tr>\" + P.map(function (t) {\r\n        return '<tr><td class=\"q\">' + esc(t.qtd) + \"</td><td>\" + esc(t.nome) + \"</td>\" + (comPreco ? '<td class=\"n\">' + (t.preco != null ? brl(t.preco) : \"—\") + '</td><td class=\"n\">' + (t.total != null ? brl(t.total) : \"—\") + \"</td>\" : \"\") + \"</tr>\";\r\n      }).join(\"\") + \"</table>\"\r\n      : '<div class=\"vazio\">Nenhum produto utilizado neste atendimento.</div>') + \"</section>\";\r\n    h += '<section><h2>Valor do atendimento</h2>';\r\n    if (mo.length) {\r\n      h += '<table><tr><th>Mão de obra</th><th class=\"n\">Qtd</th><th class=\"n\">Valor unit.</th><th class=\"n\">Total</th></tr>' + mo.map(function (x) {\r\n        return \"<tr><td>\" + esc(x.descricao) + '</td><td class=\"n\">' + esc(x.qtd) + \" \" + esc(String(x.unidade || \"\").toLowerCase()) + '</td><td class=\"n\">' + brl(x.preco) + '</td><td class=\"n\">' + brl(x.qtd * (x.preco || 0)) + \"</td></tr>\";\r\n      }).join(\"\") + (valor != null && Math.abs(valor - somaMO) > 0.009 ? '<tr><td colspan=\"3\">Ajuste no fechamento</td><td class=\"n\">' + brl(valor - somaMO) + \"</td></tr>\" : \"\") + \"</table>\";\r\n    }\r\n    var matTodos = (f.mat || []).filter(function (x) { return x && x.qtd > 0; });\r\n    var nomesProd = {};\r\n    if (comPreco) P.forEach(function (t) { if (t.total != null) nomesProd[chave(t.nome)] = 1; });\r\n    var mat = comPreco ? matTodos.filter(function (x) { return !nomesProd[chave(x.descricao)]; }) : matTodos;\r\n    if (mat.length) {\r\n      h += '<table style=\"margin-top:6px\"><tr><th>Material</th><th class=\"n\">Qtd</th><th class=\"n\">Valor unit.</th><th class=\"n\">Total</th></tr>' + mat.map(function (x) {\r\n        return \"<tr><td>\" + esc(x.descricao) + '</td><td class=\"n\">' + esc(x.qtd) + '</td><td class=\"n\">' + brl(x.preco) + '</td><td class=\"n\">' + brl(x.qtd * (x.preco || 0)) + \"</td></tr>\";\r\n      }).join(\"\") + \"</table>\";\r\n    }\r\n    var somaProd = P.reduce(function (s, t) { return s + (t.total || 0); }, 0);\r\n    var descProd = comPreco ? Math.min(somaProd, Math.max(0, Number(c.descontoProd) || 0)) : 0;\r\n    var somaMat = mat.reduce(function (t, x) { return t + x.qtd * (x.preco || 0); }, 0);\r\n    var baseMO = valor != null ? valor : mo.length ? somaMO : null;\r\n    if (comPreco) {\r\n      h += '<div class=\"tempo\"><span>Produtos</span><span>' + brl(somaProd) + \"</span></div>\";\r\n      if (descProd > 0.009) h += '<div class=\"tempo\"><span>Desconto do orçamento</span><span>− ' + brl(descProd) + \"</span></div>\";\r\n    }\r\n    var total = comPreco ? Math.round(((baseMO || 0) + somaProd - descProd + somaMat) * 100) / 100 : f.valorTotal != null ? f.valorTotal : valor != null ? valor + somaMat : null;\r\n    h += total != null ? '<div class=\"tot\"><span>Valor fechado do atendimento</span><b>' + brl(total) + \"</b></div>\" : '<div class=\"vazio\">Valor não informado no fechamento.</div>';\r\n    h += \"</section>\";\r\n    if (fotos.length) h += '<section class=\"quebra\"><h2>Fotos do local</h2><div class=\"fotos\">' + fotos.map(function (u, i) { return '<img src=\"' + esc(u) + '\" alt=\"Foto ' + (i + 1) + '\">'; }).join(\"\") + \"</div></section>\";\r\n    var assImg = rel.assinatura && String(rel.assinatura).charAt(0) === \"/\" ? rel.assinatura : \"\";\r\n    h += '<section><h2>Recebimento do serviço</h2><div class=\"ass\"><div><div class=\"cx\">' + (assImg ? '<img src=\"' + esc(assImg) + '\" alt=\"Assinatura do cliente\">' : \"\") + '</div><div class=\"leg\">Assinatura do cliente' +\r\n      (rel.assinNome ? \" · \" + esc(rel.assinNome) : \" · nome legível: ______________________________\") + (assImg && rel.quando ? \" · \" + esc(rel.quando) : \"\") + '</div></div>' +\r\n      '<div><div class=\"cx\" style=\"height:40px\"><b style=\"font-size:12px\">' + esc(tecnicos) + '</b></div><div class=\"leg\">Técnico responsável</div></div></div></section>';\r\n    h += '<div class=\"rod\"><span>Âncora Segurança · atendimento@ancoraseguranca.com.br</span><span>Documento emitido em ' + data(Date.now()) + \" \" + hora(Date.now()) + \"</span></div>\";\r\n    return { titulo: \"OS-\" + c.num + \" · via do cliente\", css: css, corpo: h + \"</div>\" };\r\n  }\r\n\r\n\r\n  function montar(c, opts) {\r\n    var p = partes(c, opts);\r\n    return '<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>' + esc(p.titulo) + \"</title><style>\" + p.css + \"</style></head><body>\" + p.corpo + \"</body></html>\";\r\n  }\r\n  function nomeArquivo(c) {\r\n    var cli = String(c.cliente || \"cliente\").replace(/[\\\\/:*?\"<>|]/g, \"\").replace(/\\s+/g, \" \").trim().slice(0, 80);\r\n    return (\"OS-\" + c.num + \" - \" + cli + \" - via do cliente\").slice(0, 120) + \".pdf\";\r\n  }\r\n  function lib(win) {\r\n    if (win.html2pdf) return Promise.resolve();\r\n    return new Promise(function (ok, erro) {\r\n      var s = win.document.createElement(\"script\"); s.src = H2P;\r\n      s.onload = function () { win.html2pdf ? ok() : erro(new Error(\"gerador de PDF indisponível\")); };\r\n      s.onerror = function () { erro(new Error(\"não foi possível carregar o gerador de PDF (verifique a internet)\")); };\r\n      win.document.head.appendChild(s);\r\n    });\r\n  }\r\n  function imagens(doc) {\r\n    return Promise.all([].slice.call(doc.images).map(function (im) {\r\n      return im.complete ? 0 : new Promise(function (ok) { im.onload = im.onerror = ok; setTimeout(ok, 8000); });\r\n    }));\r\n  }\r\n  /* Gera e baixa o PDF a partir da folha já desenhada na janela \"win\" */\r\n  function pdf(win, nome) {\r\n    var doc = win.document, folha = doc.querySelector(\".folha\");\r\n    return imagens(doc).then(function () { return lib(win); }).then(function () {\r\n      /* as opções são criadas dentro da própria janela: o html2pdf recusa listas vindas de outra janela */\r\n      var o = win.JSON.parse(JSON.stringify({\r\n        margin: [10, 10, 10, 10], filename: nome,\r\n        image: { type: \"jpeg\", quality: 0.92 },\r\n        html2canvas: { scale: 2, useCORS: true, backgroundColor: \"#ffffff\", windowWidth: 820 },\r\n        jsPDF: { unit: \"mm\", format: \"a4\", orientation: \"portrait\" },\r\n        pagebreak: { mode: [\"css\", \"legacy\"], avoid: [\"section:not(.quebra)\", \"tr\", \".fotos img\", \".ass\", \".tot\", \".tempo\"] }\r\n      }));\r\n      o.html2canvas.onclone = function (d) { d.documentElement.style.background = d.body.style.background = \"#fff\"; var f = d.querySelector(\".folha\"); if (f) f.style.cssText = \"padding:0;margin:0;box-shadow:none;max-width:186mm;border-radius:0;background:#fff\"; };\r\n      return win.html2pdf().set(o).from(folha).save();\r\n    });\r\n  }\r\n  /* Desenha a via numa janela escondida de largura fixa e baixa o PDF (mesmo layout no celular e no computador) */\r\n  function baixarPdf(c) {\r\n    var velho = document.getElementById(\"via-pdf-frame\");\r\n    if (velho) velho.remove();\r\n    var fr = document.createElement(\"iframe\");\r\n    fr.id = \"via-pdf-frame\"; fr.setAttribute(\"aria-hidden\", \"true\"); fr.tabIndex = -1;\r\n    fr.style.cssText = \"position:fixed;left:-10000px;top:0;width:820px;height:1200px;border:0\";\r\n    document.body.appendChild(fr);\r\n    var d = fr.contentWindow.document;\r\n    d.open(); d.write(montar(c)); d.close();\r\n    return pdf(fr.contentWindow, nomeArquivo(c)).then(function (r) { setTimeout(function () { fr.remove(); }, 1500); return r; }, function (e) { fr.remove(); throw e; });\r\n  }\r\n  /* Página pública: desenha a via com a barra de ações (baixar PDF / imprimir) */\r\n  function abrirPublica(c) {\r\n    var p = partes(c, { publico: true });\r\n    document.title = p.titulo + \" · Âncora Segurança\";\r\n    var st = document.createElement(\"style\"); st.textContent = p.css; document.head.appendChild(st);\r\n    document.body.innerHTML = '<div class=\"vbar\" data-html2canvas-ignore=\"true\"><div class=\"t\">Via do cliente · OS ' + esc(c.num) + \"<small>\" + esc(c.cliente || \"\") + '</small></div><button type=\"button\" class=\"y\" id=\"vb-pdf\">Baixar PDF</button><button type=\"button\" id=\"vb-print\">Imprimir</button></div>' + p.corpo;\r\n    document.getElementById(\"vb-print\").onclick = function () { window.print(); };\r\n    var bt = document.getElementById(\"vb-pdf\");\r\n    bt.onclick = function () {\r\n      bt.disabled = true; bt.textContent = \"Gerando PDF…\";\r\n      baixarPdf(c).catch(function (e) { alert(\"Não foi possível gerar o PDF: \" + e.message + \". Use o botão Imprimir e escolha “Salvar como PDF”.\"); })\r\n        .then(function () { bt.disabled = false; bt.textContent = \"Baixar PDF\"; });\r\n    };\r\n  }\r\n  window.sgoVia = { partes: partes, montar: montar, nomeArquivo: nomeArquivo, pdf: pdf, baixarPdf: baixarPdf, abrirPublica: abrirPublica };\r\n})();</script><script>(function(){var u=location.pathname.replace(/\\/$/,\"\")+\"/dados\";fetch(u,{credentials:\"omit\",cache:\"no-store\"}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(c){window.sgoVia.abrirPublica(c)}).catch(function(){document.getElementById(\"vc-car\").textContent=\"Esta via não está disponível. Fale com a Âncora Segurança: atendimento@ancoraseguranca.com.br\"})})();</script></body></html>";
var VIA_INDISP = "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>Via não disponível · Âncora Segurança</title></head><body style=\"margin:0;font:16px/1.5 system-ui,sans-serif;background:#f3f3ef;color:#141414\"><div style=\"max-width:520px;margin:12vh auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 0 0 1px #0000000f;border-top:6px solid #FFD200\"><img src=\"/img/logo-ancora.png\" alt=\"Âncora Segurança\" width=\"64\" height=\"64\"><h1 style=\"font-size:20px;margin:12px 0 6px\">Via não disponível</h1><p style=\"margin:0;color:#3d3d3d\">Este link não está mais disponível. Fale com a Âncora Segurança pelo e-mail atendimento@ancoraseguranca.com.br.</p></div></body></html>";

// src/config.js · v27 — Configurações: integrações (chaves cifradas), chaves de acesso à API do SGO e banco de dados
var CFG_CATALOGO = [
  { tipo: "omie", nome: "Omie (ERP)", grupo: "Faturamento", desc: "Enviar a OS executada para faturar, separando produtos e serviços. As consultas continuam sempre no banco do SGO.", docs: "https://developer.omie.com.br/",
    campos: [{ k: "app_key", rot: "App Key", segredo: true }, { k: "app_secret", rot: "App Secret", segredo: true }] },
  { tipo: "moni", nome: "Moni (software de monitoramento)", grupo: "Monitoramento", desc: "Receber comandos e eventos do Moni (abrir OS, ticket, etc.) e, se precisar, consultar o Moni. Para o Moni chamar o SGO, crie uma chave de acesso em “Chaves de acesso à API do SGO”.",
    campos: [{ k: "url", rot: "Endereço do servidor do Moni", ph: "https://..." }, { k: "usuario", rot: "Usuário" }, { k: "senha", rot: "Senha", segredo: true }, { k: "token", rot: "Token da API do Moni", segredo: true }] },
  { tipo: "whatsapp", nome: "WhatsApp Business (API oficial da Meta)", grupo: "Atendimento", desc: "Enviar e receber mensagens pelo número oficial da empresa (agente do site, avisos de OS e da via do cliente).", docs: "https://developers.facebook.com/docs/whatsapp/cloud-api",
    campos: [{ k: "phone_number_id", rot: "Phone Number ID" }, { k: "waba_id", rot: "WhatsApp Business Account ID" }, { k: "token", rot: "Token de acesso permanente", segredo: true }, { k: "verify_token", rot: "Verify token do webhook", segredo: true }] },
  { tipo: "meta-leads", nome: "Meta Lead Ads (Facebook e Instagram)", grupo: "Comercial", desc: "Trazer os leads dos formulários de anúncio direto para Comercial › Leads.", docs: "https://developers.facebook.com/docs/marketing-api/guides/lead-ads",
    campos: [{ k: "app_id", rot: "App ID" }, { k: "page_id", rot: "ID da página" }, { k: "app_secret", rot: "App Secret", segredo: true }, { k: "page_token", rot: "Token da página", segredo: true }, { k: "verify_token", rot: "Verify token do webhook", segredo: true }] },
  { tipo: "email", nome: "E-mail de envio", grupo: "Atendimento", desc: "Enviar e-mails do sistema (via do cliente, propostas, avisos).",
    campos: [{ k: "provedor", rot: "Provedor", ph: "Resend, SendGrid, SMTP…" }, { k: "remetente", rot: "Remetente", ph: "atendimento@ancoraseguranca.com.br" }, { k: "api_key", rot: "Chave da API / senha SMTP", segredo: true }] }
];
var CFG_ESCOPOS = { ping: "Testar a conexão", "os:criar": "Abrir OS", "tickets:criar": "Abrir ticket", "eventos:receber": "Enviar eventos (alarmes, status)", "leads:criar": "Criar lead" };
async function cfgChave(env) {
  if (!env.VOIP_KEY) throw new Error("Chave de criptografia do servidor ausente.");
  const base = await crypto.subtle.importKey("raw", b64(env.VOIP_KEY), "HKDF", false, ["deriveKey"]);
  const te = new TextEncoder();
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: te.encode("sgo-config"), info: te.encode("integracoes-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cfgCifrar(env, texto) {
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cfgChave(env), new TextEncoder().encode(texto));
  return voipB64(iv) + "." + voipB64(new Uint8Array(ct));
}
async function cfgDecifrar(env, enc) {
  const [iv, ct] = String(enc || "").split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(iv) }, await cfgChave(env), b64(ct)));
}
// uso futuro pelas integrações: await cfgSegredo(env, "omie", "app_key")
async function cfgSegredo(env, id, campo) {
  const r = await env.DB.prepare("SELECT segredos FROM integracoes WHERE id = ?").bind(id).first();
  if (!r) return null;
  const s = JSON.parse(r.segredos || "{}");
  return s[campo] ? cfgDecifrar(env, s[campo]) : null;
}
async function cfgSha(t) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function cfgTxt(v, n) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n); }
async function cfgAudit(env, u, doc, acao) {
  try { await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "config", doc, null, String(acao).slice(0, 300)).run(); } catch (e) {}
}
function cfgSaida(r) {
  const dicas = JSON.parse(r.dicas || "{}"), seg = JSON.parse(r.segredos || "{}"), seg2 = {};
  for (const k of new Set([...Object.keys(seg), ...Object.keys(dicas)])) if (seg[k]) seg2[k] = Object.assign({ definido: true }, dicas[k] || {});
  return { id: r.id, nome: r.nome, tipo: r.tipo, ativo: !!r.ativo, config: JSON.parse(r.config || "{}"), campos: JSON.parse(r.campos || "null"), segredos: seg2, obs: r.obs, atualizado_em: r.atualizado_em, atualizado_por: r.atualizado_por };
}

// ---------- banco de dados ----------
var CFG_OCULTAS = { sessoes: "*", usuarios: ["senha_hash", "senha_salt", "senha_iter"], voip_contas: ["senha_enc"], os_via_links: ["token"], integracoes: ["segredos"], api_tokens: ["hash"] };
function cfgOculta(t, col, linha) {
  const o = CFG_OCULTAS[t];
  if (o === "*" || (o && o.includes(col))) return true;
  if ((t === "crm_config" || t === "voip_config") && col === "valor" && linha && /token|segredo|secret|senha|key/i.test(String(linha.chave || ""))) return true;
  return false;
}
function cfgMascarar(t, linha) { const o = {}; for (const k of Object.keys(linha)) o[k] = cfgOculta(t, k, linha) && linha[k] != null && linha[k] !== "" ? "[protegido]" : linha[k]; return o; }
async function cfgTabelas(env) {
  const { results } = await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name").all();
  return results;
}
async function cfgSqlDump(env, tabelas) {
  const q = (v) => v == null ? "NULL" : typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
  let out = "-- SGO Âncora · exportação do banco (SQLite / Cloudflare D1)\n-- Gerado em " + new Date().toISOString() + "\n-- Campos sensíveis (senhas, tokens, chaves) saem como [protegido]; a tabela sessoes não é exportada.\nPRAGMA foreign_keys = OFF;\nBEGIN TRANSACTION;\n";
  for (const t of tabelas) {
    if (CFG_OCULTAS[t.name] === "*") continue;
    out += "\n-- Tabela " + t.name + "\n" + t.sql + ";\n";
    const { results } = await env.DB.prepare('SELECT * FROM "' + t.name + '"').all();
    for (const r of results) { const m = cfgMascarar(t.name, r), ks = Object.keys(m); out += 'INSERT INTO "' + t.name + '" (' + ks.map((k) => '"' + k + '"').join(", ") + ") VALUES (" + ks.map((k) => q(m[k])).join(", ") + ");\n"; }
  }
  const nomes = tabelas.filter((t) => CFG_OCULTAS[t.name] !== "*").map((t) => t.name);
  const { results: idx } = await env.DB.prepare("SELECT tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all();
  out += "\n-- Índices\n" + idx.filter((i) => nomes.includes(i.tbl_name)).map((i) => i.sql + ";").join("\n") + "\nCOMMIT;\n";
  return out;
}
function cfgCsv(linhas) {
  if (!linhas.length) return "﻿";
  const ks = Object.keys(linhas[0]);
  const c = (v) => { v = v == null ? "" : String(v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return "﻿" + [ks.join(";")].concat(linhas.map((r) => ks.map((k) => c(r[k])).join(";"))).join("\r\n");
}

// ---------- rotas /api/config/... (somente administradores) ----------
async function configRotas(request, env, url, u) {
  if (!ehAdmin(u)) return json({ erro: "Configurações: disponível só para administradores." }, 403);
  const c = url.pathname, m = request.method, quem = String(u.nome || u.login);
  if (c === "/api/config/integracoes" && m === "GET") {
    const { results } = await env.DB.prepare("SELECT * FROM integracoes ORDER BY nome").all();
    const { results: tk } = await env.DB.prepare("SELECT id, nome, integracao, prefixo, escopos, ativo, criado_em, criado_por, ultimo_uso, ultimo_ip, revogado_em, revogado_por FROM api_tokens ORDER BY criado_em DESC").all();
    return json({ catalogo: CFG_CATALOGO, escopos: CFG_ESCOPOS, itens: results.map(cfgSaida), tokens: tk.map((t) => Object.assign(t, { escopos: JSON.parse(t.escopos || "[]"), ativo: !!t.ativo })), base: url.origin, cripto: !!env.VOIP_KEY });
  }
  const im = c.match(/^\/api\/config\/integracoes\/([a-z0-9-]{2,40})$/);
  if (im && (m === "PUT" || m === "DELETE")) {
    const id = im[1], cat = CFG_CATALOGO.find((x) => x.tipo === id), atual = await env.DB.prepare("SELECT * FROM integracoes WHERE id = ?").bind(id).first();
    if (m === "DELETE") {
      if (!atual) return json({ ok: true });
      await env.DB.prepare("DELETE FROM integracoes WHERE id = ?").bind(id).run();
      await cfgAudit(env, u, id, "Integração " + atual.nome + (cat ? " zerada (chaves apagadas)" : " excluída"));
      return json({ ok: true });
    }
    if (!cat && !id.startsWith("outra-")) return json({ erro: "Integração desconhecida." }, 404);
    let b = {}; try { b = await request.json(); } catch {}
    const campos = cat ? cat.campos : (Array.isArray(b.campos) ? b.campos : []).slice(0, 15).map((f) => ({ k: cfgTxt(f.k, 40).toLowerCase().replace(/[^a-z0-9_]/g, "_"), rot: cfgTxt(f.rot, 60), segredo: !!f.segredo })).filter((f) => f.k && f.rot);
    const nome = cat ? cat.nome : cfgTxt(b.nome, 80);
    if (!nome) return json({ erro: "Dê um nome para a integração." }, 400);
    const config = {}, seg = atual ? JSON.parse(atual.segredos || "{}") : {}, dicas = atual ? JSON.parse(atual.dicas || "{}") : {}, mud = [];
    for (const f of campos) {
      if (f.segredo) {
        const v = b.segredos ? b.segredos[f.k] : void 0;
        if (v === null) { if (seg[f.k]) mud.push(f.rot + " apagada"); delete seg[f.k]; delete dicas[f.k]; }
        else if (typeof v === "string" && v.trim()) { const t = v.trim().slice(0, 4000); seg[f.k] = await cfgCifrar(env, t); dicas[f.k] = { fim: t.length > 8 ? t.slice(-4) : "", tam: t.length, em: Date.now(), por: quem }; mud.push(f.rot + " " + (atual && JSON.parse(atual.segredos || "{}")[f.k] ? "trocada" : "definida")); }
      } else config[f.k] = cfgTxt(b.config && b.config[f.k], 300);
    }
    for (const k of Object.keys(seg)) if (!campos.some((f) => f.k === k && f.segredo)) { delete seg[k]; delete dicas[k]; }
    const agora = Date.now();
    await env.DB.prepare("INSERT INTO integracoes (id, nome, tipo, ativo, config, segredos, dicas, campos, obs, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET nome = excluded.nome, ativo = excluded.ativo, config = excluded.config, segredos = excluded.segredos, dicas = excluded.dicas, campos = excluded.campos, obs = excluded.obs, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por")
      .bind(id, nome, cat ? cat.tipo : "outra", b.ativo ? 1 : 0, JSON.stringify(config), JSON.stringify(seg), JSON.stringify(dicas), cat ? null : JSON.stringify(campos), cfgTxt(b.obs, 500) || null, agora, quem).run();
    await cfgAudit(env, u, id, "Integração " + nome + " salva" + (b.ativo ? " (ativa)" : " (inativa)") + (mud.length ? ": " + mud.join(", ") : ""));
    const r = await env.DB.prepare("SELECT * FROM integracoes WHERE id = ?").bind(id).first();
    return json({ ok: true, item: cfgSaida(r) });
  }
  if (c === "/api/config/tokens" && m === "POST") {
    let b = {}; try { b = await request.json(); } catch {}
    const nome = cfgTxt(b.nome, 80);
    if (!nome) return json({ erro: "Dê um nome para a chave (ex.: Moni da central)." }, 400);
    const esc = (Array.isArray(b.escopos) ? b.escopos : []).filter((e) => CFG_ESCOPOS[e]);
    if (!esc.includes("ping")) esc.unshift("ping");
    const al = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", rnd = new Uint8Array(40); crypto.getRandomValues(rnd);
    const token = "sgo_" + [...rnd].map((x) => al[x % al.length]).join(""), id = "tk-" + aleatorio(6);
    await env.DB.prepare("INSERT INTO api_tokens (id, nome, integracao, prefixo, hash, escopos, ativo, criado_em, criado_por) VALUES (?,?,?,?,?,?,1,?,?)")
      .bind(id, nome, cfgTxt(b.integracao, 40) || null, token.slice(0, 10), await cfgSha(token), JSON.stringify(esc), Date.now(), quem).run();
    await cfgAudit(env, u, id, "Chave de acesso criada: " + nome + " (" + esc.join(", ") + ")");
    return json({ ok: true, id, token });
  }
  const tm = c.match(/^\/api\/config\/tokens\/(tk-[a-z0-9]{6,32})\/revogar$/);
  if (tm && m === "POST") {
    const r = await env.DB.prepare("UPDATE api_tokens SET ativo = 0, revogado_em = ?, revogado_por = ? WHERE id = ? AND ativo = 1").bind(Date.now(), quem, tm[1]).run();
    if (!r.meta.changes) return json({ erro: "Chave não encontrada ou já revogada." }, 404);
    await cfgAudit(env, u, tm[1], "Chave de acesso revogada");
    return json({ ok: true });
  }
  // banco de dados
  if (c === "/api/config/banco" && m === "GET") {
    const tabs = await cfgTabelas(env), out = [];
    for (const t of tabs) {
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM "' + t.name + '"').first();
      const { results: cols } = await env.DB.prepare("SELECT name, type, pk, \"notnull\", dflt_value FROM pragma_table_info(?)").bind(t.name).all();
      const { results: idx } = await env.DB.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").bind(t.name).all();
      out.push({ nome: t.name, linhas: n.n, sql: t.sql, colunas: cols.map((x) => ({ nome: x.name, tipo: x.type, pk: !!x.pk, obrigatorio: !!x.notnull, padrao: x.dflt_value, protegido: cfgOculta(t.name, x.name, null) || (CFG_OCULTAS[t.name] === "*") })), indices: idx, exporta: CFG_OCULTAS[t.name] !== "*" });
    }
    const sm = await env.DB.prepare("SELECT versao, descricao, aplicada_em FROM schema_migracoes ORDER BY versao").all();
    let r2 = null;
    if (env.FOTOS) {
      try { const l = await env.FOTOS.list({ delimiter: "/", limit: 1000 }); r2 = { prefixos: l.delimitedPrefixes || [], soltos: l.objects.length }; } catch (e) { r2 = { erro: true }; }
    }
    return json({
      infra: (() => { const ev = (globalThis.process && globalThis.process.env) || {}; return { banco: "PostgreSQL", nome: ev.PGDATABASE || "—", id: (ev.PGHOST || "?") + ":" + (ev.PGPORT || "5432"), binding: "schema sgo", arquivos: "Pasta de arquivos", bucket: ev.SGO_ARQUIVOS_DIR || "data/arquivos", bucket_binding: "FOTOS", worker: "TanStack Start", dominio: url.hostname }; })(),
      migracoes: sm.results, tabelas: out, r2
    });
  }
  const bt = c.match(/^\/api\/config\/banco\/tabela\/([a-z0-9_]{1,60})$/);
  if (bt && m === "GET") {
    const tabs = await cfgTabelas(env), t = tabs.find((x) => x.name === bt[1]);
    if (!t) return json({ erro: "Tabela não encontrada." }, 404);
    if (CFG_OCULTAS[t.name] === "*") return json({ erro: "Esta tabela guarda sessões de login e não é exibida." }, 403);
    const lim = Math.min(200, Math.max(10, parseInt(url.searchParams.get("limite"), 10) || 50)), pag = Math.max(0, parseInt(url.searchParams.get("pagina"), 10) || 0);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM "' + t.name + '"').first();
    const { results } = await env.DB.prepare('SELECT * FROM "' + t.name + '" LIMIT ? OFFSET ?').bind(lim, pag * lim).all();
    return json({ tabela: t.name, total: n.n, pagina: pag, limite: lim, linhas: results.map((r) => cfgMascarar(t.name, r)) });
  }
  if (c === "/api/config/banco/exportar" && m === "GET") {
    const tabs = await cfgTabelas(env), nomeT = url.searchParams.get("tabela") || "*", fmt = url.searchParams.get("formato") || "sql";
    const dia = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
    let corpo, tipo, arq;
    if (nomeT === "*") {
      if (fmt === "json") {
        const tudo = {};
        for (const t of tabs) if (CFG_OCULTAS[t.name] !== "*") tudo[t.name] = (await env.DB.prepare('SELECT * FROM "' + t.name + '"').all()).results.map((r) => cfgMascarar(t.name, r));
        corpo = JSON.stringify({ sistema: "SGO Âncora", gerado_em: new Date().toISOString(), tabelas: tudo }); tipo = "application/json"; arq = "sgo-banco-" + dia + ".json";
      } else { corpo = await cfgSqlDump(env, tabs); tipo = "application/sql"; arq = "sgo-banco-" + dia + ".sql"; }
    } else {
      const t = tabs.find((x) => x.name === nomeT);
      if (!t || CFG_OCULTAS[t.name] === "*") return json({ erro: "Tabela não disponível para exportação." }, 404);
      const linhas = (await env.DB.prepare('SELECT * FROM "' + t.name + '"').all()).results.map((r) => cfgMascarar(t.name, r));
      if (fmt === "csv") { corpo = cfgCsv(linhas); tipo = "text/csv"; arq = t.name + "-" + dia + ".csv"; }
      else if (fmt === "json") { corpo = JSON.stringify(linhas); tipo = "application/json"; arq = t.name + "-" + dia + ".json"; }
      else { corpo = await cfgSqlDump(env, [t]); tipo = "application/sql"; arq = t.name + "-" + dia + ".sql"; }
    }
    await cfgAudit(env, u, "banco", "Exportação do banco: " + (nomeT === "*" ? "todas as tabelas" : nomeT) + " (" + fmt + ")");
    return new Response(corpo, { headers: { "content-type": tipo + "; charset=utf-8", "content-disposition": 'attachment; filename="' + arq + '"', "cache-control": "no-store" } });
  }
  return json({ erro: "Não encontrado" }, 404);
}

// ---------- API externa do SGO (/api/externo/...) — chamada por outros sistemas com chave de acesso ----------
async function externoRotas(request, env, url) {
  const h = request.headers.get("authorization") || "", tok = (h.match(/^Bearer\s+(\S+)$/i) || [])[1] || request.headers.get("x-api-key") || "";
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, x-api-key", "access-control-allow-methods": "GET, POST, OPTIONS" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!/^sgo_[A-Za-z0-9]{40}$/.test(tok)) return json({ erro: "Chave de acesso ausente ou inválida. Envie no cabeçalho Authorization: Bearer <chave>." }, 401, cors);
  const t = await env.DB.prepare("SELECT * FROM api_tokens WHERE hash = ? AND ativo = 1").bind(await cfgSha(tok)).first();
  if (!t) return json({ erro: "Chave de acesso inválida ou revogada." }, 401, cors);
  const esc = JSON.parse(t.escopos || "[]"), agora = Date.now();
  if (!t.ultimo_uso || agora - t.ultimo_uso > 6e4) { try { await env.DB.prepare("UPDATE api_tokens SET ultimo_uso = ?, ultimo_ip = ? WHERE id = ?").bind(agora, request.headers.get("cf-connecting-ip") || null, t.id).run(); } catch (e) {} }
  if (url.pathname === "/api/externo/ping") return json({ ok: true, sistema: "SGO Âncora", chave: t.nome, integracao: t.integracao, escopos: esc, hora: new Date(agora).toISOString() }, 200, cors);
  return json({ erro: "Comando ainda não disponível nesta versão do SGO.", disponiveis: ["GET /api/externo/ping"] }, 404, cors);
}
async function verFoto(env, caminho) {
  const m = caminho.match(FOTO);
  if (!m || !env.FOTOS) return json({ erro: "N\xE3o encontrado" }, 404);
  const obj = await env.FOTOS.get("os/" + m[1] + "/" + m[2] + ".jpg");
  if (!obj) return json({ erro: "Foto n\xE3o encontrada" }, 404);
  // corsDev: o app do técnico aberto no navegador (localhost/rede interna) busca a imagem de outra origem;
  // sem estes cabeçalhos o navegador descarta a resposta ("Failed to fetch"), embora o JSON da mesma API passe.
  return new Response(obj.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "vary": "Origin", ...corsDev } });
}
async function tecnicoFrota(request, env, url, u) {
  const c = url.pathname, m = request.method;
  if (c === "/api/tecnico/frota" && m === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT v.id, v.name, v.plate, v.brand, v.model, v.current_odometer
         FROM usuario_veiculos uv
         JOIN fleet_vehicles v ON v.id = uv.vehicle_id
        WHERE uv.usuario_id = ?
        ORDER BY v.name COLLATE NOCASE`
    ).bind(u.id).all();
    const ids = (results || []).map((v) => v.id).filter((id) => id > 0);
    let historico = [];
    if (ids.length) {
      const marks = ids.map(() => "?").join(",");
      try {
        const hist = await env.DB.prepare(
          `SELECT * FROM (
             SELECT r.id, 'reading' AS kind, r.vehicle_id, r.occurred_at::text AS occurred_at, r.odometer,
                    COALESCE(NULLIF(r.reason, ''), 'KM do dia') AS title, NULL::text AS subtitle, 0::float AS amount
               FROM fleet_readings r
              WHERE r.vehicle_id IN (${marks})
             UNION ALL
             SELECT s.id, 'service', s.vehicle_id, s.occurred_at::text, s.odometer,
                    COALESCE(NULLIF(s.title, ''), s.service_type), s.service_type, s.amount
               FROM fleet_services s
              WHERE s.vehicle_id IN (${marks})
           ) h
           ORDER BY occurred_at DESC
           LIMIT 40`
        ).bind(...ids, ...ids).all();
        historico = hist.results || [];
      } catch { historico = []; }
    }
    const abertos = {};
    const medias = {};
    if (ids.length) {
      const marks = ids.map(() => "?").join(",");
      try {
        const ab = await env.DB.prepare(
          `SELECT DISTINCT ON (vehicle_id) id, vehicle_id, odometer_open, opened_at::text AS opened_at
             FROM fleet_readings
            WHERE vehicle_id IN (${marks}) AND closed_at IS NULL AND odometer_close IS NULL AND odometer_open IS NOT NULL
            ORDER BY vehicle_id, id DESC`
        ).bind(...ids).all();
        for (const r of ab.results || []) abertos[r.vehicle_id] = { id: r.id, odometer_open: Number(r.odometer_open), opened_at: r.opened_at };
      } catch {}
      try {
        const abast = await env.DB.prepare(
          `SELECT vehicle_id, odometer, liters, full_tank
             FROM fleet_refuelings
            WHERE vehicle_id IN (${marks}) AND full_tank = true
            ORDER BY vehicle_id, odometer`
        ).bind(...ids).all();
        const porV = {};
        for (const r of abast.results || []) (porV[r.vehicle_id] || (porV[r.vehicle_id] = [])).push(r);
        for (const [vid, rows] of Object.entries(porV)) {
          const amostras = [];
          for (let i = 1; i < rows.length; i++) {
            const km = Number(rows[i].odometer) - Number(rows[i - 1].odometer);
            const litros = Number(rows[i].liters);
            if (km > 0 && litros > 0) amostras.push(km / litros);
          }
          if (amostras.length) medias[vid] = Math.round((amostras.reduce((a, b) => a + b, 0) / amostras.length) * 10) / 10;
        }
      } catch {}
    }
    const veiculos = (results || []).map((v) => Object.assign({}, v, { aberto: abertos[v.id] || null, mediaKmL: medias[v.id] ?? null }));
    return json({ ok: true, veiculos, historico });
  }
  if (c === "/api/tecnico/frota/km" && m === "POST") {
    let b = {};
    try { b = await lerJson(request, 4e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const vehicleId = parseInt(b.vehicleId, 10);
    const odometer = Number(String(b.odometer ?? "").replace(",", "."));
    const reason = txt(b.reason || b.usageReason || "Uso assistência", 200);
    const acao = String(b.acao || "fechar");
    if (!(vehicleId > 0) || !(odometer >= 0)) return json({ erro: "Informe o veículo e o KM." }, 400);
    const dono = await env.DB.prepare("SELECT 1 AS ok FROM usuario_veiculos WHERE usuario_id = ? AND vehicle_id = ?").bind(u.id, vehicleId).first();
    if (!dono) return json({ erro: "Este veículo não está vinculado a você." }, 403);
    const atual = await env.DB.prepare("SELECT current_odometer FROM fleet_vehicles WHERE id = ?").bind(vehicleId).first();
    if (!atual) return json({ erro: "Veículo não encontrado." }, 404);
    const prev = Number(atual.current_odometer || 0);
    if (odometer + 0.05 < prev) return json({ erro: "O KM não pode ser menor que o atual do veículo (" + prev + ")." }, 400);
    const aberto = await env.DB.prepare(
      "SELECT id, odometer_open FROM fleet_readings WHERE vehicle_id = ? AND closed_at IS NULL AND odometer_close IS NULL AND odometer_open IS NOT NULL ORDER BY id DESC LIMIT 1"
    ).bind(vehicleId).first();
    const agora = new Date().toISOString();
    if (acao === "abrir") {
      if (aberto) return json({ erro: "Este veículo já está com o KM aberto. Feche antes de abrir de novo." }, 409);
      await env.DB.prepare(
        `INSERT INTO fleet_readings (vehicle_id, occurred_at, odometer, previous_odometer, kind, reason, profile, opened_at, odometer_open, usage_reason, notes)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(vehicleId, agora, odometer, prev, "uso", reason, "assistencia", agora, odometer, reason, txt(b.notes, 300) || null).run();
      await env.DB.prepare("UPDATE fleet_vehicles SET current_odometer = ? WHERE id = ?").bind(odometer, vehicleId).run();
      return json({ ok: true, aberto: true, odometer });
    }
    if (!aberto) return json({ erro: "Abra o KM antes de fechar." }, 409);
    const ini = Number(aberto.odometer_open || 0);
    if (odometer + 0.05 < ini) return json({ erro: "O KM de fechamento não pode ser menor que o de abertura (" + ini + ")." }, 400);
    await env.DB.prepare(
      "UPDATE fleet_readings SET closed_at = ?, odometer_close = ?, odometer = ?, occurred_at = ? WHERE id = ?"
    ).bind(agora, odometer, odometer, agora, aberto.id).run();
    await env.DB.prepare("UPDATE fleet_vehicles SET current_odometer = ? WHERE id = ?").bind(odometer, vehicleId).run();
    return json({ ok: true, fechado: true, rodado: Math.round((odometer - ini) * 10) / 10 });
  }
  if (c === "/api/tecnico/frota/abastecimento" && m === "POST") {
    let b = {};
    try { b = await lerJson(request, 8e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const vehicleId = parseInt(b.vehicleId, 10);
    const odometer = Number(String(b.odometer ?? "").replace(",", "."));
    const liters = Number(String(b.liters ?? "").replace(",", "."));
    const bruto = b.totalAmount ?? b.valor ?? 0;
    const total = typeof bruto === "number" ? bruto : Number(String(bruto).includes(",") ? String(bruto).replace(/\./g, "").replace(",", ".") : String(bruto));
    const fuel = txt(b.fuelType || "Gasolina", 80);
    if (!(vehicleId > 0) || !(odometer >= 0)) return json({ erro: "Informe o veículo e o KM." }, 400);
    if (!(liters > 0)) return json({ erro: "Informe os litros." }, 400);
    if (!(total >= 0)) return json({ erro: "Informe o valor." }, 400);
    const dono = await env.DB.prepare("SELECT 1 AS ok FROM usuario_veiculos WHERE usuario_id = ? AND vehicle_id = ?").bind(u.id, vehicleId).first();
    if (!dono) return json({ erro: "Este veículo não está vinculado a você." }, 403);
    const atual = await env.DB.prepare("SELECT current_odometer FROM fleet_vehicles WHERE id = ?").bind(vehicleId).first();
    if (!atual) return json({ erro: "Veículo não encontrado." }, 404);
    const prev = Number(atual.current_odometer || 0);
    if (odometer + 0.05 < prev) return json({ erro: "O KM não pode ser menor que o atual do veículo (" + prev + ")." }, 400);
    const preco = liters > 0 ? Math.round((total / liters) * 10000) / 10000 : 0;
    const agora = new Date().toISOString();
    const cheio = b.fullTank !== false;
    await env.DB.prepare(
      `INSERT INTO fleet_refuelings (vehicle_id, occurred_at, odometer, fuel_type, price_per_liter, total_amount, liters, full_tank, station, notes)
       VALUES (?,?,?,?,?,?,?, CASE WHEN ? = 1 THEN true ELSE false END, ?, ?)`
    ).bind(vehicleId, agora, odometer, fuel, preco, total, liters, cheio ? 1 : 0, txt(b.station, 160) || null, txt(b.notes, 300) || null).run();
    if (odometer > prev) await env.DB.prepare("UPDATE fleet_vehicles SET current_odometer = ? WHERE id = ?").bind(odometer, vehicleId).run();
    return json({ ok: true, pricePerLiter: preco });
  }
  if (c === "/api/tecnico/frota/servico" && m === "POST") {
    let b = {};
    try { b = await lerJson(request, 8e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const vehicleId = parseInt(b.vehicleId, 10);
    const serviceType = txt(b.serviceType, 120);
    const amount = typeof b.amount === "number" ? b.amount : Number(String(b.amount ?? "0").includes(",") ? String(b.amount).replace(/\./g, "").replace(",", ".") : String(b.amount ?? "0"));
    const odoRaw = b.odometer == null || b.odometer === "" ? null : Number(String(b.odometer).replace(",", "."));
    if (!(vehicleId > 0) || !serviceType) return json({ erro: "Informe o veículo e o tipo de serviço." }, 400);
    if (!(amount >= 0)) return json({ erro: "Informe o valor do serviço." }, 400);
    const dono = await env.DB.prepare("SELECT 1 AS ok FROM usuario_veiculos WHERE usuario_id = ? AND vehicle_id = ?").bind(u.id, vehicleId).first();
    if (!dono) return json({ erro: "Este veículo não está vinculado a você." }, 403);
    const atual = await env.DB.prepare("SELECT current_odometer FROM fleet_vehicles WHERE id = ?").bind(vehicleId).first();
    if (!atual) return json({ erro: "Veículo não encontrado." }, 404);
    const prev = Number(atual.current_odometer || 0);
    if (odoRaw != null && odoRaw + 0.05 < prev) return json({ erro: "O KM do serviço não pode ser menor que o atual do veículo (" + prev + ")." }, 400);
    const agora = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO fleet_services (vehicle_id, occurred_at, odometer, title, service_type, amount, location, notes)
       VALUES (?,?,?,?,?,?,?,?)`
    ).bind(vehicleId, agora, odoRaw, txt(b.title, 160) || serviceType, serviceType, amount, txt(b.location, 160) || null, txt(b.notes, 300) || null).run();
    if (odoRaw != null && odoRaw > prev) {
      await env.DB.prepare("UPDATE fleet_vehicles SET current_odometer = ? WHERE id = ?").bind(odoRaw, vehicleId).run();
    }
    return json({ ok: true });
  }
  return null;
}
function geoHaversine(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const r = Math.PI / 180, R = 6371;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)) * 10) / 10;
}
function geoHa(ms) {
  if (!ms) return "";
  const min = Math.max(0, Math.round((Date.now() - Number(ms)) / 60000));
  if (min < 2) return "agora";
  if (min < 60) return "há " + min + " min";
  const h = Math.round(min / 60);
  if (h < 36) return "há " + h + " h";
  return "há " + Math.round(h / 24) + " dias";
}
function geoCoords(extra) {
  let o = extra;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  if (!o || typeof o !== "object") return null;
  const lat = Number(o.latitude != null ? o.latitude : o.lat);
  const lng = Number(o.longitude != null ? o.longitude : (o.lng != null ? o.lng : o.lon));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}
async function garantirGeo(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS geo_pontos (chave TEXT PRIMARY KEY, lat DOUBLE PRECISION, lng DOUBLE PRECISION, rotulo TEXT, endereco TEXT, atualizado_em BIGINT NOT NULL)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS tecnico_push (usuario_id BIGINT PRIMARY KEY, token TEXT NOT NULL, plataforma TEXT, atualizado_em BIGINT NOT NULL)").run();
  try { await env.DB.prepare("ALTER TABLE geo_pontos ADD COLUMN IF NOT EXISTS preciso INTEGER").run(); } catch { /* coluna já existe */ }
}
async function geoGravar(env, chave, lat, lng, rotulo, endereco, preciso) {
  const agora = Date.now();
  const p = preciso == null ? null : preciso ? 1 : 0;
  const ja = await env.DB.prepare("SELECT chave FROM geo_pontos WHERE chave = ?").bind(chave).first();
  if (ja) await env.DB.prepare("UPDATE geo_pontos SET lat = ?, lng = ?, rotulo = ?, endereco = ?, atualizado_em = ?, preciso = ? WHERE chave = ?").bind(lat, lng, rotulo, endereco, agora, p, chave).run();
  else await env.DB.prepare("INSERT INTO geo_pontos (chave, lat, lng, rotulo, endereco, atualizado_em, preciso) VALUES (?,?,?,?,?,?,?)").bind(chave, lat, lng, rotulo, endereco, agora, p).run();
}
function geoExtenso(n) {
  const u = ["", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  const d = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  n = parseInt(n, 10);
  if (!(n > 0 && n < 100)) return "";
  if (n < 20) return u[n];
  return d[Math.floor(n / 10)] + (n % 10 ? " e " + u[n % 10] : "");
}
function geoLogradouros(endereco) {
  let s = String(endereco || "").replace(/\s+/g, " ").trim();
  if (!s) return [];
  s = s.replace(/^r\.?\s+/i, "Rua ").replace(/^av\.?\s+/i, "Avenida ").replace(/^al\.?\s+/i, "Alameda ").replace(/^tv\.?\s+/i, "Travessa ");
  s = s.replace(/,\s*/g, " ").replace(/\s+/g, " ").trim();
  const casa = s.match(/^(.*?)[,\s]+(\d{1,6})$/);
  const nome = casa && casa[1].trim() ? casa[1].trim() : s;
  const num = casa && casa[1].trim() ? casa[2] : "";
  const comCasa = num ? nome + " " + num : nome;
  const soletrado = nome.replace(/\b(\d{1,3})\b/, (x) => geoExtenso(x) || x);
  const lista = [comCasa, nome];
  if (!/^(rua|avenida|alameda|travessa|rodovia|estrada|praca|praça)\b/i.test(nome)) {
    lista.push("Rua " + comCasa, "Rua " + nome);
  }
  if (soletrado !== nome) lista.push((/^(rua|avenida|alameda|travessa)\b/i.test(soletrado) ? "" : "Rua ") + soletrado, soletrado);
  return [...new Set(lista.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 3))];
}
let geoUltima = 0;
async function geoNominatim(q) {
  const texto = String(q || "").replace(/\s+/g, " ").trim();
  if (texto.length < 4) return null;
  const espera = 1100 - (Date.now() - geoUltima);
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  geoUltima = Date.now();
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=br&q=" + encodeURIComponent(texto);
  const r = await fetch(url, { headers: { "user-agent": "SGO-Ancora/1.0 (atendimento@ancoraseguranca.com.br)", accept: "application/json" } });
  if (!r.ok) return null;
  const lista = await r.json();
  const p = Array.isArray(lista) ? lista[0] : null;
  if (!p) return null;
  const lat = Number(p.lat), lng = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const addr = p.address || {};
  const tipo = String(p.addresstype || p.type || "");
  return {
    lat, lng,
    cidade: cadNorm(addr.city || addr.town || addr.municipality || addr.village || ""),
    grosso: /^(city|town|municipality|administrative|postcode|state|county)$/.test(tipo)
  };
}
async function geocodificarParceiro(p) {
  const cidade = String(p.cidade || "").replace(/\s*\([A-Z]{2}\)\s*$/, "").trim();
  const uf = String(p.uf || "").trim();
  const quero = cadNorm(cidade);
  for (const rua of geoLogradouros(p.endereco)) {
    const hit = await geoNominatim([rua, cidade, uf, "Brasil"].filter(Boolean).join(", "));
    if (!hit || hit.grosso) continue;
    if (quero && hit.cidade && hit.cidade !== quero) continue;
    return { lat: hit.lat, lng: hit.lng, aproximado: false };
  }
  if (cidade) {
    const hit = await geoNominatim([cidade, uf, "Brasil"].filter(Boolean).join(", "));
    if (hit && (!quero || !hit.cidade || hit.cidade === quero)) return { lat: hit.lat, lng: hit.lng, aproximado: true };
  }
  return null;
}
function enderecoParceiro(p) {
  return [p.endereco, p.bairro, p.cidade, p.uf, p.cep, "Brasil"].filter(Boolean).join(", ");
}
async function pontoParceiro(env, p, near) {
  const chave = "parceiro:" + p.id;
  const endereco = enderecoParceiro(p);
  const ja = await env.DB.prepare("SELECT lat, lng, endereco, preciso FROM geo_pontos WHERE chave = ?").bind(chave).first();
  if (ja && ja.lat != null && ja.endereco === endereco && ja.preciso === 1) return { lat: Number(ja.lat), lng: Number(ja.lng), aproximado: false };
  const omie = geoCoords(p.extra);
  if (omie) {
    await geoGravar(env, chave, omie.lat, omie.lng, p.razao || "", endereco, 1);
    return { lat: omie.lat, lng: omie.lng, aproximado: false };
  }
  const g = await geoEnderecoOmie(p, near && near.lat != null ? { lat: near.lat, lng: near.lng } : null);
  if (!g) return null;
  await geoGravar(env, chave, g.lat, g.lng, p.razao || "", endereco, g.aproximado ? 0 : 1);
  return g;
}
async function geoEnderecoOmie(p, near) {
  try {
    const { geocodeBrazilAddress } = await import("../../server/geo.ts");
    const geo = await geocodeBrazilAddress({
      address: [p.endereco, p.bairro].filter(Boolean).join(" - "),
      city: String(p.cidade || "").replace(/\s*\([A-Z]{2}\)\s*$/, ""),
      uf: p.uf,
      cep: p.cep,
      near
    });
    if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) {
      return { lat: geo.lat, lng: geo.lng, aproximado: geo.precision === "city", precision: geo.precision };
    }
  } catch { /* segue no geocódigo local */ }
  return geocodificarParceiro(p);
}
async function pontoBase(env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'assist.company_location'").first();
    if (row && row.value) {
      const j = JSON.parse(row.value);
      const lat = Number(j.lat), lng = Number(j.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
        return { lat, lng, rotulo: j.label || "Base", endereco: [j.address, j.city, j.uf].filter(Boolean).join(", "), aproximado: false };
      }
    }
  } catch { /* sem base salva */ }
  const ja = await env.DB.prepare("SELECT lat, lng, rotulo, endereco, preciso FROM geo_pontos WHERE chave = 'base'").first();
  if (ja && ja.lat != null && ja.preciso === 1) return { lat: Number(ja.lat), lng: Number(ja.lng), rotulo: ja.rotulo || "Base", endereco: ja.endereco || "" };
  const { results } = await env.DB.prepare("SELECT id, razao, fantasia, endereco, bairro, cidade, uf, cep, extra FROM parceiros WHERE situacao = 'Ativo' AND busca LIKE '%ancora%' AND busca LIKE '%segur%' ORDER BY id LIMIT 20").all();
  const emp = (results || []).find((p) => /segur/.test(cadNorm((p.razao || "") + " " + (p.fantasia || ""))));
  if (!emp) return { lat: null, lng: null, rotulo: "Base", endereco: "" };
  const ponto = await pontoParceiro(env, emp);
  if (!ponto) return { lat: null, lng: null, rotulo: emp.razao || "Base", endereco: enderecoParceiro(emp) };
  if (!ponto.aproximado) await geoGravar(env, "base", ponto.lat, ponto.lng, emp.razao || "Base", enderecoParceiro(emp), 1);
  return { lat: ponto.lat, lng: ponto.lng, rotulo: emp.razao || "Base", endereco: enderecoParceiro(emp), aproximado: !!ponto.aproximado };
}
function geoKmTxt(km) {
  if (km == null || !Number.isFinite(km)) return "";
  if (km < 1) return Math.round(km * 1000) + " m";
  if (km < 10) return (Math.round(km * 10) / 10).toFixed(1).replace(".", ",") + " km";
  return Math.round(km) + " km";
}
function parseExtraParceiro(p) {
  let extra = p && p.extra;
  if (typeof extra === "string") {
    try { extra = JSON.parse(extra || "{}"); } catch { extra = {}; }
  }
  return extra && typeof extra === "object" ? extra : {};
}
function digitosTel(v) {
  return String(v || "").replace(/\D+/g, "");
}
function mesmoTel(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 10 && b.length >= 10 && (a.endsWith(b) || b.endsWith(a));
}
/** Todos os telefones do cadastro Omie/parceiro: extra.telefones + telefone + campos soltos. */
function telsDoParceiro(p) {
  const out = [];
  const add = (numero, rotulo) => {
    const dig = digitosTel(numero);
    if (dig.length < 10 || dig.length > 15) return;
    if (out.some((x) => mesmoTel(x.numero, dig))) return;
    out.push({ numero: dig, rotulo: rotulo || "Telefone", texto: String(numero || dig).replace(/\s+/g, " ").trim() || dig });
  };
  const extra = parseExtraParceiro(p);
  const lista = Array.isArray(extra.telefones) ? extra.telefones : [];
  for (const item of lista) {
    if (item && typeof item === "object") add(item.numero || item.tel || item.texto, item.rotulo || item.label || "Telefone");
    else add(item, "Telefone");
  }
  add(p && p.telefone, "Telefone");
  add(extra.telefone || extra.tel || extra.celular || extra.fone || extra.whatsapp, "Telefone");
  return out;
}
function telDoParceiro(p) {
  const lista = telsDoParceiro(p);
  return lista[0] ? lista[0].texto || lista[0].numero : "";
}
function fmtCpfCnpj(v) {
  const d = String(v == null ? "" : v).replace(/\D+/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
}
async function acharParceiro(env, nome, cidade) {
  const alvo = cadNorm(nome);
  const partes = alvo.split(" ").filter((t) => t.length > 2).slice(0, 4);
  if (!partes.length) return null;
  let sql = "SELECT id, razao, fantasia, documento, endereco, bairro, cidade, uf, cep, telefone, contato, email, extra FROM parceiros WHERE situacao = 'Ativo'";
  const args = [];
  for (const t of partes) { sql += " AND busca LIKE ?"; args.push("%" + t + "%"); }
  sql += " LIMIT 12";
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  const cid = cadNorm(String(cidade || "").replace(/\s*\([A-Z]{2}\)\s*$/, ""));
  let best = null, score = -1;
  for (const p of results || []) {
    const nomes = [cadNorm(p.razao), cadNorm(p.fantasia)].filter(Boolean);
    let s = 0;
    for (const n of nomes) {
      if (n === alvo) s = Math.max(s, 100);
      else if (n.includes(alvo) || alvo.includes(n)) s = Math.max(s, 70);
      else {
        const hit = partes.filter((x) => n.includes(x)).length;
        if (hit) s = Math.max(s, 30 + hit * 10);
      }
    }
    if (cid && cadNorm(p.cidade) === cid) s += 15;
    if (s > score) { score = s; best = p; }
  }
  return score >= 50 ? best : null;
}
async function geoDaOs(env, id) {
  await garantirGeo(env);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return { erro: "Identificador inválido", status: 400 };
  const row = await env.DB.prepare("SELECT id, dados FROM ordens_servico WHERE id = ?").bind(id).first();
  if (!row) return { erro: "OS não encontrada.", status: 404 };
  let d = {};
  try { d = JSON.parse(row.dados || "{}"); } catch { d = {}; }
  const parceiro = await acharParceiro(env, d.cliente, d.cidade);
  const base = await pontoBase(env);
  const clientePonto = parceiro ? await pontoParceiro(env, parceiro, base) : null;
  const kmBase = geoHaversine(base, clientePonto);
  const regiao = (parceiro && parceiro.cidade) || String(d.cidade || "").replace(/\s*\([A-Z]{2}\)\s*$/, "") || "";
  const enderecoCurto = parceiro ? [parceiro.endereco, parceiro.bairro].filter(Boolean).join(" · ") : "";
  const telefones = parceiro ? telsDoParceiro(parceiro) : [];
  const telOs = String(d.telefone || d.tel || "").replace(/\s+/g, " ").trim();
  if (telOs) {
    const dig = digitosTel(telOs);
    if (dig.length >= 10 && !telefones.some((x) => mesmoTel(x.numero, dig))) {
      telefones.unshift({ numero: dig, rotulo: "OS", texto: telOs });
    }
  }
  const telefone = telOs || (telefones[0] && (telefones[0].texto || telefones[0].numero)) || "";
  const contatoParc = parceiro ? String(parceiro.contato || "").replace(/\s+/g, " ").trim() : "";
  const doTicket = await comContatoDoTicket(env, d, { telefones, telefone, contato: contatoParc });
  const contato = doTicket.contato || contatoParc;
  const email = parceiro ? String(parceiro.email || "").replace(/\s+/g, " ").trim() : "";
  const kmTxt = geoKmTxt(kmBase);
  let resumo = regiao || "Sem cidade";
  if (kmTxt && clientePonto) resumo = kmTxt + " da base · " + (regiao || "região") + (enderecoCurto ? " · " + enderecoCurto : "");
  else if (parceiro && !clientePonto) resumo = (enderecoCurto || regiao || parceiro.razao) + " · endereço da Omie ainda sem coordenada";
  else if (!parceiro) resumo = (regiao ? regiao + " · " : "") + "cliente não encontrado na Omie";
  const { equipes } = await eqCarregar(env, true);
  const { results: locais } = await env.DB.prepare("SELECT chave, lat, lng, atualizado_em FROM geo_pontos WHERE chave LIKE 'tecnico:%'").all();
  const porTec = new Map((locais || []).map((l) => [String(l.chave).slice(8), l]));
  const tecnicos = equipes.filter((e) => e.principalAtivo).map((e) => {
    const loc = porTec.get(String(e.principal_id));
    const ponto = loc && loc.lat != null ? { lat: Number(loc.lat), lng: Number(loc.lng) } : null;
    const km = geoHaversine(ponto, clientePonto);
    return { id: e.principal_id, nome: e.principal, equipe: e.nome, km, regiao, ha: loc ? geoHa(loc.atualizado_em) : "", lat: ponto ? ponto.lat : null, lng: ponto ? ponto.lng : null };
  });
  tecnicos.sort((a, b) => (a.km == null ? 1e9 : a.km) - (b.km == null ? 1e9 : b.km));
  return {
    id: row.id,
    resumo,
    regiao,
    kmBase,
    telefone: doTicket.telefone || telefone,
    telefones: doTicket.telefones || telefones,
    contato,
    ticketPor: doTicket.ticketPor || "",
    email,
    documento: parceiro ? fmtCpfCnpj(parceiro.documento || "") : fmtCpfCnpj(d.documento || d.cpf || d.cnpj || ""),
    endereco: enderecoCurto,
    cliente: clientePonto,
    base: { lat: base.lat, lng: base.lng, endereco: base.endereco },
    tecnicos
  };
}
async function avisarTecnicoPush(env, usuarioId, os) {
  await garantirGeo(env);
  const row = await env.DB.prepare("SELECT token FROM tecnico_push WHERE usuario_id = ?").bind(usuarioId).first();
  if (!row || !row.token) return;
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "accept-encoding": "gzip, deflate" },
      body: JSON.stringify({
        to: row.token,
        title: "Nova OS " + (os.num || ""),
        body: [os.cliente || "Cliente", os.cidade && os.cidade !== "—" ? os.cidade : ""].filter(Boolean).join(" · "),
        sound: "default",
        channelId: "os-tecnico",
        priority: "high",
        ttl: 86400,
        data: { osId: String(os.id || ""), tela: "os" }
      })
    });
    const body = await res.json().catch(() => null);
    const ticket = body && (Array.isArray(body.data) ? body.data[0] : body.data);
    if (ticket && ticket.status === "error") {
      const err = String((ticket.details && ticket.details.error) || ticket.message || "");
      if (/DeviceNotRegistered|InvalidCredentials|ExpoPushToken/i.test(err)) {
        await env.DB.prepare("DELETE FROM tecnico_push WHERE usuario_id = ?").bind(usuarioId).run();
      }
    }
  } catch (e) {
    console.warn("[sgo] push técnico falhou:", e && e.message ? e.message : e);
  }
}
// Notas internas da O.S.: só equipe interna (técnicos e escritório). Ficam numa tabela à parte,
// fora de ordens_servico.dados, para nunca entrar em PDF, relatório ou link do cliente.
async function garantirOsNotas(env) {
  if (garantirOsNotas.ok) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS os_notas_internas (id TEXT PRIMARY KEY, os_id TEXT NOT NULL, autor_id TEXT, autor_nome TEXT, autor_perfil TEXT, texto TEXT NOT NULL, criado_em BIGINT NOT NULL, apagado_em BIGINT)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS os_notas_internas_os_idx ON os_notas_internas (os_id, criado_em)").run();
  garantirOsNotas.ok = true;
}
async function osNotasRota(request, env, url, u, podeEscrever) {
  await garantirOsNotas(env);
  const metodo = request.method;
  let b = {};
  if (metodo !== "GET") {
    try { b = await lerJson(request, 1e4); } catch { return json({ erro: "Dados inválidos" }, 400); }
  }
  const osId = String((metodo === "GET" ? url.searchParams.get("id") : b.osId) || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(osId)) return json({ erro: "Identificador inválido" }, 400);
  const row = await env.DB.prepare("SELECT id, dados FROM ordens_servico WHERE id = ?").bind(osId).first();
  if (!row) return json({ erro: "OS não encontrada." }, 404);
  const listar = async () => {
    const { results } = await env.DB.prepare(
      "SELECT id, autor_id, autor_nome, autor_perfil, texto, criado_em FROM os_notas_internas WHERE os_id = ? AND apagado_em IS NULL ORDER BY criado_em ASC"
    ).bind(osId).all();
    return (results || []).map((r) => ({
      id: r.id,
      autorId: r.autor_id,
      autor: r.autor_nome || "",
      perfil: r.autor_perfil || "",
      texto: r.texto || "",
      quando: new Date(Number(r.criado_em)).toISOString(),
      minha: String(r.autor_id) === String(u.id),
    }));
  };
  if (metodo === "GET") return json({ notas: await listar() });
  if (metodo === "POST") {
    let d = {};
    try { d = JSON.parse(row.dados || "{}"); } catch { d = {}; }
    if (!podeEscrever(d)) return json({ erro: "Você não pode anotar nesta OS." }, 403);
    const texto = String(b.texto == null ? "" : b.texto).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000);
    if (!texto) return json({ erro: "Escreva a nota." }, 400);
    // id vindo do app evita nota em dobro quando o envio é repetido
    const pedido = String(b.id || "");
    const id = /^[A-Za-z0-9_-]{6,40}$/.test(pedido) ? "nt-" + pedido : "nt-" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const ja = await env.DB.prepare("SELECT id FROM os_notas_internas WHERE id = ?").bind(id).first();
    if (!ja) {
      await env.DB.prepare("INSERT INTO os_notas_internas (id, os_id, autor_id, autor_nome, autor_perfil, texto, criado_em) VALUES (?,?,?,?,?,?,?)")
        .bind(id, osId, String(u.id), txt(u.nome || u.login, 80), String(u.perfil || ""), texto, Date.now()).run();
    }
    return json({ ok: true, notas: await listar() });
  }
  if (metodo === "DELETE") {
    const id = String(b.id || "");
    const n = await env.DB.prepare("SELECT autor_id FROM os_notas_internas WHERE id = ? AND os_id = ? AND apagado_em IS NULL").bind(id, osId).first();
    if (!n) return json({ erro: "Nota não encontrada." }, 404);
    if (String(n.autor_id) !== String(u.id) && !ehAdmin(u)) return json({ erro: "Só quem escreveu pode apagar a nota." }, 403);
    await env.DB.prepare("UPDATE os_notas_internas SET apagado_em = ? WHERE id = ?").bind(Date.now(), id).run();
    return json({ ok: true, notas: await listar() });
  }
  return json({ erro: "Método não suportado." }, 405);
}
async function rotaTecnico(request, env, url, u) {
  const caminho = url.pathname;
  if (u.perfil !== "tecnico") return json({ erro: "Dispon\xEDvel s\xF3 para o perfil T\xE9cnico." }, 403);
  if (caminho === "/api/tecnico/os/notas") {
    // lê as notas de qualquer OS (o técnico seguinte vê as do anterior); escreve só quem está ou esteve na OS
    return osNotasRota(request, env, url, u, (d) =>
      minha(d, u) || idTecIgual(d.tecnicoId, u.id) || !!(d.envio && idTecIgual(d.envio.tecnicoId, u.id)));
  }
  if (caminho === "/api/tecnico/preventivas" && request.method === "GET") {
    const agora = new Date();
    const pad = (n) => (n < 10 ? "0" : "") + n;
    const pedido = String(url.searchParams.get("mes") || "");
    const mes = /^\d{4}-\d{2}$/.test(pedido) ? pedido : agora.getFullYear() + "-" + pad(agora.getMonth() + 1);
    const pecasNome = { inclusas: "Peças incluídas no contrato", cobradas: "Peças cobradas à parte", avaliar: "Avaliar em cada visita" };
    const freqNome = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal", bimestral: "Bimestral", trimestral: "Trimestral", semestral: "Semestral", anual: "Anual" };
    const fase = (stage) => stage >= 7 ? "Finalizada" : stage === 6 ? "Executada" : stage === 5 ? "Em execução" : stage === 4 ? "Agendada" : stage === 3 ? "Aguardando agendamento" : "Em aberto";
    try {
      const { results } = await env.DB.prepare(
        `SELECT po.rotulo, to_char(po.data_prevista, 'YYYY-MM-DD') AS de, to_char(po.ate, 'YYYY-MM-DD') AS ate,
                po.os_id, po.num AS num_prev, p.cliente, p.cidade, p.endereco, p.sistemas, p.pecas, p.freq, p.equipe, p.tempo_min, p.obs,
                o.stage, o.num AS num_os, o.dados
           FROM sgo.preventiva_os po
           JOIN sgo.preventivas p ON p.id = po.preventiva_id
           LEFT JOIN ordens_servico o ON o.id = po.os_id
          WHERE to_char(po.data_prevista, 'YYYY-MM') = ?
          ORDER BY po.data_prevista, p.cliente`
      ).bind(mes).all();
      const itens = [];
      for (const r of results || []) {
        let d = {};
        try { d = JSON.parse(r.dados || "{}"); } catch { d = {}; }
        // Só preventiva/OS do técnico logado — não lista a equipe inteira
        if (r.stage == null || Number(r.stage) < 4 || Number(r.stage) > 6) continue;
        if (!minha(d, u)) continue;
        itens.push({
          osId: r.os_id || null,
          num: r.num_os || r.num_prev || "",
          stage: r.stage == null ? null : Number(r.stage),
          fase: r.stage == null ? "Sem OS" : fase(Number(r.stage)),
          cliente: r.cliente || "",
          cidade: r.cidade || "",
          endereco: r.endereco || "",
          sistemas: r.sistemas || "",
          pecas: pecasNome[r.pecas] || r.pecas || "",
          freq: freqNome[r.freq] || r.freq || "",
          equipe: r.equipe || "",
          tempoMin: r.tempo_min == null ? null : Number(r.tempo_min),
          obs: r.obs || "",
          rotulo: r.rotulo || "",
          de: r.de || "",
          ate: r.ate || "",
          minha: true,
          agDate: d.agDate || null,
        });
      }
      return json({ mes, itens });
    } catch (e) {
      return json({ mes, itens: [], erro: "Não foi possível ler as preventivas." });
    }
  }
  if (caminho === "/api/tecnico/historico-cliente/os" && request.method === "GET") {
    const id = String(url.searchParams.get("id") || "");
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ erro: "Identificador inválido" }, 400);
    const row = await env.DB.prepare("SELECT id, num, stage, dados, atualizado_em FROM ordens_servico WHERE id = ?").bind(id).first();
    if (!row) return json({ erro: "OS não encontrada." }, 404);
    let d = {};
    try { d = JSON.parse(row.dados || "{}"); } catch { d = {}; }
    const os = detalheHistorico(d, row);
    os.stage = Number(row.stage) || 0;
    os.ci = Number(d.ci) || null;
    os.co = Number(d.co) || null;
    return json({ os });
  }
  if (caminho === "/api/tecnico/historico-cliente" && request.method === "GET") {
    const nome = String(url.searchParams.get("nome") || "").trim();
    const atualId = String(url.searchParams.get("os") || "");
    if (nome.length < 3) return json({ itens: [] });
    const chave = nome.toLowerCase().replace(/\s+/g, " ");
    const like = chave.slice(0, 80).replace(/[%_\\]/g, "");
    const { results } = await env.DB.prepare(
      "SELECT id, num, stage, atualizado_em, dados FROM ordens_servico WHERE lower(dados) LIKE ? ORDER BY atualizado_em DESC LIMIT 60"
    ).bind("%" + like + "%").all();
    const itens = [];
    for (const r of results || []) {
      if (String(r.id) === atualId) continue;
      let d;
      try { d = JSON.parse(r.dados); } catch { continue; }
      const cli = String(d.cliente || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (cli !== chave && !cli.includes(chave) && !chave.includes(cli)) continue;
      const rel = d.rel && (d.rel.texto || d.resolucao) ? (d.rel.texto || d.resolucao) : (d.resolucao || "");
      itens.push({
        id: r.id,
        num: r.num || d.num || "",
        tipo: d.tipo || "",
        sub: d.sub || null,
        servico: d.servico || "",
        stage: r.stage,
        quando: d.co ? new Date(d.co).toISOString() : (r.atualizado_em ? new Date(Number(r.atualizado_em)).toISOString() : null),
        resolucao: String(rel || "").slice(0, 500),
      });
      if (itens.length >= 20) break;
    }
    return json({ itens });
  }
  if (caminho === "/api/tecnico/local" && request.method === "POST") {
    let b = {};
    try { b = await lerJson(request, 2e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const lat = Number(b.lat), lng = Number(b.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json({ erro: "Localização inválida." }, 400);
    await garantirGeo(env);
    await geoGravar(env, "tecnico:" + u.id, lat, lng, u.nome || "", txt(b.accuracy, 20), 1);
    return json({ ok: true });
  }
  if (caminho === "/api/tecnico/push" && request.method === "POST") {
    let b = {};
    try { b = await lerJson(request, 2e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const token = String(b.token || b.expoPushToken || "");
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token)) return json({ erro: "Token de notificação inválido." }, 400);
    await garantirGeo(env);
    const agora = Date.now();
    const ja = await env.DB.prepare("SELECT usuario_id FROM tecnico_push WHERE usuario_id = ?").bind(u.id).first();
    if (ja) await env.DB.prepare("UPDATE tecnico_push SET token = ?, plataforma = ?, atualizado_em = ? WHERE usuario_id = ?").bind(token, txt(b.plataforma, 20), agora, u.id).run();
    else await env.DB.prepare("INSERT INTO tecnico_push (usuario_id, token, plataforma, atualizado_em) VALUES (?,?,?,?)").bind(u.id, token, txt(b.plataforma, 20), agora).run();
    return json({ ok: true });
  }
  const frota = await tecnicoFrota(request, env, url, u);
  if (frota) return frota;
  const fotoProd = caminho.match(/^\/api\/tecnico\/produtos\/(\d+)\/foto$/);
  if (fotoProd && request.method === "GET") return servirFotoProduto(env, parseInt(fotoProd[1], 10));
  if (caminho === "/api/tecnico/produtos" && request.method === "GET") {
    const q = String(url.searchParams.get("q") || "").trim().slice(0, 80);
    const pals = cadNorm(q).split(" ").filter((p) => p.length >= 2).slice(0, 5);
    if (!pals.length) return json({ itens: [] });
    const where = pals.map(() => "(busca LIKE ? OR lower(descricao) LIKE ? OR lower(coalesce(codigo, '')) LIKE ?)").join(" AND ");
    const args = pals.flatMap((p) => ["%" + p + "%", "%" + p + "%", "%" + p + "%"]);
    await garantirFotoProduto(env);
    const { results } = await env.DB.prepare(
      "SELECT id, codigo, descricao, unidade, foto_em FROM produtos WHERE situacao = 'Ativo' AND " + where + " ORDER BY descricao LIMIT 20"
    ).bind(...args).all();
    return json({
      itens: results.map((p) => ({
        id: p.id,
        codigo: p.codigo || "",
        descricao: p.descricao,
        unidade: p.unidade || "UN",
        foto: p.foto_em || null,
      })),
    });
  }
  if (caminho === "/api/tecnico/checklists" && request.method === "GET") {
    await garantirChecklists(env);
    return json({ problemas: await listarProblemas(env), checklists: await listarModelosChecklist(env, true) });
  }
  if (caminho === "/api/tecnico/os" && request.method === "GET") {
    let materiais = [];
    try {
      const times = await timesAssistDoTecnico(env, u);
      const saidas = await saidasParaTecnico(env, u, times);
      materiais = saidas.map((s) => ({
        id: s.id,
        num: s.num,
        faltam: (s.itens || []).filter((i) => !i.recebido && !i.recusado).length,
        total: (s.itens || []).length,
        criado_por: s.criado_por || ""
      })).filter((s) => s.faltam > 0);
    } catch (e) {}
    const lista = await listar(env, u);
    return json({ docs: lista.docs, resolvidas: lista.resolvidas, materiais, agora: Date.now(), eu: { id: u.id, nome: u.nome, equipe: u.equipe } });
  }
  if (caminho === "/api/tecnico/testes" && request.method === "GET") {
    const r = await listarTestes(env, u);
    return json({
      ok: true,
      itens: r.itens,
      equipe: r.equipe,
      hoje: r.hoje,
      eu: { id: u.id, nome: u.nome, equipe: u.equipe }
    });
  }
  if (caminho === "/api/tecnico/acoes" && request.method === "POST") {
    let d;
    try {
      d = await lerJson(request, 2e5);
    } catch {
      return json({ erro: "Dados inv\xE1lidos" }, 400);
    }
    const lista = Array.isArray(d.acoes) ? d.acoes.slice(0, 50) : [];
    const resultados = [];
    for (const a of lista) {
      const r = await aplicar(env, u, a);
      resultados.push(r);
      if (r.status === "erro") break;
    }
    return json({ resultados });
  }
  const f = caminho.match(FOTO);
  if (f && request.method === "PUT") return enviarFoto(request, env, u, f[1], f[2]);
  if (f && request.method === "GET") return verFoto(env, caminho);
  return json({ erro: "N\xE3o encontrado" }, 404);
}

// src/voip.js — softphone (WebRTC) integrado ao SGO
var VOIP_ARQS = { "ancora-softphone.html": "text/html; charset=utf-8", "ancora-phone-widget.js": "application/javascript; charset=utf-8" };
var VOIP_CFG_PADRAO = { wss: "wss://192.168.10.80:8089/ws", domain: "192.168.10.80", ice: "[]", dtmf: "RFC2833", expires: "300", contact_transport: "", contatos_padrao: "" };
var voipAdmin = (u, write) => ehAdmin(u) || (write ? podeUsar(u, "voip") : podeVer(u, "voip"));
function voipB64(u8) { let s = ""; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
async function voipChave(env) {
  if (!env.VOIP_KEY) throw new Error("VOIP_KEY ausente");
  return crypto.subtle.importKey("raw", b64(env.VOIP_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function voipCifrar(env, texto) {
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await voipChave(env), new TextEncoder().encode(texto));
  return voipB64(iv) + "." + voipB64(new Uint8Array(ct));
}
async function voipDecifrar(env, enc) {
  const [iv, ct] = String(enc || "").split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(iv) }, await voipChave(env), b64(ct));
  return new TextDecoder().decode(pt);
}
async function voipConfig(env) {
  const { results } = await env.DB.prepare("SELECT chave, valor FROM voip_config").all();
  const c = Object.assign({}, VOIP_CFG_PADRAO);
  for (const r of results) c[r.chave] = r.valor;
  return c;
}
function voipLista(texto) {
  // "ramal;nome" por linha (aceita também "ramal - nome" ou "ramal,nome")
  return String(texto || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 200).map((l) => {
    const m = l.match(/^([0-9*#+]{1,20})\s*[;,\-\t]\s*(.*)$/) || l.match(/^([0-9*#+]{1,20})$/);
    return m ? { num: m[1], name: String(m[2] || "").trim().slice(0, 60) || m[1] } : null;
  }).filter(Boolean);
}
function voipIce(texto) {
  const t = String(texto || "").trim();
  if (!t) return [];
  if (t[0] === "[") { const a = JSON.parse(t); if (!Array.isArray(a)) throw new Error("ice"); return a.slice(0, 10); }
  return t.split(/[\s,]+/).filter(Boolean).slice(0, 10).map((u) => ({ urls: u }));
}
async function voipSoftphoneInfo(env) {
  if (!env.FOTOS) return null;
  const o = await env.FOTOS.head("softphone/ancora-softphone.html");
  return o ? { tamanho: o.size, enviado: o.uploaded ? o.uploaded.getTime() : null, por: o.customMetadata && o.customMetadata.usuario || null } : null;
}
async function voipServirArquivo(request, env, nome) {
  const tipo = VOIP_ARQS[nome];
  if (!tipo) return new Response("N\xE3o encontrado", { status: 404, headers: SEG });
  const obj = env.FOTOS ? await env.FOTOS.get("softphone/" + nome) : null;
  const h = { "content-type": tipo, "cache-control": "no-cache", ...SEG };
  if (obj) {
    h.etag = obj.httpEtag;
    if (request.headers.get("if-none-match") === obj.httpEtag) return new Response(null, { status: 304, headers: h });
    return new Response(obj.body, { headers: h });
  }
  const emb = ARQUIVOS["/softphone/" + nome];
  if (emb) return new Response(emb.d, { headers: h });
  return new Response("Softphone ainda n\xE3o enviado ao SGO.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", ...SEG } });
}
async function voipMe(env, u) {
  const c = await env.DB.prepare("SELECT * FROM voip_contas WHERE usuario_id = ? AND ativo = 1").bind(u.id).first();
  if (!c) return json({ enabled: false }, 404);
  const cfg = await voipConfig(env);
  let senha;
  try { senha = await voipDecifrar(env, c.senha_enc); } catch (e) {
    return json({ enabled: false, erro: "A senha SIP deste ramal precisa ser cadastrada de novo na tela Ramais VoIP." }, 500);
  }
  let contatos = [];
  try { contatos = JSON.parse(c.ramais || "[]"); } catch {}
  if (!contatos.length) contatos = voipLista(cfg.contatos_padrao);
  let ice = [];
  try { ice = voipIce(cfg.ice); } catch {}
  const r = {
    enabled: true, wss: cfg.wss, domain: cfg.domain, ext: c.ramal, password: senha, authUser: c.auth_user || c.ramal,
    display: c.nome_exibicao || u.nome, contacts: contatos, iceServers: ice, dtmf: cfg.dtmf || "RFC2833", expires: parseInt(cfg.expires, 10) || 300
  };
  if (cfg.contact_transport) r.contactTransport = cfg.contact_transport;
  return json(r);
}
async function voipAdminGet(env) {
  const [contas, usuarios] = await env.DB.batch([
    env.DB.prepare(`SELECT v.usuario_id, v.ativo, v.ramal, v.auth_user, v.nome_exibicao, v.ramais, v.atualizado_em, v.atualizado_por,
                           v.senha_enc IS NOT NULL AS tem_senha, u.nome, u.login, u.ativo AS usuario_ativo
                      FROM voip_contas v JOIN usuarios u ON u.id = v.usuario_id ORDER BY CAST(v.ramal AS INTEGER), v.ramal`),
    env.DB.prepare("SELECT id, nome, login FROM usuarios WHERE ativo = 1 AND perfil <> 'tecnico' ORDER BY nome COLLATE NOCASE")
  ]);
  const cfg = await voipConfig(env);
  return json({
    config: cfg,
    contas: contas.results.map((c) => {
      let l = []; try { l = JSON.parse(c.ramais || "[]"); } catch {}
      return { ...c, ativo: !!c.ativo, usuario_ativo: !!c.usuario_ativo, tem_senha: !!c.tem_senha, ramais: l.map((x) => x.num + ";" + x.name).join("\n") };
    }),
    usuarios: usuarios.results,
    softphone: await voipSoftphoneInfo(env),
    chave: !!env.VOIP_KEY
  });
}
async function voipRotas(request, env, url, u) {
  const p = url.pathname, m = request.method;
  if (p === "/api/voip/me" && m === "GET") return voipMe(env, u);
  if (p === "/api/voip/status" && m === "GET") {
    const c = await env.DB.prepare("SELECT ramal FROM voip_contas WHERE usuario_id = ? AND ativo = 1").bind(u.id).first();
    const sp = c ? await voipSoftphoneInfo(env) : null;
    return json({ enabled: !!c, ramal: c ? c.ramal : null, softphone: !!sp, versao: sp ? sp.enviado : null });
  }
  if (!voipAdmin(u)) return json({ erro: "Sem permiss\xE3o para esta \xE1rea." }, 403);
  if (p === "/api/voip/admin" && m === "GET") return voipAdminGet(env);
  if (p === "/api/voip/admin/config" && m === "PUT") {
    let d; try { d = await lerJson(request, 2e4); } catch { return json({ erro: "Dados inv\xE1lidos" }, 400); }
    const v = {
      wss: String(d.wss || "").trim(), domain: String(d.domain || "").trim(), ice: String(d.ice || "").trim(),
      dtmf: d.dtmf === "INFO" ? "INFO" : "RFC2833", expires: String(Math.min(3600, Math.max(60, parseInt(d.expires, 10) || 300))),
      contact_transport: ["", "ws", "wss"].includes(d.contact_transport) ? d.contact_transport : "", contatos_padrao: String(d.contatos_padrao || "").slice(0, 8e3)
    };
    if (!/^wss?:\/\/[^\s]{3,200}$/i.test(v.wss)) return json({ erro: "Endere\xE7o WSS inv\xE1lido (ex.: wss://192.168.10.80:8089/ws)." }, 400);
    if (!/^[A-Za-z0-9.-]{1,120}$/.test(v.domain)) return json({ erro: "Dom\xEDnio SIP inv\xE1lido (ex.: 192.168.10.80)." }, 400);
    try { voipIce(v.ice); } catch { return json({ erro: "Servidores STUN/TURN: use uma URL por linha (stun:host:3478) ou JSON." }, 400); }
    v.contatos_padrao = voipLista(v.contatos_padrao).map((x) => x.num + ";" + x.name).join("\n");
    await env.DB.batch(Object.entries(v).map(([k, val]) => env.DB.prepare("INSERT INTO voip_config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(k, val)));
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "voip", "config", null, "Servidor VoIP alterado").run();
    return json({ ok: true });
  }
  const mc = p.match(/^\/api\/voip\/admin\/conta\/(\d+)$/);
  if (mc) {
    const uid = parseInt(mc[1], 10);
    const alvo = await env.DB.prepare("SELECT id, nome, perfil FROM usuarios WHERE id = ?").bind(uid).first();
    if (!alvo) return json({ erro: "Usu\xE1rio n\xE3o encontrado." }, 404);
    const atual = await env.DB.prepare("SELECT ramal, senha_enc FROM voip_contas WHERE usuario_id = ?").bind(uid).first();
    if (m === "DELETE") {
      await env.DB.prepare("DELETE FROM voip_contas WHERE usuario_id = ?").bind(uid).run();
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "voip", String(uid), atual ? atual.ramal : null, "VoIP removido de " + alvo.nome).run();
      return json({ ok: true });
    }
    if (m !== "PUT") return json({ erro: "M\xE9todo n\xE3o permitido" }, 405);
    if (alvo.perfil === "tecnico") return json({ erro: "T\xE9cnicos usam o App do T\xE9cnico e n\xE3o recebem ramal VoIP." }, 400);
    let d; try { d = await lerJson(request, 2e4); } catch { return json({ erro: "Dados inv\xE1lidos" }, 400); }
    const ramal = String(d.ramal || "").trim(), auth = String(d.auth_user || "").trim(), senha = String(d.senha || "");
    const nomeEx = String(d.nome_exibicao || "").trim().slice(0, 60), ativo = d.ativo === false ? 0 : 1;
    if (!/^[0-9]{2,10}$/.test(ramal)) return json({ erro: "Ramal: s\xF3 n\xFAmeros (2 a 10 d\xEDgitos)." }, 400);
    if (auth && !/^[A-Za-z0-9._@-]{1,60}$/.test(auth)) return json({ erro: "Usu\xE1rio de autentica\xE7\xE3o inv\xE1lido." }, 400);
    if (!senha && !(atual && atual.senha_enc)) return json({ erro: "Informe a senha SIP (secret) do ramal no Issabel." }, 400);
    if (senha.length > 128) return json({ erro: "Senha SIP longa demais." }, 400);
    const dup = await env.DB.prepare("SELECT u.nome FROM voip_contas v JOIN usuarios u ON u.id = v.usuario_id WHERE v.ramal = ? AND v.usuario_id <> ?").bind(ramal, uid).first();
    if (dup) return json({ erro: `O ramal ${ramal} j\xE1 est\xE1 com ${dup.nome}.` }, 400);
    let enc = atual ? atual.senha_enc : null;
    if (senha) { try { enc = await voipCifrar(env, senha); } catch { return json({ erro: "Chave de criptografia do VoIP n\xE3o configurada no servidor." }, 500); } }
    const lista = JSON.stringify(voipLista(d.ramais));
    await env.DB.prepare(`INSERT INTO voip_contas (usuario_id, ativo, ramal, auth_user, senha_enc, nome_exibicao, ramais, atualizado_em, atualizado_por)
                          VALUES (?,?,?,?,?,?,?,datetime('now'),?)
                          ON CONFLICT(usuario_id) DO UPDATE SET ativo = excluded.ativo, ramal = excluded.ramal, auth_user = excluded.auth_user,
                            senha_enc = excluded.senha_enc, nome_exibicao = excluded.nome_exibicao, ramais = excluded.ramais,
                            atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por`)
      .bind(uid, ativo, ramal, auth || null, enc, nomeEx || null, lista, u.login).run();
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "voip", String(uid), ramal, (atual ? "VoIP alterado: " : "VoIP habilitado: ") + alvo.nome + " \xB7 ramal " + ramal + (senha ? " \xB7 senha SIP definida" : "")).run();
    return json({ ok: true });
  }
  const ma = p.match(/^\/api\/voip\/softphone\/([a-z0-9.-]+)$/);
  if (ma && m === "PUT") {
    const nome = ma[1];
    if (!VOIP_ARQS[nome]) return json({ erro: "Envie o arquivo ancora-softphone.html (ou ancora-phone-widget.js)." }, 400);
    if (!env.FOTOS) return json({ erro: "Armazenamento (R2) indispon\xEDvel." }, 503);
    const corpo = await request.arrayBuffer();
    if (!corpo.byteLength || corpo.byteLength > 3 * 1024 * 1024) return json({ erro: "Arquivo vazio ou maior que 3 MB." }, 400);
    const t = new TextDecoder().decode(corpo);
    if (nome.endsWith(".html") && !(/^\s*<!doctype html/i.test(t) && t.includes("JsSIP") && t.includes("AncoraPhone"))) return json({ erro: "Este n\xE3o parece ser o ancora-softphone.html gerado pelo build (arquivo \xFAnico com o JsSIP)." }, 400);
    if (nome.endsWith(".js") && !t.includes("AncoraPhoneWidget")) return json({ erro: "Este n\xE3o parece ser o ancora-phone-widget.js." }, 400);
    await env.FOTOS.put("softphone/" + nome, corpo, { httpMetadata: { contentType: VOIP_ARQS[nome] }, customMetadata: { usuario: u.login, enviado: String(Date.now()) } });
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "voip", nome, null, "Arquivo do softphone enviado (" + Math.round(corpo.byteLength / 1024) + " KB)").run();
    return json({ ok: true, tamanho: corpo.byteLength });
  }
  return json({ erro: "N\xE3o encontrado" }, 404);
}

// src/crm.js — CRM Comercial (oportunidades, integração com o Quadro de OS, comissões)
var CRM_PERM = { crm: "com-crm", rel: "com-crm-rel", com: "com-comissoes" };
var crmPode = (u, k, write) => ehAdmin(u) || (write ? podeUsar(u, CRM_PERM[k]) : podeVer(u, CRM_PERM[k]));
var CRM_ETAPAS = ["montar", "montado", "enviado", "acao2", "acao3", "aprovado", "final"];
var CRM_CONTRATOS_PADRAO = [
  { id: "portaria", nome: "Portaria remota", modo: "mensal", venda: 3, equipe: 2 }, { id: "hibrida", nome: "Portaria híbrida", modo: "mensal", venda: 3, equipe: 2 },
  { id: "acesso", nome: "Controle de acesso", modo: "mensal", venda: 3, equipe: 2 }, { id: "monit", nome: "Monitoramento 24 horas", modo: "primeira", venda: 80, equipe: 20 },
  { id: "comodato", nome: "Comodato de equipamentos", modo: "primeira", venda: 80, equipe: 20 }, { id: "comodmonit", nome: "Comodato + monitoramento", modo: "primeira", venda: 80, equipe: 20 },
  { id: "rastreio", nome: "Rastreamento", modo: "primeira", venda: 80, equipe: 20 }];
var CRM_CONTRATO_POR_SERVICO = { "Portaria remota": "portaria", "Portaria híbrida": "hibrida", "Controle de acesso": "acesso", "Alarme monitorado": "monit", "Rastreamento monitorado": "rastreio" };
var CRM_REGRAS_PADRAO = { execucao: { venda: 3, equipe: 2 }, recorrente: { implantacao: false, inicio: 0 }, contratos: CRM_CONTRATOS_PADRAO, pesos: { auxiliar: 1, apoio: 1 } };
var crmHoje = () => isoDia(Date.now());
async function crmProxCod(env) {
  const r = await env.DB.prepare("SELECT MAX(CAST(substr(cod, 4) AS INTEGER)) AS n FROM crm_oportunidades").first();
  return "OP-" + String((r && r.n || 0) + 1).padStart(5, "0");
}
async function crmRegras(env) {
  const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'regras_comissao'").first();
  let R;
  try { R = r ? JSON.parse(r.valor) : CRM_REGRAS_PADRAO; } catch { R = CRM_REGRAS_PADRAO; }
  try { R = await crmRegrasComServicos(env, R); } catch (e) {}
  return R;
}
async function crmPessoas(env) {
  const [v, t] = await env.DB.batch([
    env.DB.prepare("SELECT id, nome FROM usuarios WHERE ativo = 1 AND vendedor = 1 ORDER BY nome COLLATE NOCASE"),
    env.DB.prepare("SELECT id, nome, equipe FROM usuarios WHERE ativo = 1 AND perfil = 'tecnico' ORDER BY nome COLLATE NOCASE")
  ]);
  return { vendedores: v.results, tecnicos: t.results };
}
async function crmInserir(env, op, quem) {
  const agora = Date.now();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    op.cod = await crmProxCod(env);
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO crm_oportunidades (id, cod, os_id, etapa, dados, versao, criado_em, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,1,?,?,?)")
          .bind(op.id, op.cod, op.osId || null, op.etapa, JSON.stringify(op), agora, agora, quem),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, quem, "crm", op.id, op.cod, (op.hist && op.hist.length ? op.hist[op.hist.length - 1].texto : "Oportunidade criada").slice(0, 300))
      ]);
      return op;
    } catch (e) {
      if (/os_id/i.test(String(e && e.message))) return null;      // já existe oportunidade para esta OS
      if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    }
  }
  throw new Error("cod");
}

function itemLev(r) {
  const pid = parseInt(r && r.pid, 10);
  const codigo = txt(r && r.codigo, 40);
  return { qtd: (parseInt(r && r.qtd, 10) || 0) + "x", nome: txt(r && r.nome, 120), obs: txt(r && r.obs, 200), codigo: codigo || undefined, pid: pid > 0 ? pid : undefined };
}
function itensLevValidos(lista) {
  return (Array.isArray(lista) ? lista : []).map(itemLev).filter((r) => r.nome && parseInt(r.qtd, 10) > 0).slice(0, 60);
}
/** Pedido do técnico: vários orçamentos na mesma visita, ou o formato antigo de um só. */
function levsDoPedido(c, dados) {
  const d = dados || {};
  if (Array.isArray(d.orcamentos)) {
    const vistos = {};
    return d.orcamentos.slice(0, 12).map((o, i) => {
      let id = txt(o && o.id, 40) || ("q-" + (i + 1));
      if (vistos[id]) id = id + "-" + (i + 1);
      vistos[id] = 1;
      return { id, titulo: txt(o && o.titulo, 80), itens: itensLevValidos(o && o.itens), obs: txt(o && o.obs, 1e3) };
    }).filter((o) => o.itens.length);
  }
  const itens = itensLevValidos(d.itens);
  if (!itens.length) return [];
  const id = (Array.isArray(c.levs) && c.levs[0] && c.levs[0].id) || ("os:" + c.id);
  return [{ id, titulo: txt(d.titulo, 80), itens, obs: txt(d.obs, 1e3) }];
}
function levsDaOs(os) {
  if (!os) return [];
  if (Array.isArray(os.levs) && os.levs.length) {
    return os.levs.map((o, i) => ({
      id: String((o && o.id) || ("q-" + i)).slice(0, 40),
      titulo: String((o && o.titulo) || "").trim().slice(0, 80),
      itens: Array.isArray(o && o.itens) ? o.itens : [],
      obs: String((o && o.obs) || "").slice(0, 2000)
    })).filter((o) => o.itens.some((i) => String(i.nome || "").trim()));
  }
  const lev = os.lev || {};
  const itens = Array.isArray(lev.itens) ? lev.itens : [];
  if (!itens.some((i) => String(i.nome || "").trim())) return [];
  return [{ id: "os:" + os.id, titulo: String(lev.titulo || "").trim().slice(0, 80), itens, obs: String(lev.obs || "").slice(0, 2000) }];
}
function mapItensLt(itens) {
  return (Array.isArray(itens) ? itens : []).map((i) => {
    const pid = parseInt(i.pid, 10);
    const codigo = String(i.codigo || "").trim().slice(0, 40);
    return { qtd: parseInt(String(i.qtd || "").replace(/\D+/g, ""), 10) || 1, nome: String(i.nome || "").trim().slice(0, 160), obs: String(i.obs || "").trim().slice(0, 160), codigo: codigo || undefined, pid: pid > 0 ? pid : undefined };
  }).filter((i) => i.nome);
}

// Visita de orçamento concluída no Quadro de OS (Executado/Finalizado, com orçamento levantado) → oportunidade no CRM
async function crmDaOS(env, os, quem) {
  if (!os || os.tipo !== "visita" || !(os.stage >= 6)) return;
  let lts = [];
  try { lts = await ltGarantirTodos(env, os); } catch (e) {}
  const quotes = levsDaOs(os);
  if (!os.lev) os.lev = quotes[0] ? { itens: quotes[0].itens, obs: quotes[0].obs, titulo: quotes[0].titulo } : { itens: [], obs: "" };
  if (!Array.isArray(os.lev.itens)) os.lev.itens = [];
  const ja = await env.DB.prepare("SELECT id FROM crm_oportunidades WHERE os_id = ?").bind(os.id).first();
  if (ja) return;
  let contato = "", tel = "";
  if (os.ticket) {
    const t = await env.DB.prepare("SELECT dados FROM tickets WHERE num = ?").bind(os.ticket).first();
    if (t) { try { const d = JSON.parse(t.dados); contato = d.contato && d.contato !== "—" ? d.contato : ""; tel = d.tel || d.telefone || ""; } catch {} }
  }
  const hoje = crmHoje();
  const lista = quotes.length ? quotes : [{ titulo: "", itens: os.lev.itens, obs: os.lev.obs || "" }];
  const itens = [];
  const obsPartes = [];
  for (const q of lista) {
    const pref = q.titulo ? "[" + q.titulo + "] " : "";
    for (const i of q.itens || []) itens.push({ q: parseInt(i.qtd, 10) || 1, d: pref + String(i.nome || "") + (i.obs ? " (" + i.obs + ")" : "") });
    if (q.obs) obsPartes.push((q.titulo ? q.titulo + ": " : "") + q.obs);
  }
  const n = itens.length;
  const levObs = obsPartes.join("\n");
  const ltTxt = lts.length ? " · " + lts.map((l) => "L.T. " + l.num + (l.titulo ? " (" + l.titulo + ")" : "")).join(", ") : "";
  const op = {
    id: "op-" + aleatorio(8), cod: "", cliente: os.cliente || "", contato, tel, cidade: os.cidade && os.cidade !== "—" ? os.cidade : "",
    servico: "", descricao: os.servico || os.obs || "", os: "OS-" + os.num, osId: os.id, ticketCom: os.ticketCom || null,
    tecnico: os.tecnico || "", tecnicoId: os.tecnicoId || null, visita: os.agDate || hoje, vendedor: "", aux: [], apoio: [],
    etapa: "montar", desde: hoje, criado: hoje, valor: 0, total: 0, prazo: 36, validade: "",
    itens,
    levObs,
    hist: [{ data: hoje, tipo: "sis", autor: "Sistema", texto: "Criada automaticamente ao concluir a visita técnica da OS " + os.num + ltTxt + " · levantado por " + (os.tecnico || "técnico") + " (" + (quotes.length > 1 ? quotes.length + " orçamentos · " : "") + n + (n === 1 ? " item" : " itens") + ")" + (levObs ? ". Obs. do técnico: " + levObs : "") }]
  };
  await leadNaOportunidade(env, os, op);
  const criada = await crmInserir(env, op, quem);
  if (criada) await leadLigarOp(env, os, criada);
}

// Orçamento com serviço mensal → OS de monitoramento ("Conectar"), separada da OS de instalação:
// a mensalidade é faturada em outra empresa (Angela, Âncora ou Belfer), escolhida na própria OS antes
// de finalizar. As duas OS ficam ligadas (irma). Nasce em "Aguardando agendamento".
async function abrirOsMensal(env, b, u) {
  const od = b.od, M = od && od.mensal && od.mensal.ativo !== false ? od.mensal : null;
  const svs = M && Array.isArray(M.itens) ? M.itens : [];
  if (!svs.length) return null;
  const agora = Date.now(), q = rotulo(agora);
  const lista = svs.map((s) => (s.qtd > 1 ? (Math.round(s.qtd) || 1) + "x " : "") + s.descricao).join(", ");
  const totalM = Number(M.total) || svs.reduce((x, s) => x + (Number(s.total) || 0), 0);
  const brlM = totalM.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  for (let tent = 0; tent < 3; tent++) {
    const num = await proximoNumero(env, "os"), id = "os-" + aleatorio(6);
    const dados = {
      id, num, tipo: "monit", sub: "Conectar", orc: b.orc, cliente: b.cliente || "", cidade: b.cidade || "—",
      obs: "Serviço mensal do orçamento " + b.orc + ": " + lista + " · " + brlM + "/mês" + (M.prazo_meses ? " · contrato de " + M.prazo_meses + " meses" : "") + (M.inicio ? " · início da cobrança: " + M.inicio : "") + "." + (b.irma ? " Conectar depois da instalação (OS " + b.irma.num + ")." : "") + " Escolha a empresa da mensalidade antes de finalizar.",
      servico: "Conectar monitoramento · serviço mensal do orçamento " + b.orc,
      stage: 3, agenda: "A agendar", tecnico: null, pending: null, itens: [],
      hist: [{ quando: q, quem: u.nome, acao: b.histTxt + " · OS de monitoramento (serviço mensal" + (b.irma ? "; instalação na OS " + b.irma.num : "") + ")" }],
      mensal: {
        itens: svs.map((s) => ({ codigo: s.codigo || "", descricao: s.descricao, unidade: s.unidade || "MÊS", qtd: s.qtd, preco: s.preco, desc: s.desc || 0, total: s.total, obs: s.obs || "" })),
        total: totalM, prazo_meses: M.prazo_meses || null, inicio: M.inicio || ""
      },
      omieEmpresaMensal: null
    };
    if (b.irma) dados.irma = { id: b.irma.id, num: b.irma.num, papel: "instalacao" };
    if (b.orcamento) dados.orcamento = b.orcamento;
    if (b.crm) dados.crm = b.crm;
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO ordens_servico (id, num, stage, dados, versao, atualizado_em, atualizado_por) VALUES (?,?,3,?,1,?,?)").bind(id, num, JSON.stringify(dados), agora, u.login),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", id, num, "OS de monitoramento (serviço mensal) aberta a partir do orçamento " + b.orc)
      ]);
      if (b.irma) {
        // a instalação aponta para esta OS
        const r = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(b.irma.id).first();
        if (r) {
          const d2 = JSON.parse(r.dados);
          d2.irma = { id, num, papel: "mensal" };
          d2.hist = (d2.hist || []).concat([{ quando: q, quem: u.nome, acao: "Serviço mensal separado na OS " + num + " (conectar monitoramento)" }]);
          await env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(JSON.stringify(d2), agora, u.login, b.irma.id).run();
        }
      }
      return { id, num };
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    }
  }
  return null;
}

// Oportunidade FECHADA → OS "Pedido aprovado (instalação)" no Quadro de OS
async function crmCriarOS(env, op, u) {
  const agora = Date.now(), q = rotulo(agora);
  let orcRow = null, od = null;
  try { orcRow = await orcDaOp(env, op); od = orcRow ? JSON.parse(orcRow.dados) : null; } catch (e) { orcRow = null; od = null; }
  const orc = orcRow ? orcRow.num : String(op.orc || "").trim() || op.cod;
  let itens;
  const svs = od && od.mensal && od.mensal.itens ? od.mensal.itens : [];
  const txtMensal = svs.length ? ". Serviço mensal: " + svs.map((s) => (s.qtd > 1 ? (Math.round(s.qtd) || 1) + "x " : "") + s.descricao).join(", ") + (od.mensal.prazo_meses ? " · contrato de " + od.mensal.prazo_meses + " meses" : "") : "";
  const comOd = od && od.comodato && od.comodato.ativo ? od.comodato : null;
  const txtComodato = comOd ? ". Comodato Angela · " + (comOd.meses || "?") + " meses · mensalidade " + Number(comOd.mensalidade || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) + " (" + String(comOd.pct_mes).replace(".", ",") + "% a.m. + " + String(comOd.pct_depreciacao).replace(".", ",") + "% depr.)" : "";
  if (od) {
    itens = (od.itens || []).filter((i) => i.tipo !== "servico").map((i) => ({ qtd: (Math.round(i.qtd) || 1) + "x", nome: (String(i.descricao || "") + (i.obs ? " (" + i.obs + ")" : "")).slice(0, 120), st: "pendente", prev: "" }));
    if (!itens.length) svs.forEach((s) => itens.push({ qtd: (Math.round(s.qtd) || 1) + "x", nome: (s.descricao + " (serviço mensal" + (s.obs ? " · " + s.obs : "") + ")").slice(0, 120), st: "pendente", prev: "" }));
  } else itens = (op.itens || []).map((i) => ({ qtd: (parseInt(i.q, 10) || 1) + "x", nome: String(i.d || "").slice(0, 120), st: "pendente", prev: "" })).filter((i) => i.nome);
  if (!itens.length && !(od && (od.itens || []).length)) itens = [{ qtd: "1x", nome: "Itens conforme orçamento " + orc, st: "pendente", prev: "" }];
  const tipoTxt = op.tv === "misto" ? "venda de execução + recorrente (contrato)" : op.tv === "recorrente" ? "venda recorrente (contrato)" : op.tv === "execucao" ? "venda de execução" : "venda";
  const histCrm = "OS aberta a partir da oportunidade " + op.cod + " (CRM · cliente fechou · orçamento " + orc + ")";
  if (od && svs.length && !(od.itens || []).length) {
    // só serviço mensal: não tem instalação, abre só a OS de monitoramento
    const so = await abrirOsMensal(env, { od, orc, cliente: op.cliente, cidade: op.cidade, histTxt: histCrm, orcamento: orcRow ? { id: orcRow.id, num: orcRow.num } : null, crm: { id: op.id, cod: op.cod } }, u);
    if (!so) throw new Error("num");
    if (orcRow) {
      try {
        await env.DB.prepare("UPDATE orcamentos SET os_id = ?, os_num = ?, status = 'aprovado', versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND os_id IS NULL").bind(so.id, so.num, Date.now(), u.login, orcRow.id).run();
      } catch (e) {}
    }
    return { id: so.id, num: so.num, orc: orcRow ? orcRow.num : null, n: svs.length, soMensal: true };
  }
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const num = await proximoNumero(env, "os"), id = "os-" + aleatorio(6);
    const dados = {
      id, num, tipo: "pedido", sub: null, orc, cliente: op.cliente || "", cidade: op.cidade || "—",
      obs: "Oportunidade " + op.cod + " fechada no CRM (" + tipoTxt + ")" + txtMensal + txtComodato + (op.descricao ? ". " + op.descricao : ""),
      servico: "Instalação conforme orçamento " + orc + (op.servico ? " · " + op.servico : "") + (comOd ? " · comodato Angela" : ""),
      stage: 0, agenda: "A agendar", tecnico: null, pending: null, itens,
      hist: [{ quando: q, quem: u.nome, acao: "OS aberta a partir da oportunidade " + op.cod + " (CRM · cliente fechou · orçamento " + orc + ")" + (comOd ? " · comodato Angela" : "") }],
      crm: { id: op.id, cod: op.cod }
    };
    if (comOd) { dados.comodato = comOd; dados.omieEmpresa = "angela"; }
    if (orcRow) dados.orcamento = { id: orcRow.id, num: orcRow.num };
    if (od) { const prodOrc = orcProdutos(od); dados.servicosOrc = orcServicos(od); dados.produtosOrc = prodOrc.itens; dados.descontoProd = prodOrc.desconto; }
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO ordens_servico (id, num, stage, dados, versao, atualizado_em, atualizado_por) VALUES (?,?,0,?,1,?,?)").bind(id, num, JSON.stringify(dados), agora, u.login),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", id, num, "OS aberta a partir da oportunidade " + op.cod + " (CRM)")
      ]);
      if (orcRow) {
        try {
          await env.DB.batch([
            env.DB.prepare("UPDATE orcamentos SET os_id = ?, os_num = ?, status = 'aprovado', versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND os_id IS NULL").bind(id, num, agora, u.login, orcRow.id),
            env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", orcRow.id, orcRow.num, "Aprovado · oportunidade " + op.cod + " fechada · OS " + num)
          ]);
        } catch (e) {}
      }
      // serviço mensal vai para uma OS própria (conectar monitoramento), ligada a esta
      const osMensal = od && svs.length ? await abrirOsMensal(env, { od, orc, cliente: op.cliente, cidade: op.cidade, histTxt: histCrm, irma: { id, num }, orcamento: orcRow ? { id: orcRow.id, num: orcRow.num } : null, crm: { id: op.id, cod: op.cod } }, u) : null;
      return { id, num, orc: orcRow ? orcRow.num : null, n: itens.length, mensal: osMensal };
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    }
  }
  throw new Error("num");
}

// Cálculo da comissão (mesma regra da tela) — gravado como "foto" no fechamento
function crmCalcComissao(o, R) {
  // Execução: paga uma vez (base = valor total). Recorrente: o TIPO DE CONTRATO define a forma —
  // "mensal" = % de cada mensalidade, todo mês, pelo prazo do contrato (0 = até o encerramento);
  // "primeira" = % da 1ª parcela, uma vez. Implantação (uma vez, na 1ª) se marcado nas regras.
  const tvx = o.tv || (["Portaria remota", "Portaria híbrida", "Alarme monitorado", "Rastreamento monitorado", "Postos de serviço"].includes(o.servico) ? "recorrente" : "execucao"), rec = tvx === "recorrente" || tvx === "misto", misto = tvx === "misto";
  const RR = R.recorrente || {}, pesos = R.pesos || {}, lista = Array.isArray(R.contratos) && R.contratos.length ? R.contratos : CRM_CONTRATOS_PADRAO;
  const tc = rec ? lista.find((t) => t.id === o.modalidade) || lista.find((t) => t.id === CRM_CONTRATO_POR_SERVICO[o.servico]) || lista[0] : null;
  const unica = !rec || tc.modo === "primeira", r = rec ? tc : R.execucao || {};
  const base = rec ? +o.valor || 0 : +o.total || 0, impl = rec && (misto || RR.implantacao) ? +o.total || 0 : 0;
  const pv = +r.venda || 0, pe = +r.equipe || 0, venda = base * pv / 100, pool = base * pe / 100, piv = misto ? +(R.execucao || {}).venda || 0 : pv, pie = misto ? +(R.execucao || {}).equipe || 0 : pe;
  const eq = [{ nome: o.vendedor, papel: "responsavel" }].concat((o.aux || []).filter((n) => n !== o.vendedor).map((n) => ({ nome: n, papel: "auxiliar" }))).concat((o.apoio || []).map((n) => ({ nome: n, papel: "apoio" })));
  // Responsável: só a comissão de venda. Comissão de equipe: dividida só entre auxiliares e apoio técnico (sem participantes, não é paga).
  const soma = eq.filter((p) => p.papel !== "responsavel").reduce((a, p) => a + (+pesos[p.papel] || 0), 0);
  const fr = (p) => p.papel === "responsavel" || !soma ? 0 : (+pesos[p.papel] || 0) / soma;
  return { rec, misto, unica, contrato: tc ? tc.nome : "", base, impl, parcelas: !rec || unica ? 1 : +o.prazo || 0, inicio: rec ? +RR.inicio || 0 : 0, pessoas: eq.map((p) => {
    const v = p.papel === "responsavel" ? venda : 0, e = pool * fr(p);
    return { ...p, venda: v, equipe: e, total: v + e, implVenda: p.papel === "responsavel" ? impl * piv / 100 : 0, implEquipe: impl * pie / 100 * fr(p) };
  }) };
}

async function crmSalvar(request, env, id, u) {
  if (!/^op-[a-z0-9]{6,40}$/.test(id)) return json({ erro: "Identificador inválido" }, 400);
  const corpo = await request.text();
  if (corpo.length > 3e5) return json({ erro: "Oportunidade grande demais" }, 413);
  let entrada; try { entrada = JSON.parse(corpo); } catch { return json({ erro: "JSON inválido" }, 400); }
  const dados = entrada && entrada.dados;
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return json({ erro: "Dados ausentes" }, 400);
  if (!CRM_ETAPAS.includes(dados.etapa)) return json({ erro: "Etapa inválida" }, 400);
  dados.id = id;
  const atual = await env.DB.prepare("SELECT versao, cod, os_id, dados FROM crm_oportunidades WHERE id = ?").bind(id).first();
  if (!atual) {
    if (!Array.isArray(dados.hist)) dados.hist = [];
    const op = await crmInserir(env, dados, u.login);
    return json({ id, versao: 1, dados: op });
  }
  if (entrada.versao !== atual.versao) return json({ erro: "conflito", atual: { versao: atual.versao, dados: JSON.parse(atual.dados) } }, 409);
  const antes = JSON.parse(atual.dados);
  if (!(ehAdmin(u) || (crmPode(u, "com") && !soProprio(u, "com-comissoes")) || crmPodeVer(antes, u))) return json({ erro: "Esta oportunidade está com o vendedor " + antes.vendedor + "." }, 403);
  dados.cod = atual.cod; dados.osId = antes.osId || dados.osId || null;
  if (antes.osInstalacao) dados.osInstalacao = antes.osInstalacao;      // a OS já criada nunca se perde
  if (antes.comLib) dados.comLib = antes.comLib;                         // comissão liberada pela OS finalizada
  if (antes.comRegras) dados.comRegras = antes.comRegras;                // regras de comissão do dia do fechamento não mudam
  let criouOS = null;
  const ops = [];
  if (dados.res && dados.res.st === "ganho" && !dados.osInstalacao) {
    criouOS = await crmCriarOS(env, dados, u);
    dados.osInstalacao = criouOS;
    if (Array.isArray(dados.hist)) dados.hist.push({ data: crmHoje(), tipo: "sis", autor: "Sistema", texto: criouOS.soMensal ? "OS " + criouOS.num + " (Monitoramento · conectar o serviço mensal) criada no Quadro de OS" + (criouOS.orc ? " a partir do orçamento " + criouOS.orc : "") + "." : "OS " + criouOS.num + " (Pedido aprovado · instalação) criada no Quadro de OS com " + (criouOS.n || (dados.itens || []).length || 1) + " item(ns)" + (criouOS.orc ? " do orçamento " + criouOS.orc : "") + "." + (criouOS.mensal ? " Serviço mensal na OS " + criouOS.mensal.num + " (conectar monitoramento)." : "") });
    const R = await crmRegras(env), agora = Date.now();
    if (!dados.comRegras) dados.comRegras = R;
    if (!dados.modalidade && (dados.tv === "recorrente" || dados.tv === "misto")) { const c0 = crmCalcComissao(dados, R), t0 = (R.contratos || CRM_CONTRATOS_PADRAO).find((t) => t.nome === c0.contrato); if (t0) dados.modalidade = t0.id; }
    // A comissão só entra quando a OS desta venda for finalizada no Quadro de OS (crmLiberarComissao).
    ops.push(env.DB.prepare("DELETE FROM crm_comissoes WHERE op_id = ?").bind(id));
    if (Array.isArray(dados.hist)) dados.hist.push({ data: crmHoje(), tipo: "sis", autor: "Sistema", texto: "A comissão desta venda entra quando a OS " + criouOS.num + " for finalizada no Quadro de OS." });
  }
  const agora = Date.now(), ult = Array.isArray(dados.hist) && dados.hist.length ? dados.hist[dados.hist.length - 1].texto : null;
  const r = await env.DB.batch([
    env.DB.prepare("UPDATE crm_oportunidades SET etapa = ?, dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(dados.etapa, JSON.stringify(dados), agora, u.login, id, atual.versao),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "crm", id, atual.cod, String(ult || "Oportunidade alterada").slice(0, 300)),
    ...ops
  ]);
  if (!r[0].meta.changes) return json({ erro: "conflito" }, 409);
  return json({ id, versao: atual.versao + 1, dados, criouOS });
}

var CRM_ARQ = /^\/api\/crm\/arquivos\/(op-[a-z0-9]{6,40})\/(doc[0-9]{6,20})$/;
async function crmRotas(request, env, url, u) {
  const p = url.pathname, m = request.method;
  const pode = { crm: crmPode(u, "crm"), rel: crmPode(u, "rel"), com: crmPode(u, "com") };
  if (!pode.crm && !pode.rel && !pode.com) return json({ erro: "Sem permissão para esta área." }, 403);
  // "Só o dele": Comissões / Relatórios comerciais só com as oportunidades em que a pessoa está na equipe
  pode.comProprio = soProprio(u, "com-comissoes");
  pode.relProprio = soProprio(u, "com-crm-rel");
  pode.tudoCom = ehAdmin(u) || (pode.com && !pode.comProprio);
  pode.tudoRel = ehAdmin(u) || (pode.rel && !pode.relProprio);
  pode.tudoBoard = pode.tudoCom; // o quadro do CRM segue a regra de antes (tudo só com Comissões completa)
  if (p === "/api/crm/ops" && m === "GET") {
    if (!CRM_REVISOU_EXCLUIDAS) { CRM_REVISOU_EXCLUIDAS = true; try { await crmRevisarOsExcluidas(env); } catch (e) { /* tenta de novo no próximo início */ CRM_REVISOU_EXCLUIDAS = false; } }
    try { await crmRevisarComissoes(env); } catch (e) { /* a lista abre mesmo assim */ }
    const { results } = await env.DB.prepare("SELECT versao, dados FROM crm_oportunidades ORDER BY criado_em").all();
    const verTudo = pode.tudoCom || pode.tudoRel;
    return json({ docs: results.map((r) => ({ versao: r.versao, dados: JSON.parse(r.dados) })).filter((x) => verTudo || crmPodeVer(x.dados, u)), verTudo, pessoas: await crmPessoas(env), pode, eu: { id: u.id, nome: u.nome, login: u.login, admin: ehAdmin(u) }, regras: await crmRegras(env), agora: Date.now(), vinc: await crmVinculos(env).catch(() => ({})) });
  }
  const mo = p.match(/^\/api\/crm\/ops\/([^/]+)$/);
  if (mo && m === "DELETE") {
    if (!ehAdmin(u)) return json({ erro: "Só o administrador pode excluir oportunidades." }, 403);
    return crmExcluir(env, mo[1], u);
  }
  if (mo && m === "PUT") {
    if (!pode.crm) return json({ erro: "Sem permissão para alterar oportunidades." }, 403);
    return crmSalvar(request, env, mo[1], u);
  }
  if (p === "/api/crm/regras") {
    if (m === "GET") return json({ regras: await crmRegras(env) });
    if (!pode.com || pode.comProprio) return json({ erro: "Sem permissão para alterar as regras de comissão." }, 403);
    if (m === "PUT") {
      let d; try { d = await lerJson(request, 5e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
      const n = (v) => Math.max(0, Math.min(100, +v || 0));
      const R = { execucao: { venda: n(d.execucao && d.execucao.venda), equipe: n(d.execucao && d.execucao.equipe) },
        recorrente: { implantacao: !!(d.recorrente && d.recorrente.implantacao), inicio: d.recorrente && +d.recorrente.inicio ? 1 : 0 },
        contratos: (Array.isArray(d.contratos) ? d.contratos : CRM_CONTRATOS_PADRAO).slice(0, 40).map((t, i) => ({ id: String(t.id || "t" + i).replace(/[^a-z0-9_-]/gi, "").slice(0, 30) || "t" + i, nome: String(t.nome || "Tipo " + (i + 1)).slice(0, 60), modo: t.modo === "mensal" ? "mensal" : "primeira", venda: n(t.venda), equipe: n(t.equipe) })),
        pesos: { auxiliar: n(d.pesos && d.pesos.auxiliar), apoio: n(d.pesos && d.pesos.apoio) } };
      await env.DB.prepare("INSERT INTO crm_config (chave, valor) VALUES ('regras_comissao', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify(R)).run();
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "crm", "regras", null, "Regras de comissão alteradas").run();
      return json({ ok: true, regras: await crmRegras(env) });
    }
  }
  if (p === "/api/crm/comissoes" && m === "GET") {
    // Administrador / Financeiro (acesso a Comissões) vê todos; os demais só as próprias.
    const { results } = pode.com ? await env.DB.prepare("SELECT * FROM crm_comissoes ORDER BY fechado_em").all()
      : await env.DB.prepare("SELECT * FROM crm_comissoes WHERE pessoa = ? ORDER BY fechado_em").bind(u.nome || "").all();
    return json({ comissoes: results });
  }
  const ma = p.match(CRM_ARQ);
  if (ma) {
    if (!env.FOTOS) return json({ erro: "Armazenamento indisponível." }, 503);
    const chave = "crm/" + ma[1] + "/" + ma[2];
    if (m === "GET") {
      const obj = await env.FOTOS.get(chave);
      if (!obj) return json({ erro: "Arquivo não encontrado" }, 404);
      const nome = (obj.customMetadata && obj.customMetadata.nome) || ma[2];
      return new Response(obj.body, { headers: { "content-type": obj.httpMetadata && obj.httpMetadata.contentType || "application/octet-stream", "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(nome), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
    }
    if (!pode.crm) return json({ erro: "Sem permissão." }, 403);
    if (m === "PUT") {
      const corpo = await request.arrayBuffer();
      if (!corpo.byteLength || corpo.byteLength > 15 * 1024 * 1024) return json({ erro: "Arquivo vazio ou maior que 15 MB." }, 400);
      const nome = decodeURIComponent(request.headers.get("x-nome") || ma[2]).slice(0, 200);
      const tipo = (request.headers.get("content-type") || "application/octet-stream").slice(0, 100);
      await env.FOTOS.put(chave, corpo, { httpMetadata: { contentType: tipo }, customMetadata: { nome, usuario: u.login, enviado: String(Date.now()) } });
      return json({ ok: true, tamanho: corpo.byteLength });
    }
    if (m === "DELETE") { await env.FOTOS.delete(chave); return json({ ok: true }); }
  }
  return json({ erro: "Não encontrado" }, 404);
}


// Tela do CRM: arquivo guardado no R2 (atualiza sem nova publicação do Worker)
async function crmTela(env) {
  const obj = env.FOTOS ? await env.FOTOS.get("telas/crm.html") : null;
  if (!obj) return new Response("Tela do CRM ainda não enviada.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", ...SEG } });
  return new Response(obj.body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", ...SEG } });
}

var CAD_PERM={parceiros:"cad-parceiros",produtos:"cad-produtos"};var cadPode=(u,k,write)=>ehAdmin(u)||(write?podeUsar(u,CAD_PERM[k]):podeVer(u,CAD_PERM[k]));var CAD_TAGS_PADRAO=["Cliente","Fornecedor","Transportadora","Funcionário","Belfer"];function cadNorm(s){return String(s==null?"":s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}var soDig=s=>String(s==null?"":s).replace(/\D+/g,"");var cadTxt=(v,max)=>v==null||v===""?null:String(v).replace(/\s+/g," ").trim().slice(0,max||200)||null;function cadNum(v){if(v==null||v==="")return null;if(typeof v==="number")return isFinite(v)?v:null;let s=String(v).replace(/[^\d.,-]/g,"");if(!s)return null;if(s.indexOf(",")>=0)s=s.replace(/\./g,"").replace(",",".");const n=parseFloat(s);return isFinite(n)?n:null}function cadTags(v){let arr=Array.isArray(v)?v:String(v||"").split(",");const out=[];for(const t of arr){const x=String(t||"").replace(/\s+/g," ").trim().slice(0,30);if(x&&!out.some(o=>o.toLowerCase()===x.toLowerCase()))out.push(x)}return out.slice(0,12)}function cadBuscaParceiro(p){return cadNorm([p.razao,p.fantasia,p.documento,p.contato,p.cidade,p.email,p.telefone,(p.tags||[]).join(" ")].join(" "))}function cadBuscaProduto(p){return cadNorm([p.codigo,p.descricao,p.marca,p.modelo,p.ean,p.caracteristicas,p.familia].join(" "))}function cadLimpaParceiro(d){const doc=soDig(d.documento);const p={documento:doc||null,tipo_pessoa:doc.length===11?"PF":doc.length===14?"PJ":null,razao:cadTxt(d.razao,160),fantasia:cadTxt(d.fantasia,160),tags:cadTags(d.tags),situacao:d.situacao==="Inativo"?"Inativo":"Ativo",telefone:cadTxt(d.telefone,80),contato:cadTxt(d.contato,120),email:cadTxt(d.email,200),cidade:cadTxt(d.cidade,80),uf:cadTxt(d.uf,2),endereco:cadTxt(d.endereco,200),bairro:cadTxt(d.bairro,100),cep:cadTxt(d.cep,10),ie:cadTxt(d.ie,30),im:cadTxt(d.im,30),obs:cadTxt(d.obs,1e3)};if(p.uf)p.uf=p.uf.toUpperCase();return p}function cadLimpaProduto(d){return{codigo:cadTxt(d.codigo,40),descricao:cadTxt(d.descricao,200),familia:cadTxt(d.familia,60),unidade:(cadTxt(d.unidade,6)||"UN").toUpperCase(),ncm:cadTxt(d.ncm,12),cest:cadTxt(d.cest,12),ean:cadTxt(d.ean,20),marca:cadTxt(d.marca,60),modelo:cadTxt(d.modelo,60),preco_venda:cadNum(d.preco_venda),custo:cadNum(d.custo),estoque:cadNum(d.estoque)||0,garantia_dias:cadNum(d.garantia_dias)==null?null:Math.round(cadNum(d.garantia_dias)),tipo_item:cadTxt(d.tipo_item,60),caracteristicas:cadTxt(precTextoLivre(d.caracteristicas),500),situacao:d.situacao==="Inativo"?"Inativo":"Ativo"}}var PARC_COLS=["documento","tipo_pessoa","razao","fantasia","tags","situacao","telefone","contato","email","cidade","uf","endereco","bairro","cep","ie","im","obs"];var PROD_COLS=["codigo","descricao","familia","unidade","ncm","cest","ean","marca","modelo","preco_venda","custo","estoque","garantia_dias","tipo_item","caracteristicas","situacao"];function cadSaidaParceiro(r){if(!r)return r;const o=Object.assign({},r);try{o.tags=JSON.parse(r.tags||"[]")}catch{o.tags=[]}try{o.extra=JSON.parse(r.extra||"{}")}catch{o.extra={}}delete o.busca;return o}function cadSaidaProduto(r){if(!r)return r;const o=Object.assign({},r);try{o.extra=JSON.parse(r.extra||"{}")}catch{o.extra={}}delete o.busca;return o}function cadWhereBusca(q,alias){const pal=cadNorm(q).split(" ").filter(Boolean).slice(0,6);const sql=pal.map(()=>`${alias}.busca LIKE ?`).join(" AND ");return{sql:sql,args:pal.map(p=>"%"+p+"%")}}async function cadUltimasCompras(env,ids){const out={};if(!ids.length)return out;const marc=ids.map(()=>"?").join(",");const{results:results}=await env.DB.prepare(`SELECT h.produto_id, h.preco, h.fornecedor_nome, h.data FROM compras_historico h\n      WHERE h.produto_id IN (${marc})\n        AND h.id = (SELECT h2.id FROM compras_historico h2 WHERE h2.produto_id = h.produto_id ORDER BY h2.data DESC, h2.id DESC LIMIT 1)`).bind(...ids).all();for(const r of results)out[r.produto_id]={preco:r.preco,fornecedor:r.fornecedor_nome,data:r.data};return out}async function cadBusca(env,url){const tipo=url.searchParams.get("tipo")||"produto";const q=(url.searchParams.get("q")||"").slice(0,80);const lim=Math.min(30,Math.max(1,parseInt(url.searchParams.get("limite")||"12",10)||12));const w=cadWhereBusca(q,"t");if(tipo==="produto"){const qn=cadNorm(q);const{results:results}=await env.DB.prepare(`SELECT t.id, t.codigo, t.descricao, t.unidade, t.estoque, t.preco_venda, t.custo, t.markup, t.marca, t.modelo, t.situacao\n         FROM produtos t WHERE t.situacao = 'Ativo' ${w.sql?"AND "+w.sql:""}\n        ORDER BY (t.origem = 'omie') DESC, (lower(t.codigo) = ?) DESC, (lower(t.descricao) = ?) DESC, (lower(t.descricao) LIKE ?) DESC, (t.busca LIKE ?) DESC, length(t.descricao), t.descricao COLLATE NOCASE LIMIT ?`).bind(...w.args,String(q).trim().toLowerCase(),String(q).trim().toLowerCase(),String(q).trim().toLowerCase()+"%",qn+"%",lim).all();const cfg=await precConfig(env);const ult=await cadUltimasCompras(env,results.map(r=>r.id));const itens=results.map(r=>{const pr=precCalcular(Object.assign({},r,{ultima:ult[r.id]||null}),cfg);return Object.assign({},r,{markup:pr.markup,preco_sug:pr.sugerido});});return json({itens:itens})}const tag=tipo==="cliente"?"Cliente":tipo==="fornecedor"?"Fornecedor":tipo==="transportadora"?"Transportadora":null;const exigeTag=!!(tag&&tag!=="Fornecedor");const{results:results}=await env.DB.prepare(`SELECT t.id, t.documento, t.tipo_pessoa, t.razao, t.fantasia, t.tags, t.telefone, t.contato, t.email, t.cidade, t.uf, t.endereco, t.bairro, t.situacao\n       FROM parceiros t\n      WHERE t.situacao = 'Ativo' ${exigeTag?"AND EXISTS (SELECT 1 FROM json_each(t.tags) j WHERE j.value = ?)":""} ${w.sql?"AND "+w.sql:""}\n      ORDER BY (t.origem = 'omie') DESC, ${tag==="Fornecedor"?"CASE WHEN EXISTS (SELECT 1 FROM json_each(t.tags) j WHERE j.value = 'Fornecedor') THEN 0 ELSE 1 END,":""} COALESCE(t.fantasia, t.razao) COLLATE NOCASE LIMIT ?`).bind(...exigeTag?[tag]:[],...w.args,lim).all();return json({itens:results.map(cadSaidaParceiro)})}async function cadListar(env,url,tipo){const q=(url.searchParams.get("q")||"").slice(0,80);const pag=Math.max(1,parseInt(url.searchParams.get("pagina")||"1",10)||1);const por=50;const sit=url.searchParams.get("situacao")||"Ativo";const w=cadWhereBusca(q,"t");const cond=[],args=[];if(sit!=="todos"){cond.push("t.situacao = ?");args.push(sit==="Inativo"?"Inativo":"Ativo")}if(w.sql){cond.push(w.sql);args.push(...w.args)}if(tipo==="parceiros"){const tags=(url.searchParams.get("tags")||"").split(",").map(s=>s.trim()).filter(Boolean).slice(0,5);for(const t of tags){cond.push("EXISTS (SELECT 1 FROM json_each(t.tags) j WHERE j.value = ?)");args.push(t)}}if(tipo==="produtos"&&url.searchParams.get("estoque")==="1")cond.push("t.estoque > 0");if(tipo==="produtos"&&url.searchParams.get("familia")){const fm=url.searchParams.get("familia");if(fm==="__sem__")cond.push("(t.familia IS NULL OR trim(t.familia) = '')");else{cond.push("lower(trim(t.familia)) = lower(?)");args.push(fm.slice(0,80))}}if(tipo==="produtos")famCondFora(url.searchParams.get("familias_fora"),cond,args);if(tipo==="produtos"&&url.searchParams.get("custo")==="sem")cond.push("(t.custo IS NULL OR t.custo <= 0)");if(tipo==="produtos"&&url.searchParams.get("markup")==="abaixo"){const ids=await precIdsAbaixo(env,cond,args);cond.push(ids.length?"t.id IN ("+ids.join(",")+")":"1 = 0")}const where=cond.length?"WHERE "+cond.join(" AND "):"";const tabela=tipo==="parceiros"?"parceiros":"produtos";const ordem=tipo==="parceiros"?"COALESCE(t.fantasia, t.razao) COLLATE NOCASE":"t.descricao COLLATE NOCASE";const[lista,total]=await env.DB.batch([env.DB.prepare(`SELECT t.* FROM ${tabela} t ${where} ORDER BY ${ordem} LIMIT ? OFFSET ?`).bind(...args,por,(pag-1)*por),env.DB.prepare(`SELECT COUNT(*) AS n FROM ${tabela} t ${where}`).bind(...args)]);const out={total:total.results[0].n,pagina:pag,por:por,itens:[]};if(tipo==="parceiros"){out.itens=lista.results.map(cadSaidaParceiro);const{results:results}=await env.DB.prepare("SELECT j.value AS tag, COUNT(*) AS n FROM parceiros p, json_each(p.tags) j GROUP BY j.value ORDER BY n DESC").all();const vistas=results.map(r=>({tag:r.tag,n:r.n}));for(const t of CAD_TAGS_PADRAO)if(!vistas.some(v=>v.tag===t))vistas.push({tag:t,n:0});out.tags=vistas}else{out.itens=lista.results.map(cadSaidaProduto);const ult=await cadUltimasCompras(env,out.itens.map(p=>p.id));out.itens.forEach(p=>p.ultima=ult[p.id]||null);await precInfo(env,out.itens)}return json(out)}async function cadSalvar(env,request,u,tipo,id){let d;try{d=await lerJson(request,2e4)}catch{return json({erro:"Dados inválidos"},400)}const agora=Date.now();if(tipo==="parceiros"){const p=cadLimpaParceiro(d);if(!p.razao)return json({erro:"Informe a razão social ou o nome."},400);if(!p.tags.length)return json({erro:"Marque pelo menos uma tag (Cliente, Fornecedor…)."},400);const busca=cadBuscaParceiro(p);const vals=PARC_COLS.map(c=>c==="tags"?JSON.stringify(p.tags):p[c]);if(!id){const r=await env.DB.prepare(`INSERT INTO parceiros (${PARC_COLS.join(",")}, busca, origem, criado_em, atualizado_em, atualizado_por) VALUES (${PARC_COLS.map(()=>"?").join(",")},?,?,?,?,?)`).bind(...vals,busca,"sgo",agora,agora,u.login).run();const novo=await env.DB.prepare("SELECT * FROM parceiros WHERE id = ?").bind(r.meta.last_row_id).first();return json({item:cadSaidaParceiro(novo)},201)}const r=await env.DB.prepare(`UPDATE parceiros SET ${PARC_COLS.map(c=>c+" = ?").join(", ")}, busca = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ? AND versao = ?`).bind(...vals,busca,agora,u.login,id,parseInt(d.versao,10)||0).run();if(!r.meta.changes)return json({erro:"Outra pessoa alterou este cadastro. Abra de novo para ver a versão atual."},409);return json({item:cadSaidaParceiro(await env.DB.prepare("SELECT * FROM parceiros WHERE id = ?").bind(id).first())})}return precSalvarProduto(env,d,u,id,agora)}async function cadImportar(env,request,u){let d;try{d=await lerJson(request,9e5)}catch{return json({erro:"Arquivo grande demais para um lote"},413)}const tipo=d.tipo==="produtos"?"produtos":"parceiros";if(!cadPode(u,tipo))return json({erro:"Sem permissão para importar "+(tipo==="produtos"?"produtos":"clientes e fornecedores")+"."},403);const linhas=Array.isArray(d.linhas)?d.linhas.slice(0,600):[];const agora=Date.now();let novos=0,atualizados=0,ignorados=0;const ops=[];if(tipo==="produtos"){const{results:results}=await env.DB.prepare("SELECT id, codigo FROM produtos").all();const porCod=new Map(results.map(r=>[r.codigo.toLowerCase(),r.id]));for(const l of linhas){const p=cadLimpaProduto(l);if(!p.codigo||!p.descricao){ignorados++;continue}const extra=JSON.stringify(l.extra||{});const busca=cadBuscaProduto(p);const ex=porCod.get(p.codigo.toLowerCase());if(ex){ops.push(env.DB.prepare(`UPDATE produtos SET ${PROD_COLS.filter(c=>c!=="custo"&&c!=="preco_venda").map(c=>c+" = ?").join(", ")}, custo = COALESCE(?, custo), preco_venda = COALESCE(preco_venda, ?), extra = ?, busca = ?, origem = 'omie', atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?`).bind(...PROD_COLS.filter(c=>c!=="custo"&&c!=="preco_venda").map(c=>p[c]),p.custo,p.preco_venda,extra,busca,agora,u.login,ex));atualizados++}else{ops.push(env.DB.prepare(`INSERT INTO produtos (${PROD_COLS.join(",")}, extra, busca, origem, criado_em, atualizado_em, atualizado_por) VALUES (${PROD_COLS.map(()=>"?").join(",")},?,?,'omie',?,?,?)`).bind(...PROD_COLS.map(c=>p[c]),extra,busca,agora,agora,u.login));porCod.set(p.codigo.toLowerCase(),-1);novos++}}}else{const{results:results}=await env.DB.prepare("SELECT id, documento, endereco, razao, tags FROM parceiros").all();const chave=(doc,end,raz)=>doc?doc+"|"+cadNorm(end):"s|"+cadNorm(raz);const mapa=new Map(results.map(r=>[chave(r.documento,r.endereco,r.razao),r]));for(const l of linhas){const p=cadLimpaParceiro(l);if(!p.razao){ignorados++;continue}const k=chave(p.documento,p.endereco,p.razao);const ex=mapa.get(k);const extra=JSON.stringify(l.extra||{});if(ex){let tagsAnt=[];try{tagsAnt=JSON.parse(ex.tags||"[]")}catch{}p.tags=cadTags(tagsAnt.concat(p.tags));const busca=cadBuscaParceiro(p);ops.push(env.DB.prepare(`UPDATE parceiros SET ${PARC_COLS.map(c=>c+" = ?").join(", ")}, extra = ?, busca = ?, origem = 'omie', atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?`).bind(...PARC_COLS.map(c=>c==="tags"?JSON.stringify(p.tags):p[c]),extra,busca,agora,u.login,ex.id));ex.tags=JSON.stringify(p.tags);atualizados++}else{const busca=cadBuscaParceiro(p);ops.push(env.DB.prepare(`INSERT INTO parceiros (${PARC_COLS.join(",")}, extra, busca, origem, criado_em, atualizado_em, atualizado_por) VALUES (${PARC_COLS.map(()=>"?").join(",")},?,?,'omie',?,?,?)`).bind(...PARC_COLS.map(c=>c==="tags"?JSON.stringify(p.tags):p[c]),extra,busca,agora,agora,u.login));mapa.set(k,{id:-1,tags:JSON.stringify(p.tags)});novos++}}}for(let i=0;i<ops.length;i+=80)await env.DB.batch(ops.slice(i,i+80));if(tipo==="produtos")await famGarantir(env,linhas.map(l=>l&&l.familia),u.login);await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"cadastros",tipo,null,`Importação Omie: ${novos} novos, ${atualizados} atualizados, ${ignorados} ignorados`).run();return json({ok:true,novos:novos,atualizados:atualizados,ignorados:ignorados})}async function cadProdutosInfo(env,request){let d;try{d=await lerJson(request,1e4)}catch{return json({erro:"Dados inválidos"},400)}const ids=[...new Set((Array.isArray(d.ids)?d.ids:[]).map(x=>parseInt(x,10)).filter(Boolean))].slice(0,300);if(!ids.length)return json({itens:[]});const{results}=await env.DB.prepare(`SELECT id, codigo, descricao, unidade, estoque, preco_venda, custo, markup FROM produtos WHERE id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();const cfg=await precConfig(env);const ult=await cadUltimasCompras(env,ids);return json({itens:results.map(r=>{const pr=precCalcular(Object.assign({},r,{ultima:ult[r.id]||null}),cfg);return{id:r.id,codigo:r.codigo,descricao:r.descricao,unidade:r.unidade,estoque:r.estoque,preco_venda:r.preco_venda,custo:r.custo,markup:pr.markup,preco_sug:pr.sugerido,custo_ref:pr.custo_ref,ultima:ult[r.id]?{preco:Number(ult[r.id].preco)||null,data:ult[r.id].data||null,fornecedor:ult[r.id].fornecedor||null}:null}})})}
async function cadRotas(request,env,url,u){const foto=await produtoFotoCad(request,env,url,u);if(foto)return foto;const p=url.pathname,m=request.method;if(p==="/api/cadastros/precificacao/conferir"&&m==="POST")return precConferir(env,request,u);if(p==="/api/cadastros/precificacao/aplicar-abaixo"&&m==="POST")return precAplicarAbaixo(env,request,u);if(p==="/api/cadastros/familias"||p.startsWith("/api/cadastros/familias/"))return famRotas(request,env,url,u);if(p==="/api/cadastros/busca"&&m==="GET")return cadBusca(env,url);if(p==="/api/cadastros/produtos/info"&&m==="POST")return cadProdutosInfo(env,request);if(p==="/api/cadastros/importar"&&m==="POST")return cadImportar(env,request,u);const r=p.match(/^\/api\/cadastros\/(parceiros|produtos)(?:\/(\d+))?$/);if(!r)return json({erro:"Não encontrado"},404);const tipo=r[1],id=r[2]?parseInt(r[2],10):null;if(m==="GET"&&id){const row=await env.DB.prepare(`SELECT * FROM ${tipo} WHERE id = ?`).bind(id).first();if(!row)return json({erro:"Não encontrado"},404);return json({item:tipo==="parceiros"?cadSaidaParceiro(row):await precComUltima(env,cadSaidaProduto(row))})}if(!cadPode(u,tipo)&&!(m==="GET"&&u.permissoes.includes("op-compras")))return json({erro:"Sem permissão para esta área."},403);if(m==="GET")return cadListar(env,url,tipo);if(m==="POST"&&!id)return cadSalvar(env,request,u,tipo,null);if(m==="PUT"&&id)return cadSalvar(env,request,u,tipo,id);return json({erro:"Não encontrado"},404)}var COMPRAS_PERM="op-compras";var cmpPode=u=>ehAdmin(u)||u.permissoes.includes(COMPRAS_PERM);var cmpHoje=()=>isoDia(Date.now());function cmpAddUteis(iso,n){const[a,mm,dd]=iso.split("-").map(Number);const d=new Date(Date.UTC(a,mm-1,dd));let c=0;while(c<n){d.setUTCDate(d.getUTCDate()+1);const w=d.getUTCDay();if(w!==0&&w!==6)c++}return d.toISOString().slice(0,10)}var cmpQtd=q=>Math.max(1,parseInt(String(q==null?"":q).replace(/\D+/g,""),10)||1);async function cmpProxNum(env,tabela,pre,dig){const r=await env.DB.prepare(`SELECT MAX(CAST(substr(num, ${pre.length+2}) AS INTEGER)) AS n FROM ${tabela}`).first();return pre+"-"+String((r&&r.n||0)+1).padStart(dig||4,"0")}async function cmpCatalogo(env){const[p,v]=await env.DB.batch([env.DB.prepare("SELECT id, codigo, descricao, unidade, estoque, custo, preco_venda FROM produtos"),env.DB.prepare("SELECT chave, produto_id FROM compras_vinculos")]);const porId=new Map,porDesc=new Map,porCod=new Map;for(const r of p.results){porId.set(r.id,r);porDesc.set(cadNorm(r.descricao),r.id);porCod.set(String(r.codigo).toLowerCase(),r.id)}const vinc=new Map(v.results.map(r=>[r.chave,r.produto_id]));const resolver=nome=>{const n=cadNorm(nome);if(vinc.has(n)&&porId.has(vinc.get(n)))return vinc.get(n);if(porDesc.has(n))return porDesc.get(n);const m=String(nome||"").match(/\[(?:c[oó]d\.?\s*)?([^\]]{1,40})\]\s*$/i);if(m&&porCod.has(m[1].trim().toLowerCase()))return porCod.get(m[1].trim().toLowerCase());return null};return{porId:porId,resolver:resolver}}async function cmpCotacoesAbertas(env){const{results:results}=await env.DB.prepare("SELECT id, num, dados FROM compras_cotacoes WHERE status = 'aberta'").all();return results.map(r=>({id:r.id,num:r.num,dados:JSON.parse(r.dados)}))}/* Solicitação de compra: "pendente" até alguém com "Autoriza solicitação de compra" (Usuários) aprovar */
/* Análise financeira: do orçamento (Usuários › Orçamentos) e da OS finalizada / Relatório financeiro (Usuários › Quadro de OS) */
function verFinanceiro(u){return ehAdmin(u)||!!(u&&u.ver_financeiro)}
function verFinOs(u){return ehAdmin(u)||!!(u&&u.ver_fin_os)}
function verValCtr(u){return ehAdmin(u)||!!(u&&u.ver_val_ctr)}
function podeBonificar(u){return ehAdmin(u)||!!(u&&u.bonifica_os)}
function cmpAutoriza(u){return ehAdmin(u)||!!(u&&u.autoriza_sc)}
async function cmpFila(env,u){const[osR,scR,cotR,pedR]=await env.DB.batch([env.DB.prepare("SELECT id, num, stage, dados, atualizado_em FROM ordens_servico WHERE stage < 7"),env.DB.prepare("SELECT * FROM compras_solicitacoes WHERE status IN ('pendente','aberto','cotacao','comprado') ORDER BY criado_em DESC LIMIT 300"),env.DB.prepare("SELECT id, num, status, dados, criado_em, atualizado_em FROM compras_cotacoes ORDER BY criado_em DESC LIMIT 60"),env.DB.prepare("SELECT * FROM compras_pedidos ORDER BY criado_em DESC LIMIT 60")]);const cat=await cmpCatalogo(env);const naCot=new Map;for(const c of cotR.results){if(c.status!=="aberta")continue;const d=JSON.parse(c.dados);for(const l of d.linhas||[])for(const o of l.origem||[])naCot.set(o.tipo==="os"?"os:"+o.os_id+":"+o.idx:cmpScChave(o.id,o.idx),c.num)}const prodInfo=pid=>{const p=pid?cat.porId.get(pid):null;return p?{id:p.id,codigo:p.codigo,descricao:p.descricao,unidade:p.unidade,estoque:p.estoque,custo:p.custo}:null};const origens=[];for(const r of osR.results){let d;try{d=JSON.parse(r.dados)}catch{continue}const stageOs=Number.isFinite(Number(d.stage))?Number(d.stage):Number(r.stage);if(!(stageOs>=1&&stageOs<=3))continue;const itens=[];(d.itens||[]).forEach((it,idx)=>{if(it.st!=="comprar"&&it.st!=="comprado")return;const k="os:"+r.id+":"+idx;const st=it.st==="comprado"?"comprado":naCot.has(k)?"cotacao":"aberto";itens.push({chave:k,idx:idx,qtd:cmpQtd(it.qtd),nome:it.nome,st:st,cot:naCot.get(k)||null,prev:it.prev||null,produto:prodInfo(cat.resolver(it.nome))})});if(!itens.length)continue;origens.push({tipo:"os",id:r.id,num:"OS "+r.num,cliente:d.cliente||"",cidade:d.cidade||"",agenda:d.agDate||d.agenda||"",desde:r.atualizado_em,osTipo:d.tipo,itens:itens})}for(const r of scR.results){const d=JSON.parse(r.dados);const its=cmpScItens(d);origens.push({tipo:"sc",id:r.id,num:r.num,pendente:r.status==="pendente",criado_por:r.criado_por,cliente:d.titulo||"",solicitante:d.solicitante,setor:d.setor,motivo:d.motivo||"",link:d.link||"",precisa:d.precisa||"",urgente:!!d.urgente,desde:r.criado_em,destino:d.destino,itens:its.map(function(it){const k=cmpScChave(r.id,it.idx);const stItem=it.st==="comprado"||r.status==="comprado"?"comprado":r.status==="pendente"?"pendente":naCot.has(k)?"cotacao":"aberto";return{chave:k,qtd:it.qtd,nome:it.descricao,st:stItem,cot:naCot.get(k)||null,prev:r.prev,produto:prodInfo(it.produto_id),un:it.unidade,link:it.link||""}})})}const cotacoes=cotR.results.map(c=>{const d=JSON.parse(c.dados);const resp=(d.forn||[]).map((f,i)=>(d.linhas||[]).filter(l=>cadNum((d.precos[l.k]||[])[i])!=null).length);return{id:c.id,num:c.num,status:c.status,criado_em:c.criado_em,empresa:d.empresa||"angela",origens:[...new Set((d.linhas||[]).flatMap(l=>(l.origem||[]).map(o=>o.num)))],produtos:(d.linhas||[]).length,forn:(d.forn||[]).map((f,i)=>({nome:f.nome,respondeu:resp[i]})),total:d.totalEscolha||null}});const pedidos=pedR.results.map(p=>Object.assign({},p,{dados:JSON.parse(p.dados)}));return json({hoje:cmpHoje(),origens:origens,cotacoes:cotacoes,pedidos:pedidos,podeAutorizar:cmpAutoriza(u)})}/* Guarda quem cancelou a solicitação (aparece no relatório). */
async function cmpMarcarCancelada(env,id,u){try{const sc=await env.DB.prepare("SELECT dados FROM compras_solicitacoes WHERE id = ?").bind(id).first();if(!sc)return;const dd=JSON.parse(sc.dados||"{}");dd.cancelamento={por:u.nome||u.login,quando:Date.now()};await env.DB.prepare("UPDATE compras_solicitacoes SET dados = ? WHERE id = ?").bind(JSON.stringify(dd),id).run()}catch(e){}}
/* Relatório de solicitações de compra: aprovada ou recusada, por quem, quando e o motivo. "so" = só as do próprio usuário. */
async function cmpRelSC(env,url,u,so){const dia=/^\d{4}-\d{2}-\d{2}$/,de=url.searchParams.get("de")||"",ate=url.searchParams.get("ate")||"";const BR=3*36e5;const ini=dia.test(de)?Date.parse(de+"T00:00:00Z")+BR:Date.now()-90*864e5;const fim=dia.test(ate)?Date.parse(ate+"T00:00:00Z")+BR+864e5:Date.now()+864e5;
  const q=so?env.DB.prepare("SELECT * FROM compras_solicitacoes WHERE criado_por = ? AND criado_em >= ? AND criado_em < ? ORDER BY criado_em DESC LIMIT 2000").bind(u.login,ini,fim):env.DB.prepare("SELECT * FROM compras_solicitacoes WHERE criado_em >= ? AND criado_em < ? ORDER BY criado_em DESC LIMIT 2000").bind(ini,fim);
  const{results:results}=await q.all();
  const itens=(results||[]).map(r=>{let d;try{d=JSON.parse(r.dados)}catch{d={}}const au=d.autorizacao||null,ca=d.cancelamento||null;
    let decisao,por=null,quando=null,motivo=null;
    if(au){decisao=au.st==="recusada"?"recusada":"aprovada";por=au.por||null;quando=au.quando||null;motivo=au.motivo||null}
    else if(r.status==="pendente")decisao="pendente";
    else if(r.status==="cancelado")decisao="cancelada";
    else if(r.status==="recusado")decisao="recusada";
    else{decisao="aprovada";por="Automática (quem pediu já autoriza)";quando=r.criado_em}
    return{id:r.id,num:r.num,status:r.status,criado_em:r.criado_em,criado_por:r.criado_por,solicitante:d.solicitante||"",setor:d.setor||"",titulo:d.titulo||"",pedido:d.motivo||"",urgente:!!d.urgente,precisa:d.precisa||null,
      itens:cmpScItens(d).map(it=>({qtd:it.qtd,un:it.unidade,descricao:it.descricao})),decisao:decisao,por:por,quando:quando,motivo:motivo,cancelada:r.status==="cancelado"?{por:ca&&ca.por||null,quando:ca&&ca.quando||r.atualizado_em}:null}});
  return json({de:new Date(ini-BR).toISOString().slice(0,10),ate:new Date(fim-BR-864e5).toISOString().slice(0,10),so:!!so,itens:itens})}
/* Compras com nível "Só solicitação": só cria, acompanha e cancela as próprias solicitações. */
async function cmpRotasSolicitante(request,env,url,u){const p=url.pathname,m=request.method;
  if(p==="/api/compras/fila"&&m==="GET")return cmpFilaSolicitante(env,u);
  if(p==="/api/compras/solicitacoes-relatorio"&&m==="GET")return cmpRelSC(env,url,u,true);
  if(p==="/api/compras/solicitacoes"&&m==="POST")return cmpCriarSC(env,request,u);
  const r=p.match(/^\/api\/compras\/solicitacoes\/([A-Za-z0-9_-]+)$/);
  if(r&&m==="PUT"){let d;try{d=await lerJson(request,2e3)}catch{return json({erro:"Dados inválidos"},400)}
    if(d.acao!=="cancelar")return json({erro:"Seu acesso a Compras é só para abrir e acompanhar as suas solicitações."},403);
    const x=await env.DB.prepare("UPDATE compras_solicitacoes SET status = 'cancelado', atualizado_em = ? WHERE id = ? AND criado_por = ? AND status IN ('aberto','pendente')").bind(Date.now(),r[1],u.login).run();
    if(x.meta.changes)await cmpMarcarCancelada(env,r[1],u);
    if(!x.meta.changes)return json({erro:"Só dá para cancelar solicitação sua que ainda não entrou em cotação."},409);return json({ok:true})}
  return json({erro:"Seu acesso a Compras é só para abrir e acompanhar as suas solicitações."},403)}
async function cmpFilaSolicitante(env,u){const[scR,cotR]=await env.DB.batch([env.DB.prepare("SELECT * FROM compras_solicitacoes WHERE criado_por = ? AND status <> 'cancelado' ORDER BY criado_em DESC LIMIT 100").bind(u.login),env.DB.prepare("SELECT dados FROM compras_cotacoes WHERE status = 'aberta'")]);
  const naCot=new Set;for(const c of cotR.results){let d;try{d=JSON.parse(c.dados)}catch{continue}for(const l of d.linhas||[])for(const o of l.origem||[])if(o.tipo!=="os")naCot.add(cmpScChave(o.id,o.idx))}
  const origens=scR.results.map(r=>{let d;try{d=JSON.parse(r.dados)}catch{d={}}const au=d.autorizacao||null;return{tipo:"sc",id:r.id,num:r.num,status:r.status,pendente:false,cliente:d.titulo||"",solicitante:d.solicitante,setor:d.setor,motivo:d.motivo||"",precisa:d.precisa||"",urgente:!!d.urgente,desde:r.criado_em,prev:r.prev||null,recusa:au&&au.st==="recusada"?{por:au.por,motivo:au.motivo}:null,itens:cmpScItens(d).map(it=>{const k=cmpScChave(r.id,it.idx);const st=r.status==="recebido"?"recebido":it.st==="comprado"||r.status==="comprado"?"comprado":r.status==="pendente"||r.status==="recusado"?r.status:naCot.has(k)||r.status==="cotacao"?"cotacao":"aberto";return{chave:k,qtd:it.qtd,nome:it.descricao,st:st,un:it.unidade,link:it.link||"",produto:null}})}});
  return json({hoje:cmpHoje(),origens:origens,cotacoes:[],pedidos:[],podeAutorizar:false,soSolicitar:true})}
function cmpScChave(id,idx){return idx!=null&&idx!==""?"sc:"+id+":"+idx:"sc:"+id}
function cmpScItens(d){if(Array.isArray(d.itens)&&d.itens.length)return d.itens.map(function(it,idx){return{idx:idx,produto_id:it.produto_id||null,descricao:it.descricao||it.nome||"",unidade:it.unidade||it.un||"UN",qtd:it.qtd,link:it.link||null,st:it.st||null}});return[{idx:null,produto_id:d.produto_id||null,descricao:d.descricao||"",unidade:d.unidade||"UN",qtd:d.qtd,link:d.link||null,st:null}]}
async function cmpCriarSC(env,request,u){let d;try{d=await lerJson(request,3e4)}catch{return json({erro:"Dados inválidos"},400)}
const solicitante=cadTxt(d.solicitante,80)||u.nome;let titulo="Reposição do estoque",os=null;if(d.destino==="interno")titulo="Uso interno · "+(cadTxt(d.setor,40)||"");else if(d.destino==="os"&&d.os_id){os=await env.DB.prepare("SELECT id, num, json_extract(dados,'$.cliente') AS cli FROM ordens_servico WHERE id = ?").bind(String(d.os_id)).first();if(os)titulo="Para a OS "+os.num+" · "+(os.cli||"")}
const raw=Array.isArray(d.itens)&&d.itens.length?d.itens:[{produto_id:d.produto_id,descricao:d.descricao,unidade:d.unidade,qtd:d.qtd,link:d.link}];
if(!raw.length)return json({erro:"Adicione pelo menos um produto."},400);if(raw.length>80)return json({erro:"Limite de 80 itens por solicitação."},400);
const itens=[];for(const rawIt of raw){const qtd=Math.round(cadNum(rawIt.qtd)||0);if(!(qtd>0))return json({erro:"Informe a quantidade de cada item."},400);let prod=null;if(rawIt.produto_id)prod=await env.DB.prepare("SELECT id, codigo, descricao, unidade FROM produtos WHERE id = ?").bind(parseInt(rawIt.produto_id,10)).first();const descricao=prod?prod.descricao:cadTxt(rawIt.descricao,160);if(!descricao)return json({erro:"Escolha o produto ou descreva o que comprar."},400);const link=/^https?:\/\/[^\s<>"]+$/i.test(String(rawIt.link||"").trim())?String(rawIt.link).trim().slice(0,600):null;itens.push({produto_id:prod?prod.id:null,descricao:descricao,unidade:prod?prod.unidade:(cadTxt(rawIt.unidade,6)||"UN").toUpperCase(),qtd:qtd,link:link})}
const first=itens[0];const dados={produto_id:first.produto_id,descricao:first.descricao,unidade:first.unidade,qtd:first.qtd,link:first.link,solicitante:solicitante,setor:cadTxt(d.setor,40),destino:os?"os":d.destino==="interno"?"interno":"estoque",os_id:os?os.id:null,os_num:os?os.num:null,titulo:titulo,precisa:/^\d{4}-\d{2}-\d{2}$/.test(d.precisa||"")?d.precisa:null,urgente:!!d.urgente,motivo:cadTxt(d.motivo,400),itens:itens};
const agora=Date.now();for(let t=0;t<3;t++){const num=await cmpProxNum(env,"compras_solicitacoes","SC");const id="sc-"+aleatorio(6);try{await env.DB.batch([env.DB.prepare("INSERT INTO compras_solicitacoes (id, num, status, dados, criado_em, criado_por, atualizado_em) VALUES (?,?,?,?,?,?,?)").bind(id,num,cmpAutoriza(u)?"aberto":"pendente",JSON.stringify(dados),agora,u.login,agora),env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",id,num,"Solicitação de compra: "+itens.length+" item(ns)"+(cmpAutoriza(u)?" · autorizada na criação":" · aguardando autorização"))]);return json({id:id,num:num,pendente:!cmpAutoriza(u),itens:itens.length},201)}catch(e){if(!/UNIQUE/i.test(String(e&&e.message)))throw e}}throw new Error("num")}
async function cmpAcaoSC(env,request,u,id){let d;try{d=await lerJson(request,2e3)}catch{return json({erro:"Dados inválidos"},400)}if(d.acao==="aprovar"||d.acao==="recusar"){if(!cmpAutoriza(u))return json({erro:"Só quem tem “Autoriza solicitação de compra” no cadastro de usuário pode aprovar ou recusar."},403);const sc=await env.DB.prepare("SELECT num, dados FROM compras_solicitacoes WHERE id = ? AND status = 'pendente'").bind(id).first();if(!sc)return json({erro:"Esta solicitação não está mais pendente."},409);const agora=Date.now(),motivo=cadTxt(d.motivo,300);if(d.acao==="recusar"&&!motivo)return json({erro:"Informe o motivo da recusa."},400);const dd=JSON.parse(sc.dados||"{}");dd.autorizacao={st:d.acao==="aprovar"?"aprovada":"recusada",por:u.nome||u.login,quando:agora,motivo:motivo||null};const r=await env.DB.prepare("UPDATE compras_solicitacoes SET status = ?, dados = ?, atualizado_em = ? WHERE id = ? AND status = 'pendente'").bind(d.acao==="aprovar"?"aberto":"recusado",JSON.stringify(dd),agora,id).run();if(!r.meta.changes)return json({erro:"Esta solicitação não está mais pendente."},409);await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",id,sc.num,d.acao==="aprovar"?"Solicitação de compra autorizada":"Solicitação de compra recusada: "+motivo).run();return json({ok:true})}const novo=d.acao==="cancelar"?"cancelado":d.acao==="recebido"?"recebido":null;if(!novo)return json({erro:"Ação inválida"},400);const de=novo==="cancelado"?"('aberto','pendente')":"('comprado')";const r=await env.DB.prepare(`UPDATE compras_solicitacoes SET status = ?, atualizado_em = ? WHERE id = ? AND status IN ${de}`).bind(novo,Date.now(),id).run();if(r.meta.changes&&novo==="cancelado")await cmpMarcarCancelada(env,id,u);if(!r.meta.changes)return json({erro:novo==="cancelado"?"Só dá para cancelar solicitação que ainda não entrou em cotação.":"Esta solicitação não está aguardando entrega."},409);return json({ok:true})}async function cmpVincular(env,request,u){let d;try{d=await lerJson(request,2e3)}catch{return json({erro:"Dados inválidos"},400)}const chave=cadNorm(d.nome);const pid=parseInt(d.produto_id,10);if(!chave)return json({erro:"Dados inválidos"},400);if(!pid){await env.DB.prepare("DELETE FROM compras_vinculos WHERE chave = ?").bind(chave).run();return json({ok:true})}await env.DB.prepare("INSERT INTO compras_vinculos (chave, produto_id, atualizado_em) VALUES (?,?,?) ON CONFLICT(chave) DO UPDATE SET produto_id = excluded.produto_id, atualizado_em = excluded.atualizado_em").bind(chave,pid,Date.now()).run();return json({ok:true})}async function cmpMontarCotacao(env,request,u){let d;try{d=await lerJson(request,3e4)}catch{return json({erro:"Dados inválidos"},400)}const chaves=Array.isArray(d.itens)?d.itens.slice(0,300).map(String):[];if(!chaves.length)return json({erro:"Selecione os itens."},400);const cat=await cmpCatalogo(env);const abertas=await cmpCotacoesAbertas(env);const ocupados=new Set;for(const c of abertas)for(const l of c.dados.linhas||[])for(const o of l.origem||[])ocupados.add(o.tipo==="os"?"os:"+o.os_id+":"+o.idx:cmpScChave(o.id,o.idx));const novos=[];const osCache=new Map;for(const k of chaves){if(ocupados.has(k))continue;let m=k.match(/^os:([A-Za-z0-9_-]+):(\d+)$/);if(m){if(!osCache.has(m[1]))osCache.set(m[1],await env.DB.prepare("SELECT id, num, dados FROM ordens_servico WHERE id = ?").bind(m[1]).first());const os=osCache.get(m[1]);if(!os)continue;const it=(JSON.parse(os.dados).itens||[])[+m[2]];if(!it||it.st!=="comprar")continue;novos.push({origem:{tipo:"os",os_id:os.id,num:"OS "+os.num,idx:+m[2],qtd:cmpQtd(it.qtd),nome:it.nome},produto_id:cat.resolver(it.nome),nome:it.nome,qtd:cmpQtd(it.qtd)});continue}m=k.match(/^sc:([A-Za-z0-9_-]+)(?::(\d+))?$/);if(m){const sc=await env.DB.prepare("SELECT id, num, status, dados FROM compras_solicitacoes WHERE id = ?").bind(m[1]).first();if(!sc||(sc.status!=="aberto"&&sc.status!=="cotacao"))continue;const sd=JSON.parse(sc.dados);const its=cmpScItens(sd);const idx=m[2]!=null?parseInt(m[2],10):null;const it=idx!=null?its.find(x=>x.idx===idx):its[0];if(!it||it.st==="comprado")continue;novos.push({origem:Object.assign({tipo:"sc",id:sc.id,num:sc.num,qtd:it.qtd,nome:it.descricao},idx!=null?{idx:idx}:{},it.link?{link:it.link}:{}),produto_id:it.produto_id||null,nome:it.descricao,qtd:it.qtd,un:it.unidade})}}if(!novos.length)return json({erro:"Esses itens já estão em cotação ou não estão mais marcados como “A comprar”."},409);const agora=Date.now();let cot=d.cot_id?abertas.find(c=>c.id===d.cot_id):null;let versao=1,num,id;if(cot){const row=await env.DB.prepare("SELECT versao FROM compras_cotacoes WHERE id = ?").bind(cot.id).first();versao=row.versao;num=cot.num;id=cot.id}const empOk=v=>{const x=String(v||"").toLowerCase();return x==="angela"||x==="belfer"||x==="ancora"?x:null};
const dados=cot?cot.dados:{forn:[0,1,2].map(()=>({parceiro_id:null,nome:"",prazo:"",frete:"",pgto:"",validade:""})),linhas:[],precos:{},esc:{},imp:{},obs:"",empresa:empOk(d.empresa)||"angela"};
if(cot&&!dados.empresa)dados.empresa="angela";let seq=dados.linhas.reduce((mx,l)=>Math.max(mx,parseInt(String(l.k).slice(1),10)||0),0);for(const n of novos){const chaveLinha=n.produto_id?"p"+n.produto_id:"t"+cadNorm(n.nome);let l=dados.linhas.find(x=>(x.produto_id?"p"+x.produto_id:"t"+cadNorm(x.nome))===chaveLinha);if(!l){const p=n.produto_id?cat.porId.get(n.produto_id):null;l={k:"L"+ ++seq,produto_id:n.produto_id||null,nome:p?p.descricao:n.nome,un:p?p.unidade:n.un||"UN",qtd:0,origem:[]};dados.linhas.push(l)}l.qtd+=n.qtd;l.origem.push(n.origem)}if(cot){const r=await env.DB.prepare("UPDATE compras_cotacoes SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(dados),agora,u.login,id,versao).run();if(!r.meta.changes)return json({erro:"A cotação foi alterada por outra pessoa. Tente de novo."},409)}else{for(let t=0;t<3;t++){num=await cmpProxNum(env,"compras_cotacoes","COT");id="cot-"+aleatorio(6);try{await env.DB.prepare("INSERT INTO compras_cotacoes (id, num, status, dados, versao, criado_em, criado_por, atualizado_em, atualizado_por) VALUES (?,?,'aberta',?,1,?,?,?,?)").bind(id,num,JSON.stringify(dados),agora,u.login,agora,u.login).run();break}catch(e){if(!/UNIQUE/i.test(String(e&&e.message)))throw e;num=null}}if(!num)throw new Error("num")}const scIds=novos.filter(n=>n.origem.tipo==="sc").map(n=>n.origem.id);const ops=scIds.map(sid=>env.DB.prepare("UPDATE compras_solicitacoes SET status = 'cotacao', cot_id = ?, atualizado_em = ? WHERE id = ?").bind(id,agora,sid));ops.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",id,num,(cot?"Itens somados à cotação: ":"Cotação criada com ")+novos.length+" item(ns)"));await env.DB.batch(ops);return json({id:id,num:num,adicionados:novos.length,ignorados:chaves.length-novos.length})}async function cmpDetalheCotacao(env,id){const c=await env.DB.prepare("SELECT * FROM compras_cotacoes WHERE id = ?").bind(id).first();if(!c)return json({erro:"Cotação não encontrada"},404);const dados=JSON.parse(c.dados);/* link de referência das solicitações (também nas cotações antigas) */const scIds=[...new Set((dados.linhas||[]).flatMap(l=>(l.origem||[]).filter(o=>o.tipo==="sc"&&!o.link).map(o=>o.id)))];if(scIds.length){const{results:scs}=await env.DB.prepare(`SELECT id, dados FROM compras_solicitacoes WHERE id IN (${scIds.map(()=>"?").join(",")})`).bind(...scIds).all();const lk={};for(const r of scs){try{const x=JSON.parse(r.dados);if(x.link)lk[r.id]=x.link}catch{}}for(const l of dados.linhas||[])for(const o of l.origem||[])if(o.tipo==="sc"&&!o.link&&lk[o.id])o.link=lk[o.id]}const ids=[...new Set(dados.linhas.map(l=>l.produto_id).filter(Boolean))];const prods={};if(ids.length){const{results:results}=await env.DB.prepare(`SELECT id, codigo, descricao, unidade, estoque, custo, preco_venda FROM produtos WHERE id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();for(const r of results)prods[r.id]=r}const ult=await cadUltimasCompras(env,ids);const fids=(dados.forn||[]).map(f=>f.parceiro_id).filter(Boolean);let depara=[];if(fids.length){depara=(await env.DB.prepare(`SELECT fornecedor_id, chave, produto_id FROM compras_depara WHERE fornecedor_id IN (${fids.map(()=>"?").join(",")})`).bind(...fids).all()).results}const fornInfo={};if(fids.length){const{results:results}=await env.DB.prepare(`SELECT id, razao, fantasia, documento, email, telefone, contato FROM parceiros WHERE id IN (${fids.map(()=>"?").join(",")})`).bind(...fids).all();for(const r of results)fornInfo[r.id]=r}return json({id:c.id,num:c.num,status:c.status,versao:c.versao,criado_em:c.criado_em,criado_por:c.criado_por,dados:dados,produtos:prods,ultimas:ult,depara:depara,fornInfo:fornInfo,hoje:cmpHoje()})}async function cmpSalvarCotacao(env,request,u,id){let d;try{d=await lerJson(request,2e5)}catch{return json({erro:"Dados inválidos"},400)}const c=await env.DB.prepare("SELECT * FROM compras_cotacoes WHERE id = ?").bind(id).first();if(!c)return json({erro:"Cotação não encontrada"},404);if(c.status!=="aberta")return json({erro:"Esta cotação já foi aprovada."},409);const atual=JSON.parse(c.dados),novo=d.dados||{};const f3=(novo.forn||atual.forn).slice(0,3).map(f=>({parceiro_id:f.parceiro_id?parseInt(f.parceiro_id,10):null,nome:cadTxt(f.nome,120)||"",prazo:cadTxt(f.prazo,6)||"",frete:cadTxt(f.frete,20)||"",pgto:cadTxt(f.pgto,60)||"",validade:cadTxt(f.validade,40)||""}));while(f3.length<3)f3.push({parceiro_id:null,nome:"",prazo:"",frete:"",pgto:"",validade:""});const ks=new Set(atual.linhas.map(l=>l.k));const precos={},esc={},imp={};for(const k of ks){const p=(novo.precos||{})[k];if(Array.isArray(p))precos[k]=[0,1,2].map(i=>cadTxt(p[i],20)||"");const e=(novo.esc||{})[k];if(e===0||e===1||e===2)esc[k]=e;for(const i of[0,1,2])if((novo.imp||{})[k+"_"+i])imp[k+"_"+i]=1}const linhas=atual.linhas.map(l=>{const nl=(novo.linhas||[]).find(x=>x.k===l.k);if(nl&&"produto_id"in nl){const pid=nl.produto_id?parseInt(nl.produto_id,10):null;if(pid!==l.produto_id)Object.assign(l,{produto_id:pid,nome:cadTxt(nl.nome,200)||l.nome,un:cadTxt(nl.un,6)||l.un})}return l});const empN=String(novo.empresa||atual.empresa||"angela").toLowerCase();
const empresa=empN==="angela"||empN==="belfer"||empN==="ancora"?empN:"angela";
const dados=Object.assign(atual,{forn:f3,precos:precos,esc:esc,imp:imp,linhas:linhas,obs:cadTxt(novo.obs,1e3)||"",totalEscolha:cadNum(novo.totalEscolha),empresa});const agora=Date.now();const r=await env.DB.prepare("UPDATE compras_cotacoes SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(dados),agora,u.login,id,parseInt(d.versao,10)||0).run();if(!r.meta.changes)return json({erro:"Outra pessoa alterou esta cotação. Atualizando…"},409);return json({ok:true,versao:(parseInt(d.versao,10)||0)+1})}async function cmpDepara(env,request,u){let d;try{d=await lerJson(request,5e4)}catch{return json({erro:"Dados inválidos"},400)}const fid=parseInt(d.fornecedor_id,10);if(!fid)return json({ok:true,salvos:0});const agora=Date.now();const ops=(Array.isArray(d.itens)?d.itens:[]).slice(0,300).filter(i=>i&&i.chave&&parseInt(i.produto_id,10)).map(i=>env.DB.prepare("INSERT INTO compras_depara (fornecedor_id, chave, produto_id, atualizado_em) VALUES (?,?,?,?) ON CONFLICT(fornecedor_id, chave) DO UPDATE SET produto_id = excluded.produto_id, atualizado_em = excluded.atualizado_em").bind(fid,String(i.chave).slice(0,200),parseInt(i.produto_id,10),agora));if(ops.length)await env.DB.batch(ops);return json({ok:true,salvos:ops.length})}async function cmpAprovar(env,request,u,id){let d;try{d=await lerJson(request,2e3)}catch{d={}}const c=await env.DB.prepare("SELECT * FROM compras_cotacoes WHERE id = ?").bind(id).first();if(!c)return json({erro:"Cotação não encontrada"},404);if(c.status!=="aberta")return json({erro:"Esta cotação já foi aprovada."},409);if(d.versao!=null&&parseInt(d.versao,10)!==c.versao)return json({erro:"A cotação mudou desde que você abriu. Atualizando…"},409);const dados=JSON.parse(c.dados);const escolha={};const semPreco=[];for(const l of dados.linhas){const pr=(dados.precos[l.k]||[]).map(cadNum);let e=dados.esc[l.k];if(e==null||pr[e]==null){e=null;pr.forEach((v,i)=>{if(v!=null&&(e==null||v<pr[e]))e=i})}if(e==null)semPreco.push(l.nome);else escolha[l.k]={i:e,preco:pr[e]}}if(semPreco.length)return json({erro:"Faltam preços em "+semPreco.length+" item(ns): "+semPreco.slice(0,3).join(", ")},400);for(const i of[0,1,2]){if(dados.linhas.some(l=>escolha[l.k].i===i)&&!String(dados.forn[i].nome||"").trim())return json({erro:"Informe o nome do Fornecedor "+"ABC"[i]+"."},400)}const hoje=cmpHoje(),agora=Date.now(),q=rotulo(agora);const pedidos=[],ops=[],prevPorLinha={};let base=await cmpProxNum(env,"compras_pedidos","PC");let nBase=parseInt(base.slice(3),10);for(const i of[0,1,2]){const ls=dados.linhas.filter(l=>escolha[l.k].i===i);if(!ls.length)continue;const f=dados.forn[i];const prazo=parseInt(f.prazo,10)||0;const prev=cmpAddUteis(hoje,prazo);const frete=cadNum(f.frete)||0;const itens=ls.map(l=>{prevPorLinha[l.k]={prev:prev,pedido:null,forn:f.nome};const preco=escolha[l.k].preco;return{k:l.k,produto_id:l.produto_id,nome:l.nome,un:l.un,qtd:l.qtd,preco:preco,total:Math.round(preco*l.qtd*100)/100,destinos:l.origem.map(o=>({num:o.num,qtd:o.qtd}))}});const total=Math.round((itens.reduce((s,x)=>s+x.total,0)+frete)*100)/100;const pid="pc-"+aleatorio(6),num="PC-"+String(nBase++).padStart(4,"0");ls.forEach(l=>prevPorLinha[l.k].pedido=num);const pd={fornecedor:f.nome,parceiro_id:f.parceiro_id,prazo:prazo,frete:frete,pgto:f.pgto,validade:f.validade,cot_num:c.num,empresa:dados.empresa||"angela",itens:itens,enviado:null};pedidos.push({id:pid,num:num,fornecedor:f.nome,total:total,prev:prev});ops.push(env.DB.prepare("INSERT INTO compras_pedidos (id, num, cot_id, fornecedor_id, status, prev, total, dados, criado_em, criado_por, atualizado_em) VALUES (?,?,?,?,'aguardando',?,?,?,?,?,?)").bind(pid,num,c.id,f.parceiro_id||null,prev,total,JSON.stringify(pd),agora,u.login,agora));for(const it of itens)if(it.produto_id)ops.push(env.DB.prepare("INSERT INTO compras_historico (produto_id, fornecedor_id, fornecedor_nome, preco, qtd, data, pedido_id) VALUES (?,?,?,?,?,?,?)").bind(it.produto_id,f.parceiro_id||null,f.nome,it.preco,it.qtd,hoje,pid))}dados.pedidos=pedidos.map(p=>p.num);const trava=await env.DB.prepare("UPDATE compras_cotacoes SET status = 'aprovada', dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ? AND status = 'aberta'").bind(JSON.stringify(dados),agora,u.login,c.id,c.versao).run();if(!trava.meta.changes)return json({erro:"A cotação mudou desde que você abriu. Atualizando…"},409);const scAprov=new Map;for(const l of dados.linhas)for(const o of l.origem)if(o.tipo==="sc"){if(!scAprov.has(o.id))scAprov.set(o.id,{idxs:new Set,prev:prevPorLinha[l.k].prev});const g=scAprov.get(o.id);g.idxs.add(o.idx);g.prev=prevPorLinha[l.k].prev}for(const[sid,g]of scAprov){const row=await env.DB.prepare("SELECT dados,status FROM compras_solicitacoes WHERE id = ?").bind(sid).first();if(!row)continue;const sd=JSON.parse(row.dados||"{}");if(Array.isArray(sd.itens)&&sd.itens.length&&[...g.idxs].some(x=>x!=null)){for(const idx of g.idxs){if(idx!=null&&sd.itens[idx])sd.itens[idx].st="comprado"}const rest=sd.itens.some(it=>it&&it.st!=="comprado");ops.push(env.DB.prepare("UPDATE compras_solicitacoes SET status = ?, prev = ?, dados = ?, atualizado_em = ? WHERE id = ?").bind(rest?"aberto":"comprado",g.prev,JSON.stringify(sd),agora,sid))}else{ops.push(env.DB.prepare("UPDATE compras_solicitacoes SET status = 'comprado', prev = ?, atualizado_em = ? WHERE id = ?").bind(g.prev,agora,sid))}}ops.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",c.id,c.num,"Cotação aprovada · pedidos "+dados.pedidos.join(", ")));await env.DB.batch(ops);let precos=null;try{precos=await precAposCompra(env,pedidos.map(x=>x.id),u,c.num)}catch(e){console.error("[sgo] precificação após compra:",e)}const porOS=new Map;for(const l of dados.linhas)for(const o of l.origem)if(o.tipo==="os"){if(!porOS.has(o.os_id))porOS.set(o.os_id,[]);porOS.get(o.os_id).push({idx:o.idx,nome:o.nome,...prevPorLinha[l.k]})}const avisos=[];for(const[osId,its]of porOS){let ok=false;for(let t=0;t<4&&!ok;t++){const row=await env.DB.prepare("SELECT id, num, versao, dados FROM ordens_servico WHERE id = ?").bind(osId).first();if(!row)break;const od=JSON.parse(row.dados);let n=0;const peds=new Set;for(const x of its){const it=(od.itens||[])[x.idx];if(!it||it.nome!==x.nome||it.st!=="comprar"){avisos.push("OS "+row.num+": “"+x.nome+"” mudou na OS e não foi marcado como comprado");continue}od.itens[x.idx]=Object.assign({},it,{st:"comprado",prev:x.prev,pc:x.pedido});n++;peds.add(x.pedido+" ("+x.forn+", chega "+x.prev.slice(8,10)+"/"+x.prev.slice(5,7)+")")}if(!n){ok=true;break}od.hist=(od.hist||[]).concat([{quando:q,quem:u.nome,acao:"Compras: "+n+(n===1?" item comprado":" itens comprados")+" · pedido "+[...peds].join(", ")}]);const r=await env.DB.batch([env.DB.prepare("UPDATE ordens_servico SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(JSON.stringify(od),agora,u.login,osId,row.versao),env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"os",osId,row.num,"Compras: "+n+" item(ns) comprado(s) · cotação "+c.num)]);ok=!!r[0].meta.changes}}return json({ok:true,pedidos:pedidos,avisos:avisos,precos:precos})}async function cmpCancelarCotacao(env,u,id){const c=await env.DB.prepare("SELECT * FROM compras_cotacoes WHERE id = ?").bind(id).first();if(!c||c.status!=="aberta")return json({erro:"Só dá para cancelar cotação aberta."},409);const agora=Date.now();await env.DB.batch([env.DB.prepare("UPDATE compras_cotacoes SET status = 'cancelada', atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(agora,u.login,id),env.DB.prepare("UPDATE compras_solicitacoes SET status = 'aberto', cot_id = NULL, atualizado_em = ? WHERE cot_id = ? AND status = 'cotacao'").bind(agora,id),env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",id,c.num,"Cotação cancelada · itens voltaram para a fila")]);return json({ok:true})}async function cmpAcaoPedido(env,request,u,id){let d;try{d=await lerJson(request,2e3)}catch{return json({erro:"Dados inválidos"},400)}const novo=d.acao==="entregue"?"entregue":d.acao==="cancelar"?"cancelado":null;if(!novo)return json({erro:"Ação inválida"},400);const p=await env.DB.prepare("SELECT * FROM compras_pedidos WHERE id = ?").bind(id).first();if(!p||p.status!=="aguardando")return json({erro:"Este pedido não está aguardando entrega."},409);const agora=Date.now();const ops=[env.DB.prepare("UPDATE compras_pedidos SET status = ?, atualizado_em = ? WHERE id = ?").bind(novo,agora,id),env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora,u.login,"compras",id,p.num,novo==="entregue"?"Pedido entregue":"Pedido cancelado")];if(novo==="entregue"&&p.cot_id){const cot=await env.DB.prepare("SELECT dados FROM compras_cotacoes WHERE id = ?").bind(p.cot_id).first();const pd=JSON.parse(p.dados);const ks=new Set((pd.itens||[]).map(i=>i.k));if(cot)for(const l of JSON.parse(cot.dados).linhas||[])if(ks.has(l.k))for(const o of l.origem)if(o.tipo==="sc")ops.push(env.DB.prepare("UPDATE compras_solicitacoes SET status = 'recebido', atualizado_em = ? WHERE id = ? AND status = 'comprado'").bind(agora,o.id))}await env.DB.batch(ops);return json({ok:true})}/* Relatório de compras: pedidos do período (sem cancelados) para agrupar por fornecedor, produto e empresa */
async function cmpRelatorio(env,url){const ok=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||"");const hoje=cmpHoje();const de=ok(url.searchParams.get("de"))?url.searchParams.get("de"):hoje.slice(0,8)+"01";const ate=ok(url.searchParams.get("ate"))?url.searchParams.get("ate"):hoje;const ini=Date.parse(de+"T00:00:00-03:00"),fim=Date.parse(ate+"T23:59:59.999-03:00");const{results}=await env.DB.prepare("SELECT id, num, status, prev, total, dados, criado_em FROM compras_pedidos WHERE criado_em >= ? AND criado_em <= ? AND status <> 'cancelado' ORDER BY criado_em").bind(ini,fim).all();const pids=new Set();const peds=(results||[]).map(r=>{let d={};try{d=JSON.parse(r.dados)}catch{}(d.itens||[]).forEach(i=>{if(i.produto_id)pids.add(i.produto_id)});return{num:r.num,status:r.status,data:Number(r.criado_em),prev:r.prev,total:Number(r.total)||0,frete:Number(d.frete)||0,fornecedor:String(d.fornecedor||"—"),empresa:d.empresa||"angela",cot:d.cot_num||"",itens:(d.itens||[]).map(i=>({produto_id:i.produto_id||null,nome:String(i.nome||""),un:i.un||"",qtd:Number(i.qtd)||0,preco:Number(i.preco)||0,total:Number(i.total)||0}))}});const cod={};if(pids.size){const ids=[...pids];const{results:ps}=await env.DB.prepare(`SELECT id, codigo FROM produtos WHERE id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();for(const p of ps||[])cod[p.id]=p.codigo}for(const p of peds)for(const i of p.itens)i.codigo=i.produto_id?cod[i.produto_id]||"":"";return json({de,ate,pedidos:peds})}
async function cmpRotas(request,env,url,u){if(!cmpPode(u))return json({erro:"Sem permissão para esta área."},403);if(soProprio(u,COMPRAS_PERM))return cmpRotasSolicitante(request,env,url,u);const p=url.pathname,m=request.method;if(p==="/api/compras/fila"&&m==="GET")return cmpFila(env,u);if(p==="/api/compras/relatorio"&&m==="GET")return cmpRelatorio(env,url);if(p==="/api/compras/solicitacoes-relatorio"&&m==="GET")return cmpRelSC(env,url,u,false);if(p==="/api/compras/solicitacoes"&&m==="POST")return cmpCriarSC(env,request,u);let r=p.match(/^\/api\/compras\/solicitacoes\/([A-Za-z0-9_-]+)$/);if(r&&m==="PUT")return cmpAcaoSC(env,request,u,r[1]);if(p==="/api/compras/vincular"&&m==="POST")return cmpVincular(env,request,u);if(p==="/api/compras/depara"&&m==="POST")return cmpDepara(env,request,u);if(p==="/api/compras/cotacoes"&&m==="POST")return cmpMontarCotacao(env,request,u);r=p.match(/^\/api\/compras\/cotacoes\/([A-Za-z0-9_-]+)(?:\/(aprovar|cancelar))?$/);if(r){if(!r[2]&&m==="GET")return cmpDetalheCotacao(env,r[1]);if(!r[2]&&m==="PUT")return cmpSalvarCotacao(env,request,u,r[1]);if(r[2]==="aprovar"&&m==="POST")return cmpAprovar(env,request,u,r[1]);if(r[2]==="cancelar"&&m==="POST")return cmpCancelarCotacao(env,u,r[1])}r=p.match(/^\/api\/compras\/pedidos\/([A-Za-z0-9_-]+)$/);if(r&&m==="PUT")return cmpAcaoPedido2(env,request,u,r[1]);return json({erro:"Não encontrado"},404)}async function telaR2(env,nome){const obj=env.FOTOS?await env.FOTOS.get("telas/"+nome+".html"):null;if(!obj)return new Response("Tela ainda não enviada.",{status:404,headers:{"content-type":"text/plain; charset=utf-8",...SEG}});return new Response(obj.body,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-cache",...SEG}})}

// ===== Precificação por markup (Cadastros › Produtos e Compras) =====
// Regras (definidas com o Guilherme em 27/11/2026):
// - O preço de venda é do SGO. A Omie só preenche o preço de um produto novo (ou sem preço);
//   depois disso, nenhuma importação/sincronização da Omie sobrescreve o preço.
// - Nada vai do SGO para a Omie automaticamente: a única saída é o botão "Enviar para a Omie" no faturamento da OS.
// - Custo de referência = o MAIOR entre o custo (CMC da Omie) e a última compra pelo SGO.
// - Markup: o próprio do produto (coluna produtos.markup). Sem markup próprio, o produto que já
//   está em 1,70 ou mais mantém o fator que tem (preço ÷ custo de referência); o resto usa 1,70.
// - Na aprovação da cotação (compra): preço sugerido = custo de referência × markup, terminando em ,90.
//   Se o sugerido for MAIOR que o preço atual, o preço sobe sozinho. Se for MENOR, fica pendente
//   (produtos.preco_pendente) até alguém aplicar no cadastro.
// - Alerta: preço ÷ custo de referência abaixo de 1,50.
var PREC_PADRAO = { padrao: 1.7, alerta: 1.5 };
async function precConfig(env) {
  try {
    const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'precificacao'").first();
    if (r) {
      const v = JSON.parse(r.valor);
      return {
        padrao: Number(v.padrao) >= 1 ? Number(v.padrao) : PREC_PADRAO.padrao,
        alerta: Number(v.alerta) >= 1 ? Number(v.alerta) : PREC_PADRAO.alerta,
      };
    }
  } catch (e) {}
  return Object.assign({}, PREC_PADRAO);
}
// preço terminando em ,90: o menor valor >= v que termina em ,90 (1.919,30 → 1.919,90; 1.919,95 → 1.920,90)
function precArred(v) {
  if (!(v > 0)) return null;
  let r = Math.floor(v) + 0.9;
  if (r < v - 1e-9) r += 1;
  return Math.round(r * 100) / 100;
}
function precMaior(a, b) {
  const x = Number(a) > 0 ? Number(a) : null, y = Number(b) > 0 ? Number(b) : null;
  return x == null ? y : y == null ? x : Math.max(x, y);
}
// markup em uso: o próprio do produto; sem ele, mantém o fator atual se já estiver >= padrão, senão o padrão
function precMarkup(markup, preco, custoRef, cfg) {
  if (Number(markup) > 0) return Number(markup);
  const f = Number(preco) > 0 && custoRef > 0 ? Math.round((Number(preco) / custoRef) * 10000) / 10000 : null;
  return f != null && f >= cfg.padrao ? f : cfg.padrao;
}
// Características: o Omie pode mandar texto, lista ou objeto. Nunca grava "[object Object]".
function precTextoLivre(v) {
  if (v == null) return null;
  if (typeof v === "string") return v.trim() === "[object Object]" ? null : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const umItem = (o) => {
    if (o == null) return "";
    if (typeof o !== "object") return String(o);
    const nome = o.nomeCaract || o.cNomeCaract || o.nome || o.descricao || o.cDescricao || "";
    const cont = o.conteudo || o.cConteudo || o.valor || o.cValor || "";
    if (nome || cont) return [nome, cont].filter(Boolean).join(": ");
    return Object.values(o).filter((x) => x != null && typeof x !== "object").join(" ");
  };
  const t = (Array.isArray(v) ? v.map(umItem) : [umItem(v)]).filter(Boolean).join("; ");
  return t || null;
}
// Campos calculados de precificação para a tela (item precisa de .ultima)
function precCalcular(p, cfg) {
  const ultima = p.ultima && Number(p.ultima.preco) > 0 ? Number(p.ultima.preco) : null;
  const custo = Number(p.custo) > 0 ? Number(p.custo) : null;
  const ref = precMaior(custo, ultima);
  const fonte = ref == null ? null : ultima != null && ultima >= (custo || 0) ? "ultima" : "custo";
  const mk = precMarkup(p.markup, p.preco_venda, ref, cfg);
  const preco = Number(p.preco_venda) > 0 ? Number(p.preco_venda) : null;
  const fator = preco != null && ref ? Math.round((preco / ref) * 1000) / 1000 : null;
  return {
    custo_ref: ref,
    fonte: fonte,
    markup: mk,
    markup_proprio: Number(p.markup) > 0,
    sugerido: ref ? precArred(ref * mk) : null,
    fator: fator,
    alerta: fator != null && fator < cfg.alerta,
    pendente: Number(p.preco_pendente) > 0 ? Number(p.preco_pendente) : null,
    padrao: cfg.padrao,
    minimo: cfg.alerta,
  };
}
// Filtro "abaixo do markup mínimo" da listagem: ids dos produtos cujo preço ÷ custo de referência < alerta.
// Calcula em JS com as mesmas regras da coluna Markup (custo de referência = maior entre custo e última compra).
async function precIdsAbaixo(env, cond, args) {
  const where = cond.length ? "WHERE " + cond.join(" AND ") : "";
  const { results } = await env.DB.prepare(`SELECT t.id, t.preco_venda, t.custo, t.markup FROM produtos t ${where}`).bind(...args).all();
  const cfg = await precConfig(env);
  const ids = [];
  for (let i = 0; i < results.length; i += 500) {
    const lote = results.slice(i, i + 500);
    const ult = await cadUltimasCompras(env, lote.map((p) => p.id));
    for (const p of lote) {
      p.ultima = ult[p.id] || null;
      if (precCalcular(p, cfg).alerta) ids.push(Number(p.id));
    }
  }
  return ids.filter((n) => Number.isInteger(n));
}
// Aplicar a regra em massa: todos os produtos abaixo do markup mínimo (com os mesmos filtros da listagem)
// passam para o preço sugerido = custo de referência × markup em uso, terminando em ,90. Só sobe preço.
// { simular: true } só calcula e devolve o resumo; sem ele, grava (com histórico e auditoria).
async function precAplicarAbaixo(env, request, u) {
  if (!cadPode(u, "produtos", true)) return json({ erro: "Sem permissão para alterar produtos." }, 403);
  let d;
  try { d = await lerJson(request, 4e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const cond = [], args = [];
  const sit = d.situacao || "Ativo";
  if (sit !== "todos") { cond.push("t.situacao = ?"); args.push(sit === "Inativo" ? "Inativo" : "Ativo"); }
  const w = cadWhereBusca(String(d.q || "").slice(0, 80), "t");
  if (w.sql) { cond.push(w.sql); args.push(...w.args); }
  if (d.estoque) cond.push("t.estoque > 0");
  if (d.familia === "__sem__") cond.push("(t.familia IS NULL OR trim(t.familia) = '')");
  else if (d.familia) { cond.push("lower(trim(t.familia)) = lower(?)"); args.push(String(d.familia).slice(0, 80)); }
  famCondFora(d.familias_fora, cond, args);
  const ids = await precIdsAbaixo(env, cond, args);
  const cfg = await precConfig(env);
  const mudar = [];
  for (let i = 0; i < ids.length; i += 500) {
    const lote = ids.slice(i, i + 500);
    const { results } = await env.DB.prepare(`SELECT id, codigo, descricao, preco_venda, custo, markup FROM produtos WHERE id IN (${lote.map(() => "?").join(",")})`).bind(...lote).all();
    const ult = await cadUltimasCompras(env, lote);
    for (const p of results) {
      p.ultima = ult[p.id] || null;
      const c = precCalcular(p, cfg);
      const atual = Number(p.preco_venda) || 0;
      if (c.sugerido && c.sugerido > atual + 0.004) mudar.push({ id: p.id, codigo: p.codigo, descricao: p.descricao, de: atual, para: c.sugerido, custo_ref: c.custo_ref, markup: c.markup });
    }
  }
  mudar.sort((a, b) => (b.para - b.de) - (a.para - a.de));
  const somaDe = mudar.reduce((s, x) => s + x.de, 0), somaPara = mudar.reduce((s, x) => s + x.para, 0);
  const resumo = { total: mudar.length, soma_de: Math.round(somaDe * 100) / 100, soma_para: Math.round(somaPara * 100) / 100, minimo: cfg.alerta, padrao: cfg.padrao, exemplos: mudar.slice(0, 5) };
  if (d.simular || !mudar.length) return json(Object.assign({ simulado: true }, resumo));
  const agora = Date.now(), ops = [];
  for (const x of mudar) {
    ops.push(env.DB.prepare("UPDATE produtos SET preco_venda = ?, preco_pendente = NULL, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?").bind(x.para, agora, u.login, x.id));
    ops.push(precHist(env, x.id, x.de, x.para, x.custo_ref, x.markup, "manual", "regra aplicada a todos abaixo do markup", agora, u.login));
  }
  ops.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "cadastros", "produtos", null, ("Precificação: preço sugerido aplicado em " + mudar.length + " produto(s) abaixo do markup mínimo").slice(0, 300)));
  for (let i = 0; i < ops.length; i += 80) await env.DB.batch(ops.slice(i, i + 80));
  return json(Object.assign({ ok: true, aplicados: mudar.length }, resumo));
}
// ===== Famílias de produto (Cadastros › Produtos › Famílias) =====
// O produto guarda o nome (produtos.familia); o nome precisa existir em produto_familias.
function famNome(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().toUpperCase().slice(0, 80);
}
// Filtro "todas menos estas": lista de famílias a esconder (JSON ou texto separado por |); "__sem__" esconde quem não tem família.
function famCondFora(valor, cond, args) {
  let lista = valor;
  if (typeof lista === "string") {
    try { lista = JSON.parse(lista); } catch (e) { lista = lista.split("|"); }
  }
  if (!Array.isArray(lista) || !lista.length) return;
  lista = lista.map((x) => String(x == null ? "" : x).trim()).filter(Boolean).slice(0, 200);
  const nomes = [...new Set(lista.filter((x) => x !== "__sem__").map((x) => x.toLowerCase().slice(0, 80)))];
  if (lista.includes("__sem__")) cond.push("(t.familia IS NOT NULL AND trim(t.familia) <> '')");
  if (nomes.length) {
    cond.push("(t.familia IS NULL OR trim(t.familia) = '' OR lower(trim(t.familia)) NOT IN (" + nomes.map(() => "?").join(",") + "))");
    args.push(...nomes);
  }
}
async function famPorNome(env, nome) {
  const n = famNome(nome);
  if (!n) return null;
  return await env.DB.prepare("SELECT id, nome, situacao FROM produto_familias WHERE lower(nome) = lower(?)").bind(n).first();
}
// cadastra as que faltarem (importação CSV): devolve quantas criou
async function famGarantir(env, nomes, por) {
  let novas = 0;
  const vistos = new Set();
  for (const bruto of nomes) {
    const n = famNome(bruto);
    if (!n || vistos.has(n.toLowerCase())) continue;
    vistos.add(n.toLowerCase());
    if (await famPorNome(env, n)) continue;
    const agora = Date.now();
    try {
      await env.DB.prepare("INSERT INTO produto_familias (nome, situacao, criado_em, atualizado_em, atualizado_por) VALUES (?, 'Ativo', ?, ?, ?)").bind(n, agora, agora, por || "sistema").run();
      novas++;
    } catch (e) {}
  }
  return novas;
}
async function famRotas(request, env, url, u) {
  const m = request.method;
  const r = url.pathname.match(/^\/api\/cadastros\/familias(?:\/(\d+))?$/);
  if (!r) return json({ erro: "Não encontrado" }, 404);
  const id = r[1] ? parseInt(r[1], 10) : null;
  if (m === "GET" && !id) {
    const { results } = await env.DB.prepare(
      "SELECT f.id, f.nome, f.situacao, f.atualizado_em, f.atualizado_por, (SELECT COUNT(*) FROM produtos p WHERE lower(trim(p.familia)) = lower(f.nome)) AS produtos FROM produto_familias f ORDER BY f.nome",
    ).all();
    const sem = await env.DB.prepare("SELECT COUNT(*) AS n FROM produtos WHERE familia IS NULL OR trim(familia) = ''").first();
    return json({ itens: results, sem_familia: sem ? sem.n : 0 });
  }
  if (!cadPode(u, "produtos", true)) return json({ erro: "Sem permissão para alterar famílias de produto." }, 403);
  let d = {};
  if (m === "POST" || m === "PUT") {
    try { d = await lerJson(request, 2e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
  }
  const agora = Date.now();
  if (m === "POST" && !id) {
    const nome = famNome(d.nome);
    if (!nome) return json({ erro: "Informe o nome da família." }, 400);
    if (await famPorNome(env, nome)) return json({ erro: "Já existe a família “" + nome + "”." }, 409);
    await env.DB.prepare("INSERT INTO produto_familias (nome, situacao, criado_em, atualizado_em, atualizado_por) VALUES (?, 'Ativo', ?, ?, ?)").bind(nome, agora, agora, u.login).run();
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "cadastros", "familias", null, "Família criada: " + nome).run();
    return json({ item: await famPorNome(env, nome) }, 201);
  }
  if (!id) return json({ erro: "Não encontrado" }, 404);
  const atual = await env.DB.prepare("SELECT id, nome, situacao FROM produto_familias WHERE id = ?").bind(id).first();
  if (!atual) return json({ erro: "Família não encontrada." }, 404);
  if (m === "PUT") {
    const nome = d.nome == null ? atual.nome : famNome(d.nome);
    const situacao = d.situacao === "Inativo" ? "Inativo" : d.situacao === "Ativo" ? "Ativo" : atual.situacao;
    if (!nome) return json({ erro: "Informe o nome da família." }, 400);
    const outra = await famPorNome(env, nome);
    if (outra && Number(outra.id) !== id) return json({ erro: "Já existe a família “" + outra.nome + "”." }, 409);
    await env.DB.prepare("UPDATE produto_familias SET nome = ?, situacao = ?, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(nome, situacao, agora, u.login, id).run();
    let renomeados = 0;
    if (nome !== atual.nome) {
      // renomear: leva o novo nome para os produtos da família (e refaz a busca deles)
      const { results } = await env.DB.prepare("SELECT * FROM produtos WHERE lower(trim(familia)) = lower(?)").bind(atual.nome).all();
      const ops = results.map((p) => env.DB.prepare("UPDATE produtos SET familia = ?, busca = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?").bind(nome, cadBuscaProduto(Object.assign({}, p, { familia: nome })), agora, u.login, p.id));
      for (let i = 0; i < ops.length; i += 80) await env.DB.batch(ops.slice(i, i + 80));
      renomeados = results.length;
    }
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "cadastros", "familias", null, ("Família " + atual.nome + (nome !== atual.nome ? " renomeada para " + nome + " (" + renomeados + " produto(s))" : "") + (situacao !== atual.situacao ? " · " + situacao : "")).slice(0, 300)).run();
    return json({ item: await famPorNome(env, nome), renomeados });
  }
  if (m === "DELETE") {
    const uso = await env.DB.prepare("SELECT COUNT(*) AS n FROM produtos WHERE lower(trim(familia)) = lower(?)").bind(atual.nome).first();
    if (uso && uso.n > 0) return json({ erro: "A família “" + atual.nome + "” tem " + uso.n + " produto(s). Mude a família deles antes de excluir, ou deixe a família inativa." }, 409);
    await env.DB.prepare("DELETE FROM produto_familias WHERE id = ?").bind(id).run();
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "cadastros", "familias", null, "Família excluída: " + atual.nome).run();
    return json({ ok: true });
  }
  return json({ erro: "Método não suportado" }, 405);
}
async function precInfo(env, itens) {
  if (!itens || !itens.length) return itens;
  const cfg = await precConfig(env);
  for (const p of itens) p.prec = precCalcular(p, cfg);
  return itens;
}
// um produto (abrir/salvar): última compra, campos calculados e as últimas mudanças de preço
async function precComUltima(env, item) {
  if (!item || !item.id) return item;
  const ult = await cadUltimasCompras(env, [item.id]);
  item.ultima = ult[item.id] || null;
  await precInfo(env, [item]);
  try {
    const { results } = await env.DB.prepare(
      "SELECT preco_antigo, preco_novo, custo_ref, markup, motivo, ref, quando, por FROM produtos_precos_hist WHERE produto_id = ? ORDER BY quando DESC, id DESC LIMIT 6",
    ).bind(item.id).all();
    item.prec_hist = results;
  } catch (e) {
    item.prec_hist = [];
  }
  return item;
}
function precHist(env, pid, antigo, novo, custoRef, mk, motivo, ref, agora, por) {
  return env.DB.prepare(
    "INSERT INTO produtos_precos_hist (produto_id, preco_antigo, preco_novo, custo_ref, markup, motivo, ref, quando, por) VALUES (?,?,?,?,?,?,?,?,?)",
  ).bind(pid, antigo == null ? null : antigo, novo == null ? null : novo, custoRef == null ? null : custoRef, mk == null ? null : mk, motivo, ref || null, agora, por);
}
// Salvar produto (substitui o trecho de produto do cadSalvar): o preço digitado aqui é o que vale.
async function precSalvarProduto(env, d, u, id, agora) {
  const p = cadLimpaProduto(d);
  if (!p.codigo || !p.descricao) return json({ erro: "Informe o código e a descrição." }, 400);
  if (p.familia) {
    const fam = await famPorNome(env, p.familia);
    if (!fam) return json({ erro: "A família “" + p.familia + "” não está cadastrada. Cadastre em Produtos › Famílias ou escolha uma da lista." }, 400);
    p.familia = fam.nome;
  }
  let mk = cadNum(d.markup);
  if (mk != null && !(mk >= 1 && mk <= 10)) return json({ erro: "O markup precisa ficar entre 1,00 e 10,00 (ex.: 1,70). Deixe em branco para o automático." }, 400);
  if (mk != null) mk = Math.round(mk * 10000) / 10000;
  const busca = cadBuscaProduto(p);
  const PCOLS = PROD_COLS;
  const vals = PCOLS.map((c) => p[c]);
  const ler = async (pid) => precComUltima(env, cadSaidaProduto(await env.DB.prepare("SELECT * FROM produtos WHERE id = ?").bind(pid).first()));
  try {
    if (!id) {
      const r = await env.DB.prepare(
        `INSERT INTO produtos (${PCOLS.join(",")}, markup, busca, origem, criado_em, atualizado_em, atualizado_por) VALUES (${PCOLS.map(() => "?").join(",")},?,?,?,?,?,?)`,
      ).bind(...vals, mk, busca, "sgo", agora, agora, u.login).run();
      const nid = r.meta.last_row_id;
      if (p.preco_venda != null) await precHist(env, nid, null, p.preco_venda, null, mk, "manual", "cadastro novo", agora, u.login).run();
      return json({ item: await ler(nid) }, 201);
    }
    const ant = await env.DB.prepare("SELECT preco_venda, preco_pendente FROM produtos WHERE id = ?").bind(id).first();
    if (!ant) return json({ erro: "Produto não encontrado." }, 404);
    const mudou = Math.abs((Number(ant.preco_venda) || 0) - (Number(p.preco_venda) || 0)) > 0.004;
    const pend = mudou ? null : ant.preco_pendente;
    const r = await env.DB.prepare(
      `UPDATE produtos SET ${PCOLS.map((c) => c + " = ?").join(", ")}, markup = ?, preco_pendente = ?, busca = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ? AND versao = ?`,
    ).bind(...vals, mk, pend, busca, agora, u.login, id, parseInt(d.versao, 10) || 0).run();
    if (!r.meta.changes) return json({ erro: "Outra pessoa alterou este produto. Abra de novo para ver a versão atual." }, 409);
    if (mudou) await precHist(env, id, ant.preco_venda, p.preco_venda, null, mk, "manual", ant.preco_pendente != null && Math.abs(Number(ant.preco_pendente) - (Number(p.preco_venda) || 0)) < 0.005 ? "sugestão aplicada" : "editado no cadastro", agora, u.login).run();
    return json({ item: await ler(id) });
  } catch (e) {
    if (/UNIQUE|duplicate key/i.test(String(e && e.message))) return json({ erro: "Já existe um produto com o código " + p.codigo + "." }, 409);
    throw e;
  }
}
// Depois da aprovação da cotação: recalcula o preço de venda dos produtos comprados.
// Sobe sozinho; se o cálculo der menor, fica pendente para aprovação no cadastro.
async function precAposCompra(env, pedidoIds, u, refNum) {
  const out = { subiram: [], pendentes: [] };
  if (!pedidoIds.length) return out;
  const marc = pedidoIds.map(() => "?").join(",");
  const { results: comprados } = await env.DB.prepare(`SELECT produto_id, preco FROM compras_historico WHERE pedido_id IN (${marc}) AND produto_id IS NOT NULL`).bind(...pedidoIds).all();
  const porProd = new Map();
  for (const h of comprados) if (Number(h.preco) > 0) porProd.set(h.produto_id, Math.max(porProd.get(h.produto_id) || 0, Number(h.preco)));
  if (!porProd.size) return out;
  const cfg = await precConfig(env), agora = Date.now(), ops = [];
  for (const [pid, compra] of porProd) {
    const p = await env.DB.prepare("SELECT id, codigo, descricao, preco_venda, custo, markup FROM produtos WHERE id = ?").bind(pid).first();
    if (!p) continue;
    const antes = await env.DB.prepare(
      `SELECT preco FROM compras_historico WHERE produto_id = ? AND (pedido_id IS NULL OR pedido_id NOT IN (${marc})) ORDER BY data DESC, id DESC LIMIT 1`,
    ).bind(pid, ...pedidoIds).first();
    // o markup é decidido com a situação de ANTES desta compra e fica gravado no produto
    const mk = precMarkup(p.markup, p.preco_venda, precMaior(p.custo, antes && antes.preco), cfg);
    const ref = precMaior(p.custo, compra);
    const sug = precArred(ref * mk);
    if (sug == null) continue;
    const atual = Number(p.preco_venda) > 0 ? Number(p.preco_venda) : null;
    const item = { id: pid, codigo: p.codigo, descricao: p.descricao, de: atual, para: sug, markup: mk };
    if (atual == null || sug > atual + 0.004) {
      ops.push(env.DB.prepare("UPDATE produtos SET preco_venda = ?, markup = ?, preco_pendente = NULL, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?").bind(sug, mk, agora, u.login, pid));
      ops.push(precHist(env, pid, atual, sug, ref, mk, "compra", refNum, agora, u.login));
      out.subiram.push(item);
    } else if (sug < atual - 0.004) {
      ops.push(env.DB.prepare("UPDATE produtos SET markup = ?, preco_pendente = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ?").bind(mk, sug, agora, u.login, pid));
      out.pendentes.push(item);
    } else {
      ops.push(env.DB.prepare("UPDATE produtos SET markup = ?, preco_pendente = NULL WHERE id = ?").bind(mk, pid));
    }
  }
  if (out.subiram.length || out.pendentes.length)
    ops.push(env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "cadastros", "produtos", refNum, ("Preços após compra " + refNum + ": " + out.subiram.length + " reajustado(s), " + out.pendentes.length + " com sugestão menor pendente").slice(0, 300)));
  for (let i = 0; i < ops.length; i += 80) await env.DB.batch(ops.slice(i, i + 80));
  return out;
}
// Faturamento da OS: confere os preços da OS contra o custo atual (alerta abaixo de 1,50).
// Só leitura. Não manda nada para a Omie.
async function precConferir(env, request, u) {
  let d;
  try { d = await lerJson(request, 6e4); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const itens = Array.isArray(d.itens) ? d.itens.slice(0, 300) : [];
  const cfg = await precConfig(env);
  const verCusto = ehAdmin(u) || cadPode(u, "produtos");
  const achados = [];
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i] || {};
    const cod = String(it.codigo || "").trim(), desc = String(it.descricao || "").trim();
    let p = null;
    if (cod) p = await env.DB.prepare("SELECT id, codigo, descricao, preco_venda, custo, markup, preco_pendente FROM produtos WHERE lower(codigo) = ?").bind(cod.toLowerCase()).first();
    if (!p && desc) p = await env.DB.prepare("SELECT id, codigo, descricao, preco_venda, custo, markup, preco_pendente FROM produtos WHERE lower(descricao) = ? ORDER BY id LIMIT 1").bind(desc.toLowerCase()).first();
    if (p) achados.push({ i, it, p });
  }
  const ult = await cadUltimasCompras(env, [...new Set(achados.map((a) => a.p.id))]);
  const out = [];
  for (const a of achados) {
    a.p.ultima = ult[a.p.id] || null;
    const c = precCalcular(a.p, cfg);
    const unit = Number(a.it.unit) || 0;
    const fatorOs = c.custo_ref ? Math.round((unit / c.custo_ref) * 1000) / 1000 : null;
    const o = { i: a.i, codigo: a.p.codigo, descricao: a.p.descricao, unit, preco_atual: Number(a.p.preco_venda) || null, fator: fatorOs, abaixo: fatorOs != null && fatorOs < cfg.alerta };
    if (verCusto) o.custo_ref = c.custo_ref;
    out.push(o);
  }
  return json({ itens: out, minimo: cfg.alerta });
}

// ===== Orçamento de postos (Comercial) =====
var POSTO_PERM = "com-postos";
var postoPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, POSTO_PERM) : podeVer(u, POSTO_PERM));
var postoAno = () => new Date(Date.now() - 3 * 3600e3).getUTCFullYear();
function postoSaida(r, completo) {
  const o = { id: r.id, num: r.num, parceiro_id: r.parceiro_id, cliente: r.cliente, valor_mensal: r.valor_mensal, qtd: r.qtd, total: r.total, versao: r.versao, criado_em: r.criado_em, criado_por: r.criado_por, atualizado_em: r.atualizado_em, atualizado_por: r.atualizado_por };
  try { o.resumo = JSON.parse(r.resumo || "{}"); } catch { o.resumo = {}; }
  if (completo) { try { o.dados = JSON.parse(r.dados || "{}"); } catch { o.dados = {}; } }
  if (r.p_doc !== undefined) o.parceiro = r.parceiro_id ? { documento: r.p_doc, cidade: r.p_cidade, razao: r.p_razao, fantasia: r.p_fantasia } : null;
  return o;
}
async function postoLer(request) {
  let d;
  try { d = await lerJson(request, 6e4); } catch { return { erro: json({ erro: "Dados inválidos" }, 400) }; }
  const pid = parseInt(d.parceiro_id, 10);
  if (!pid) return { erro: json({ erro: "Escolha o cliente no cadastro de clientes." }, 400) };
  if (!d.dados || typeof d.dados !== "object") return { erro: json({ erro: "Dados do orçamento ausentes." }, 400) };
  const r = d.resumo && typeof d.resumo === "object" ? d.resumo : {};
  const num = (v) => { const n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : null; };
  const qtd = Math.max(1, parseInt(r.qtd, 10) || 1);
  const mensal = num(r.mensal);
  return { d, pid, resumo: r, qtd, mensal, total: mensal == null ? null : Math.round(mensal * qtd * 100) / 100 };
}
async function postoCliente(env, pid) {
  return env.DB.prepare("SELECT id, razao, fantasia FROM parceiros WHERE id = ?").bind(pid).first();
}
async function postoRotas(request, env, url, u) {
  if (!postoPode(u)) return json({ erro: "Sem permissão para esta área." }, 403);
  const p = url.pathname, m = request.method;
  const SEL = "SELECT o.*, p.documento AS p_doc, p.cidade AS p_cidade, p.razao AS p_razao, p.fantasia AS p_fantasia FROM orcamentos_posto o LEFT JOIN parceiros p ON p.id = o.parceiro_id";
  if (p === "/api/postos" && m === "GET") {
    const { results } = await env.DB.prepare(SEL + " WHERE o.excluido = 0 ORDER BY o.ano DESC, o.seq DESC LIMIT 1000").all();
    return json({ itens: results.map((r) => postoSaida(r)) });
  }
  if (p === "/api/postos" && m === "POST") {
    const x = await postoLer(request);
    if (x.erro) return x.erro;
    const cli = await postoCliente(env, x.pid);
    if (!cli) return json({ erro: "Cliente não encontrado no cadastro." }, 400);
    const nomeCli = cli.fantasia || cli.razao;
    const agora = Date.now(), ano = postoAno();
    for (let t = 0; t < 4; t++) {
      // numeração única com a tela nova (postos_orcamentos)
      const r = await env.DB.prepare("SELECT MAX(seq) AS n FROM (SELECT seq FROM orcamentos_posto WHERE ano = ? UNION ALL SELECT seq FROM postos_orcamentos WHERE ano = ?) x").bind(ano, ano).first();
      const seq = (r && r.n || 0) + 1;
      const num = ano + " " + String(seq).padStart(4, "0");
      const id = "pst-" + aleatorio(8);
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO orcamentos_posto (id, ano, seq, num, parceiro_id, cliente, resumo, dados, valor_mensal, qtd, total, versao, criado_em, criado_por, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)")
            .bind(id, ano, seq, num, x.pid, nomeCli, JSON.stringify(x.resumo), JSON.stringify(x.d.dados), x.mensal, x.qtd, x.total, agora, u.login, agora, u.login),
          env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "postos", id, num, "Orçamento de posto salvo · " + nomeCli),
        ]);
        const row = await env.DB.prepare(SEL + " WHERE o.id = ?").bind(id).first();
        return json({ item: postoSaida(row, true) }, 201);
      } catch (e) {
        if (!/UNIQUE/i.test(String(e && e.message))) throw e;
      }
    }
    return json({ erro: "Não foi possível gerar o número. Tente de novo." }, 409);
  }
  const r = p.match(/^\/api\/postos\/([A-Za-z0-9_-]+)$/);
  if (!r) return json({ erro: "Não encontrado" }, 404);
  const id = r[1];
  if (m === "GET") {
    const row = await env.DB.prepare(SEL + " WHERE o.id = ? AND o.excluido = 0").bind(id).first();
    if (!row) return json({ erro: "Orçamento não encontrado" }, 404);
    return json({ item: postoSaida(row, true) });
  }
  if (m === "PUT") {
    const x = await postoLer(request);
    if (x.erro) return x.erro;
    const cli = await postoCliente(env, x.pid);
    if (!cli) return json({ erro: "Cliente não encontrado no cadastro." }, 400);
    const nomeCli = cli.fantasia || cli.razao, agora = Date.now();
    const atual = await env.DB.prepare("SELECT num FROM orcamentos_posto WHERE id = ? AND excluido = 0").bind(id).first();
    if (!atual) return json({ erro: "Orçamento não encontrado" }, 404);
    const res = await env.DB.prepare("UPDATE orcamentos_posto SET parceiro_id = ?, cliente = ?, resumo = ?, dados = ?, valor_mensal = ?, qtd = ?, total = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ? AND excluido = 0")
      .bind(x.pid, nomeCli, JSON.stringify(x.resumo), JSON.stringify(x.d.dados), x.mensal, x.qtd, x.total, agora, u.login, id, parseInt(x.d.versao, 10) || 0).run();
    if (!res.meta.changes) return json({ erro: "Outra pessoa alterou este orçamento. Abra de novo pela lista para ver a versão atual." }, 409);
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "postos", id, atual.num, "Orçamento de posto alterado · " + nomeCli).run();
    const row = await env.DB.prepare(SEL + " WHERE o.id = ?").bind(id).first();
    return json({ item: postoSaida(row, true) });
  }
  if (m === "DELETE") {
    const atual = await env.DB.prepare("SELECT num, criado_por FROM orcamentos_posto WHERE id = ? AND excluido = 0").bind(id).first();
    if (!atual) return json({ erro: "Orçamento não encontrado" }, 404);
    if (!ehAdmin(u) && atual.criado_por !== u.login) return json({ erro: "Só quem criou o orçamento ou um administrador pode excluir." }, 403);
    const agora = Date.now();
    await env.DB.batch([
      env.DB.prepare("UPDATE orcamentos_posto SET excluido = 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(agora, u.login, id),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "postos", id, atual.num, "Orçamento de posto excluído"),
    ]);
    return json({ ok: true });
  }
  return json({ erro: "Não encontrado" }, 404);
}

// ===== Orçamentos de produtos (Comercial) e Levantamentos técnicos (L.T.) =====
var ORC_PERM = "com-orc";
var orcPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, ORC_PERM) : podeVer(u, ORC_PERM));
var orcAno = () => new Date(Date.now() - 3 * 3600e3).getUTCFullYear();
var orcHoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
var orcR2 = (v) => Math.round((+v || 0) * 100) / 100;
var ORC_STATUS = ["salvo", "enviado", "aprovado", "recusado"];

// ---- Levantamentos: criados a partir das OS de visita concluídas que têm itens levantados pelo técnico
async function ltSincronizar(env) {
  const { results } = await env.DB.prepare(
    "SELECT o.id, o.num, o.dados FROM ordens_servico o WHERE json_extract(o.dados,'$.tipo') = 'visita' AND o.stage >= 6 " +
    "AND NOT EXISTS (SELECT 1 FROM levantamentos l WHERE l.os_id = o.id) ORDER BY o.num"
  ).all();
  for (const r of results) {
    let d; try { d = JSON.parse(r.dados); } catch { continue; }
    await ltGarantir(env, d);
  }
}
// Um L.T. por orçamento da visita. O primeiro de uma OS antiga (sem chave) é reaproveitado.
async function ltGarantir(env, d) {
  const todos = await ltGarantirTodos(env, d);
  return todos[0] || null;
}
async function ltGarantirTodos(env, d) {
  if (!d || !d.id || d.tipo !== "visita" || !(d.stage >= 6)) return [];
  const quotes = levsDaOs(d);
  if (!quotes.length) return [];
  const agora = Date.now();
  const saida = [];
  for (const q of quotes) {
    const chave = String(q.id || ("os:" + d.id)).slice(0, 40);
    const itens = mapItensLt(q.itens);
    const titulo = q.titulo || "";
    const obs = String(q.obs || "").slice(0, 2000);
    let ja = await env.DB.prepare("SELECT id, num, status FROM levantamentos WHERE chave = ?").bind(chave).first();
    if (!ja && chave === "os:" + d.id) {
      ja = await env.DB.prepare("SELECT id, num, status FROM levantamentos WHERE os_id = ? AND chave IS NULL ORDER BY seq LIMIT 1").bind(d.id).first();
      if (ja) await env.DB.prepare("UPDATE levantamentos SET chave = ?, atualizado_em = ? WHERE id = ? AND chave IS NULL").bind(chave, agora, ja.id).run();
    }
    if (ja) {
      if (ja.status === "pendente") {
        await env.DB.prepare("UPDATE levantamentos SET itens = ?, obs = ?, titulo = ?, atualizado_em = ? WHERE id = ? AND status = 'pendente'")
          .bind(JSON.stringify(itens), obs, titulo, agora, ja.id).run();
      }
      saida.push({ id: ja.id, num: ja.num, status: ja.status, titulo });
      continue;
    }
    let criado = null;
    for (let t = 0; t < 3 && !criado; t++) {
      const m = await env.DB.prepare("SELECT MAX(seq) AS n FROM levantamentos").first();
      const seq = (m && m.n || 0) + 1, num = String(seq).padStart(4, "0");
      const id = "lt-" + aleatorio(6);
      try {
        await env.DB.prepare("INSERT INTO levantamentos (id, seq, num, os_id, os_num, cliente, cidade, tecnico, data, itens, obs, status, criado_em, atualizado_em, titulo, chave) VALUES (?,?,?,?,?,?,?,?,?,?,?,'pendente',?,?,?,?)")
          .bind(id, seq, num, d.id, d.num, d.cliente || "", d.cidade && d.cidade !== "—" ? d.cidade : "", d.tecnico || "", d.agDate || "", JSON.stringify(itens), obs, agora, agora, titulo, chave).run();
        criado = { id, num, status: "pendente", titulo };
      } catch (e) {
        if (!/UNIQUE/i.test(String(e && e.message))) throw e;
        const ex = await env.DB.prepare("SELECT id, num, status FROM levantamentos WHERE chave = ?").bind(chave).first();
        if (ex) criado = { id: ex.id, num: ex.num, status: ex.status, titulo };
        else if (t === 2) throw e;
      }
    }
    if (criado) saida.push(criado);
  }
  return saida;
}
function ltSaida(r) {
  const o = Object.assign({}, r);
  try { o.itens = JSON.parse(r.itens || "[]"); } catch { o.itens = []; }
  return o;
}
async function ltListar(env) {
  await ltSincronizar(env);
  const { results } = await env.DB.prepare("SELECT l.*, o.num AS orc_num FROM levantamentos l LEFT JOIN orcamentos o ON o.id = l.orc_id ORDER BY l.seq DESC LIMIT 500").all();
  return json({ itens: results.map(ltSaida) });
}
// Sugestão para converter: cliente e produto de cada item (vínculo salvo, descrição exata ou "[código]")
async function ltSugestao(env, id) {
  const l = await env.DB.prepare("SELECT * FROM levantamentos WHERE id = ?").bind(id).first();
  if (!l) return json({ erro: "Levantamento não encontrado" }, 404);
  const lt = ltSaida(l);
  const cn = cadNorm(lt.cliente);
  let cliente = null, clientes = [];
  if (cn) {
    const pals = cn.split(" ").filter(Boolean).slice(0, 6);
    const where = pals.map(() => "(busca LIKE ? OR razao LIKE ? OR COALESCE(fantasia,'') LIKE ?)").join(" AND ");
    const args = pals.flatMap((p) => ["%" + p + "%", "%" + p + "%", "%" + p + "%"]);
    const { results } = await env.DB.prepare("SELECT id, razao, fantasia, documento, cidade, uf FROM parceiros WHERE situacao = 'Ativo' AND " + where + " LIMIT 20").bind(...args).all();
    clientes = results;
    const exatos = results.filter((p) => cadNorm(p.fantasia) === cn || cadNorm(p.razao) === cn);
    if (exatos.length === 1) cliente = exatos[0];
  }
  const cat = await cmpCatalogo(env);
  const itens = lt.itens.map((i) => {
    const direto = parseInt(i.pid, 10);
    const peloId = direto > 0 ? cat.porId.get(direto) || cat.porId.get(String(direto)) : null;
    const pid = peloId ? peloId.id : cat.resolver(i.nome);
    const p = peloId || (pid ? cat.porId.get(pid) : null);
    return Object.assign({}, i, { produto: p ? { id: p.id, codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, preco_venda: p.preco_venda } : null });
  });
  const op = await env.DB.prepare("SELECT id, cod FROM crm_oportunidades WHERE os_id = ?").bind(lt.os_id).first();
  return json({ lt: Object.assign(lt, { itens }), cliente, clientes, op: op || null });
}

// ---- Orçamentos
function orcSaida(r, completo) {
  const o = { id: r.id, num: r.num, parceiro_id: r.parceiro_id, cliente: r.cliente, status: r.status, total: r.total, lt_id: r.lt_id, lt_num: r.lt_num || null, op_id: r.op_id || null, op_cod: r.op_cod || null, os_id: r.os_id, os_num: r.os_num, versao: r.versao, criado_em: r.criado_em, criado_por: r.criado_por, criado_nome: r.criado_nome, atualizado_em: r.atualizado_em, atualizado_por: r.atualizado_por };
  let d = {};
  try { d = JSON.parse(r.dados || "{}"); } catch {}
  if (completo) o.dados = d;
  o.mensal = r.mensal || 0;
  if (!completo) { o.n_servicos = d.mensal && d.mensal.itens ? d.mensal.itens.length : 0; o.prazo_meses = d.mensal && d.mensal.prazo_meses || null; }
  if (!completo) { o.n_itens = (d.itens || []).length; o.cidade = d.cliente && d.cliente.cidade || ""; o.documento = d.cliente && d.cliente.documento || ""; o.validade = d.validade || ""; o.autorizou = d.autorizacao && d.autorizacao.por || ""; }
  return o;
}
var ORC_SEL = "SELECT o.*, l.num AS lt_num, c.cod AS op_cod FROM orcamentos o LEFT JOIN levantamentos l ON l.id = o.lt_id LEFT JOIN crm_oportunidades c ON c.id = o.op_id";

// Valida e completa o orçamento com os dados do banco (cliente e produtos) — o total é sempre calculado aqui
async function orcMontar(env, d, u, anterior) {
  const pid = parseInt(d.parceiro_id, 10);
  if (!pid) return { erro: "Escolha o cliente no cadastro de clientes." };
  const p = await env.DB.prepare("SELECT * FROM parceiros WHERE id = ?").bind(pid).first();
  if (!p) return { erro: "Cliente não encontrado no cadastro." };
  const D = d.dados && typeof d.dados === "object" ? d.dados : {};
  const brutos = Array.isArray(D.itens) ? D.itens.slice(0, 300) : [];
  const Ms = D.mensal && typeof D.mensal === "object" ? D.mensal : {};
  const mAtivo = !!Ms.ativo;
  const sBrutos = mAtivo && Array.isArray(Ms.itens) ? Ms.itens.slice(0, 100) : [];
  if (mAtivo && !sBrutos.length) return { erro: "Inclua pelo menos um serviço mensal ou desmarque “Incluir serviço mensal”." };
  if (!brutos.length && !sBrutos.length) return { erro: "Inclua pelo menos um produto no orçamento (ou marque “Incluir serviço mensal”)." };
  // v23 · itens de serviço (mão de obra do cadastro) entram na mesma lista, depois dos produtos
  const ehSvc = (i) => !!i && i.tipo === "servico";
  const moBrutos = brutos.filter(ehSvc), pBrutos = brutos.filter((i) => !ehSvc(i));
  const ids = [...new Set(pBrutos.map((i) => parseInt(i.produto_id, 10)).filter(Boolean))];
  const prods = new Map();
  if (ids.length) {
    for (let i = 0; i < ids.length; i += 90) {
      const parte = ids.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT id, codigo, descricao, unidade FROM produtos WHERE id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
      for (const r of results) prods.set(r.id, r);
    }
  }
  const semProd = pBrutos.filter((i) => !prods.has(parseInt(i.produto_id, 10)));
  if (semProd.length) return { erro: semProd.length === 1 ? "Há 1 item sem produto do cadastro. Escolha o produto em todas as linhas." : "Há " + semProd.length + " itens sem produto do cadastro. Escolha o produto em todas as linhas." };
  const moIds = [...new Set(moBrutos.map((i) => parseInt(i.mo_id, 10)).filter(Boolean))];
  const mos = new Map();
  if (moIds.length) {
    const { results } = await env.DB.prepare(`SELECT id, codigo, descricao, unidade FROM mao_obra WHERE id IN (${moIds.map(() => "?").join(",")})`).bind(...moIds).all();
    for (const r of results) mos.set(r.id, r);
  }
  const semMo = moBrutos.filter((i) => !mos.has(parseInt(i.mo_id, 10))).length;
  if (semMo) return { erro: semMo === 1 ? "Há 1 serviço que não está no cadastro de mão de obra." : "Há " + semMo + " serviços que não estão no cadastro de mão de obra." };
  const itens = pBrutos.map((i) => {
    const pr = prods.get(parseInt(i.produto_id, 10));
    const qtd = Math.max(0.001, +String(i.qtd).replace(",", ".") || 1);
    const preco = Math.max(0, orcR2(i.preco));
    const desc = Math.min(100, Math.max(0, +i.desc || 0));
    return { produto_id: pr.id, codigo: pr.codigo, descricao: pr.descricao, unidade: pr.unidade || "UN", qtd, preco, desc, obs: cadTxt(i.obs, 200) || "", lt_nome: cadTxt(i.lt_nome, 160) || undefined, total: orcR2(qtd * preco * (1 - desc / 100)) };
  }).concat(moBrutos.map((i) => {
    const mo = mos.get(parseInt(i.mo_id, 10));
    const qtd = Math.max(0.001, +String(i.qtd).replace(",", ".") || 1);
    const preco = Math.max(0, orcR2(i.preco));
    const desc = Math.min(100, Math.max(0, +i.desc || 0));
    return { tipo: "servico", mo_id: mo.id, codigo: mo.codigo, descricao: mo.descricao, unidade: mo.unidade || "HORA", qtd, preco, desc, obs: cadTxt(i.obs, 200) || "", total: orcR2(qtd * preco * (1 - desc / 100)) };
  }));
  const subtotal = orcR2(itens.reduce((s, i) => s + i.total, 0));
  const descGeral = Math.min(subtotal, Math.max(0, orcR2(D.desconto)));
  const total = orcR2(subtotal - descGeral);
  // serviços mensais: precisam existir no cadastro de serviços
  const sIds = [...new Set(sBrutos.map((i) => parseInt(i.servico_id, 10)).filter(Boolean))];
  const svcs = new Map();
  if (sIds.length) {
    const { results } = await env.DB.prepare(`SELECT id, codigo, descricao, unidade FROM servicos WHERE id IN (${sIds.map(() => "?").join(",")})`).bind(...sIds).all();
    for (const r of results) svcs.set(r.id, r);
  }
  const semSvc = sBrutos.filter((i) => !svcs.has(parseInt(i.servico_id, 10))).length;
  if (semSvc) return { erro: semSvc === 1 ? "Há 1 serviço mensal que não está no cadastro de serviços." : "Há " + semSvc + " serviços mensais que não estão no cadastro de serviços." };
  const servicos = sBrutos.map((i) => {
    const sv = svcs.get(parseInt(i.servico_id, 10));
    const qtd = Math.max(0.001, +String(i.qtd).replace(",", ".") || 1);
    const preco = Math.max(0, orcR2(i.preco));
    const desc = Math.min(100, Math.max(0, +i.desc || 0));
    return { servico_id: sv.id, codigo: sv.codigo, descricao: sv.descricao, unidade: sv.unidade || "MÊS", qtd, preco, desc, obs: cadTxt(i.obs, 200) || "", total: orcR2(qtd * preco * (1 - desc / 100)) };
  });
  const mensalTotal = orcR2(servicos.reduce((s, i) => s + i.total, 0));
  const prazoMeses = Math.min(240, Math.max(0, parseInt(Ms.prazo_meses, 10) || 0));
  const Cs = D.comodato && typeof D.comodato === "object" ? D.comodato : {};
  const cAtivo = !!Cs.ativo;
  let comodato = null;
  if (cAtivo) {
    if (!itens.length) return { erro: "Comodato exige produtos/serviços de execução no orçamento (base do valor)." };
    const pctMes = Math.min(100, Math.max(0, +String(Cs.pct_mes).replace(",", ".") || 0));
    const meses = Math.min(240, Math.max(1, parseInt(Cs.meses, 10) || 0));
    const pctDep = Math.min(100, Math.max(0, +String(Cs.pct_depreciacao).replace(",", ".") || 0));
    const descPct = Math.min(100, Math.max(0, +String(Cs.desc_pct == null ? 0 : Cs.desc_pct).replace(",", ".") || 0));
    // Administrador não tem limite (taxa, depreciação e desconto na mensalidade). Os demais podem manter o que o administrador já gravou.
    const adm = ehAdmin(u), A = anterior && anterior.ativo ? anterior : null, igual = (a, b) => Math.abs((+a || 0) - (+b || 0)) < 0.0001;
    if (!adm && !(pctMes >= 1) && !(A && igual(A.pct_mes, pctMes))) return { erro: "A porcentagem ao mês do comodato não pode ser menor que 1% (só administrador pode)." };
    if (!adm && !(pctDep >= 10) && !(A && igual(A.pct_depreciacao, pctDep))) return { erro: "A depreciação do comodato não pode ser menor que 10% (só administrador pode)." };
    if (!adm && descPct > 0 && !(A && igual(A.desc_pct, descPct))) return { erro: "Só administrador pode dar desconto na mensalidade do comodato." };
    if (!(meses > 0)) return { erro: "Informe a quantidade de meses do contrato de comodato." };
    const taxa = orcR2(total * (pctMes / 100) * meses);
    const parcela = Math.ceil((total + taxa) / meses);
    const mensalCheia = Math.round(parcela * (1 + pctDep / 100));
    const descValor = orcR2(mensalCheia * descPct / 100);
    const mensalidade = orcR2(mensalCheia - descValor);
    comodato = {
      ativo: true,
      pct_mes: pctMes,
      meses,
      pct_depreciacao: pctDep,
      valor_base: total,
      taxa,
      parcela,
      mensal_cheia: mensalCheia,
      desc_pct: descPct,
      desc_valor: descValor,
      desc_por: descPct > 0 ? (A && igual(A.desc_pct, descPct) && A.desc_por ? A.desc_por : (u && u.nome) || null) : null,
      mensalidade,
      empresa: "angela",
    };
  }
  const cliente = { razao: p.razao, fantasia: p.fantasia, documento: p.documento, tipo_pessoa: p.tipo_pessoa, endereco: p.endereco, bairro: p.bairro, cidade: p.cidade, uf: p.uf, cep: p.cep, telefone: p.telefone, email: p.email, contato: p.contato, ie: p.ie };
  const dados = {
    cliente, itens, subtotal, desconto: descGeral, total,
    validade: /^\d{4}-\d{2}-\d{2}$/.test(D.validade || "") ? D.validade : "",
    pagamento: cadTxt(D.pagamento, 200) || "", prazo: cadTxt(D.prazo, 200) || "", garantia: cadTxt(D.garantia, 200) || "",
    obs: String(D.obs || "").slice(0, 3000), ocultarItens: !!D.ocultarItens, ocultarTotal: !!D.ocultarTotal, ref: cadTxt(D.ref, 160) || "",
    mensal: mAtivo ? { ativo: true, itens: servicos, total: mensalTotal, prazo_meses: prazoMeses || null, inicio: cadTxt(Ms.inicio, 200) || "" } : null,
    comodato,
    empresaDoc: comodato ? "angela" : (cadTxt(D.empresaDoc, 20) || null)
  };
  return { pid, nome: p.fantasia || p.razao, dados, total, itens, mensal: mAtivo ? mensalTotal : (comodato ? comodato.mensalidade : 0) };
}
async function orcVincular(env, itens) {
  const agora = Date.now();
  const ops = itens.filter((i) => i.lt_nome && cadNorm(i.lt_nome)).map((i) =>
    env.DB.prepare("INSERT INTO compras_vinculos (chave, produto_id, atualizado_em) VALUES (?,?,?) ON CONFLICT(chave) DO UPDATE SET produto_id = excluded.produto_id, atualizado_em = excluded.atualizado_em").bind(cadNorm(i.lt_nome), i.produto_id, agora));
  if (ops.length) await env.DB.batch(ops);
}
async function orcNotaCRM(env, osId, texto, u, orcNum) {
  if (!osId) return;
  const op = await env.DB.prepare("SELECT id, dados FROM crm_oportunidades WHERE os_id = ?").bind(osId).first();
  if (!op) return;
  try {
    const d = JSON.parse(op.dados);
    d.hist = (d.hist || []).concat([{ data: orcHoje(), tipo: "nota", autor: u.nome, texto }]);
    if (orcNum && !d.orc) d.orc = orcNum;
    await env.DB.prepare("UPDATE crm_oportunidades SET dados = ?, versao = versao + 1 WHERE id = ?").bind(JSON.stringify(d), op.id).run();
  } catch {}
}
// Orçamento salvo → a oportunidade passa a mostrar o número e os valores (até ser finalizada)
async function orcAtualizarOp(env, opId, num, m, u, texto) {
  if (!opId) return;
  const op = await env.DB.prepare("SELECT id, etapa, dados FROM crm_oportunidades WHERE id = ?").bind(opId).first();
  if (!op || op.etapa === "final") return;
  try {
    const d = JSON.parse(op.dados), mm = m.dados && m.dados.mensal;
    d.orc = num;
    d.total = m.total;
    if (m.mensal > 0) { d.valor = m.mensal; if (mm && mm.prazo_meses) d.prazo = mm.prazo_meses; }
    // tipo de venda pelo orçamento (enquanto o vendedor não escolher outro): produtos + mensal = execução + recorrente
    // tipo de contrato (comissão) = serviço mensal do orçamento (o de maior valor), enquanto o vendedor não escolher outro
    if (mm && mm.itens && mm.itens.length && (!d.modalidade || d.modAuto)) { const top = mm.itens.slice().sort((x, y) => (y.total || 0) - (x.total || 0))[0]; d.modalidade = "srv-" + top.servico_id; d.modAuto = true; }
    if (!d.tv || d.tvAuto) { d.tv = m.mensal > 0 ? (m.total > 0 ? "misto" : "recorrente") : "execucao"; d.tvAuto = true; }
    if (m.dados && m.dados.validade) d.validade = m.dados.validade;
    d.hist = (d.hist || []).concat([{ data: orcHoje(), tipo: "sis", autor: u.nome || "Sistema", texto }]);
    await env.DB.prepare("UPDATE crm_oportunidades SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(JSON.stringify(d), Date.now(), u.login, op.id).run();
  } catch {}
}
var orcValTxt = (m) => "R$ " + m.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) + (m.mensal ? " + R$ " + m.mensal.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) + "/mês" : "");
async function orcCriar(env, request, u) {
  let d; try { d = await lerJson(request, 3e5); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const m = await orcMontar(env, d, u, null);
  if (m.erro) return json({ erro: m.erro }, 400);
  let lt = null;
  if (d.lt_id) {
    lt = await env.DB.prepare("SELECT * FROM levantamentos WHERE id = ?").bind(String(d.lt_id)).first();
    if (!lt) return json({ erro: "Levantamento não encontrado." }, 404);
    if (lt.status === "convertido") return json({ erro: "O L.T. " + lt.num + " já foi convertido em orçamento." }, 409);
  }
  // oportunidade do CRM: a do L.T. (mesma OS de visita) ou a informada (“Montar orçamento” dentro da oportunidade)
  let opId = null;
  if (lt) { const o = await env.DB.prepare("SELECT id FROM crm_oportunidades WHERE os_id = ?").bind(lt.os_id).first(); opId = o ? o.id : null; }
  if (!opId && d.op_id) { const o = await env.DB.prepare("SELECT id, etapa FROM crm_oportunidades WHERE id = ?").bind(String(d.op_id)).first(); if (o && o.etapa !== "final") opId = o.id; }
  const agora = Date.now(), ano = orcAno();
  for (let t = 0; t < 4; t++) {
    const r = await env.DB.prepare("SELECT MAX(seq) AS n FROM orcamentos WHERE ano = ?").bind(ano).first();
    const seq = (r && r.n || 0) + 1, num = "ORC-" + ano + "-" + String(seq).padStart(5, "0"), id = "orc-" + aleatorio(8);
    const ops = [
      env.DB.prepare("INSERT INTO orcamentos (id, ano, seq, num, parceiro_id, cliente, status, total, mensal, lt_id, op_id, dados, versao, criado_em, criado_por, criado_nome, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,'salvo',?,?,?,?,?,1,?,?,?,?,?)")
        .bind(id, ano, seq, num, m.pid, m.nome, m.total, m.mensal, lt ? lt.id : null, opId, JSON.stringify(m.dados), agora, u.login, u.nome, agora, u.login),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", id, num, "Orçamento criado · " + m.nome + (m.mensal ? " · mensal R$ " + m.mensal.toFixed(2) : "") + (lt ? " · a partir do L.T. " + lt.num : ""))
    ];
    if (lt) ops.push(env.DB.prepare("UPDATE levantamentos SET status = 'convertido', orc_id = ?, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND status <> 'convertido'").bind(id, agora, u.login, lt.id));
    try {
      const res = await env.DB.batch(ops);
      if (lt && !res[2].meta.changes) {
        await env.DB.batch([env.DB.prepare("DELETE FROM orcamentos WHERE id = ?").bind(id)]);
        return json({ erro: "O L.T. " + lt.num + " já foi convertido em orçamento por outra pessoa." }, 409);
      }
      await orcVincular(env, m.itens);
      if (opId) await orcAtualizarOp(env, opId, num, m, u, "Orçamento " + num + " montado" + (lt ? " a partir do L.T. " + lt.num : "") + " por " + (u.nome || u.login) + " (" + orcValTxt(m) + ").");
      const row = await env.DB.prepare(ORC_SEL + " WHERE o.id = ?").bind(id).first();
      return json({ item: orcSaida(row, true) }, 201);
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    }
  }
  return json({ erro: "Não foi possível gerar o número. Tente de novo." }, 409);
}
async function orcRotas(request, env, url, u) {
  if (!orcPode(u)) return json({ erro: "Sem permissão para esta área." }, 403);
  const p = url.pathname, m = request.method;
  if (p === "/api/levantamentos" && m === "GET") return ltListar(env);
  let r = p.match(/^\/api\/levantamentos\/([A-Za-z0-9_-]+)(?:\/(sugestao|descartar|reabrir))?$/);
  if (r) {
    if (r[2] === "sugestao" && m === "GET") return ltSugestao(env, r[1]);
    if ((r[2] === "descartar" || r[2] === "reabrir") && m === "POST") {
      const de = r[2] === "descartar" ? "pendente" : "descartado", para = r[2] === "descartar" ? "descartado" : "pendente";
      const res = await env.DB.prepare("UPDATE levantamentos SET status = ?, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND status = ?").bind(para, Date.now(), u.login, r[1], de).run();
      if (!res.meta.changes) return json({ erro: "Este levantamento mudou. Atualize a lista." }, 409);
      return json({ ok: true });
    }
    return json({ erro: "Não encontrado" }, 404);
  }
  if (p === "/api/orcamentos" && m === "GET") {
    const { results } = await env.DB.prepare(ORC_SEL + " WHERE o.excluido = 0 ORDER BY o.ano DESC, o.seq DESC LIMIT 2000").all();
    return json({ itens: results.map((x) => orcSaida(x)) });
  }
  if (p === "/api/orcamentos" && m === "POST") return orcCriar(env, request, u);
  if (p === "/api/orcamentos/vendedores" && m === "GET") {
    const { results } = await env.DB.prepare("SELECT id, nome FROM usuarios WHERE ativo = 1 AND vendedor = 1 ORDER BY nome COLLATE NOCASE").all();
    return json({ vendedores: results });
  }
  r = p.match(/^\/api\/orcamentos\/([A-Za-z0-9_-]+)(?:\/(status|pedido|oportunidade))?$/);
  if (!r) return json({ erro: "Não encontrado" }, 404);
  const id = r[1];
  const atual = await env.DB.prepare(ORC_SEL + " WHERE o.id = ? AND o.excluido = 0").bind(id).first();
  if (!atual) return json({ erro: "Orçamento não encontrado" }, 404);
  if (!r[2] && m === "GET") return json({ item: orcSaida(atual, true) });
  const agora = Date.now();
  if (!r[2] && m === "PUT") {
    if (atual.os_id) return json({ erro: "Este orçamento já foi enviado ao pedido (OS " + atual.os_num + "). Para mudar, duplique o orçamento." }, 409);
    let d; try { d = await lerJson(request, 3e5); } catch { return json({ erro: "Dados inválidos" }, 400); }
    let ant = null; try { ant = JSON.parse(atual.dados || "{}").comodato || null; } catch {}
    const mm = await orcMontar(env, d, u, ant);
    if (mm.erro) return json({ erro: mm.erro }, 400);
    const res = await env.DB.prepare("UPDATE orcamentos SET parceiro_id = ?, cliente = ?, total = ?, mensal = ?, dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ? AND excluido = 0 AND os_id IS NULL")
      .bind(mm.pid, mm.nome, mm.total, mm.mensal, JSON.stringify(mm.dados), agora, u.login, id, parseInt(d.versao, 10) || 0).run();
    if (!res.meta.changes) return json({ erro: "Outra pessoa alterou este orçamento. Abra de novo pela lista para ver a versão atual." }, 409);
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", id, atual.num, "Orçamento alterado · total R$ " + mm.total.toFixed(2) + (mm.mensal ? " · mensal R$ " + mm.mensal.toFixed(2) : "")).run();
    await orcVincular(env, mm.itens);
    if (atual.op_id) await orcAtualizarOp(env, atual.op_id, atual.num, mm, u, "Orçamento " + atual.num + " alterado por " + (u.nome || u.login) + " (" + orcValTxt(mm) + ").");
    return json({ item: orcSaida(await env.DB.prepare(ORC_SEL + " WHERE o.id = ?").bind(id).first(), true) });
  }
  if (r[2] === "status" && m === "POST") {
    let d; try { d = await lerJson(request, 2e3); } catch { d = {}; }
    if (!ORC_STATUS.includes(d.status)) return json({ erro: "Situação inválida" }, 400);
    if (atual.os_id && d.status !== "aprovado") return json({ erro: "Orçamento já enviado ao pedido: a situação fica como Aprovado." }, 409);
    await env.DB.batch([
      env.DB.prepare("UPDATE orcamentos SET status = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(d.status, agora, u.login, id),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", id, atual.num, "Situação: " + d.status)
    ]);
    return json({ item: orcSaida(await env.DB.prepare(ORC_SEL + " WHERE o.id = ?").bind(id).first(), true) });
  }
  if (r[2] === "oportunidade" && m === "POST") return orcParaOportunidade(env, request, u, atual);
  if (r[2] === "pedido" && m === "POST") {
    if (atual.op_id) return json({ erro: "Este orçamento é da oportunidade " + (atual.op_cod || "do CRM") + ". A OS de instalação é gerada ao finalizar a oportunidade como Fechado no CRM." }, 409);
    let b; try { b = await lerJson(request, 12e6); } catch (e) { return json({ erro: e && e.message === "grande" ? "O documento passa de 8 MB." : "Dados inválidos" }, 400); }
    const por = String(b.autorizou || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (por.length < 2) return json({ erro: "Informe quem autorizou o orçamento." }, 400);
    const docPrep = await orcDocAutorizacao(b.documento);
    if (docPrep.erro) return json({ erro: docPrep.erro }, docPrep.status || 400);
    if (docPrep.bin && !env.FOTOS) return json({ erro: "Não dá para guardar o documento agora. Envie sem o arquivo ou tente de novo." }, 503);
    // trava: só um pedido por orçamento
    const trava = await env.DB.prepare("UPDATE orcamentos SET os_id = 'gerando', atualizado_em = ? WHERE id = ? AND os_id IS NULL AND excluido = 0").bind(agora, id).run();
    if (!trava.meta.changes) return json({ erro: "Este orçamento já foi enviado ao pedido." }, 409);
    try {
      const d = JSON.parse(atual.dados), q = rotulo(agora);
      let docMeta = null;
      if (docPrep.bin) {
        await env.FOTOS.put("orcamentos/" + id + "/autorizacao", docPrep.bin, { httpMetadata: { contentType: docPrep.tipo }, customMetadata: { nome: docPrep.nome, usuario: u.login, enviado: String(agora) } });
        docMeta = { nome: docPrep.nome, url: "/api/orcamento-ver/" + encodeURIComponent(id) + "/autorizacao" };
      }
      const autorizacao = { por, quando: q, doc: docMeta };
      d.autorizacao = autorizacao;
      const itens = (d.itens || []).filter((i) => i.tipo !== "servico").map((i) => ({ qtd: (Math.round(i.qtd) || 1) + "x", nome: (String(i.descricao || "") + (i.obs ? " (" + i.obs + ")" : "")).slice(0, 120), st: "pendente", prev: "" }));
      const svs = d.mensal && d.mensal.itens ? d.mensal.itens : [];
      const txtMensal = svs.length ? "Serviço mensal: " + svs.map((s) => (s.qtd > 1 ? (Math.round(s.qtd) || 1) + "x " : "") + s.descricao).join(", ") + (d.mensal.prazo_meses ? " · contrato de " + d.mensal.prazo_meses + " meses" : "") : "";
      const comOd = d.comodato && d.comodato.ativo ? d.comodato : null;
      const txtComodato = comOd ? "Comodato Angela · " + (comOd.meses || "?") + " meses · mensalidade " + Number(comOd.mensalidade || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";
      if (!itens.length) svs.forEach((s) => itens.push({ qtd: (Math.round(s.qtd) || 1) + "x", nome: (s.descricao + " (serviço mensal" + (s.obs ? " · " + s.obs : "") + ")").slice(0, 120), st: "pendente", prev: "" }));
      const cid = d.cliente && d.cliente.cidade ? String(d.cliente.cidade).replace(/\s*\([A-Z]{2}\)\s*$/, "") : "";
      let os = null;
      const histOrc = "OS aberta a partir do orçamento " + atual.num + " (Comercial · enviado ao pedido · autorizado por " + por + ")";
      if (svs.length && !(d.itens || []).length) {
        // só serviço mensal: abre só a OS de monitoramento (conectar)
        os = await abrirOsMensal(env, { od: d, orc: atual.num, cliente: atual.cliente, cidade: cid || "—", histTxt: histOrc, orcamento: { id: atual.id, num: atual.num } }, u);
      }
      for (let t = 0; t < 3 && !os; t++) {
        const num = await proximoNumero(env, "os"), oid = "os-" + aleatorio(6);
        const dados = {
          id: oid, num, tipo: "pedido", sub: null, orc: atual.num, cliente: atual.cliente, cidade: cid || "—",
          obs: "Orçamento " + atual.num + " aprovado · autorizado por " + por + (txtMensal ? ". " + txtMensal : "") + (txtComodato ? ". " + txtComodato : "") + (d.obs ? ". " + String(d.obs).slice(0, 300) : ""),
          servico: ((d.itens || []).length ? "Instalação" : "Ativação do serviço mensal") + " conforme orçamento " + atual.num + (comOd ? " · comodato Angela" : ""), stage: 0, agenda: "A agendar", tecnico: null, pending: null, itens,
          hist: [{ quando: q, quem: u.nome, acao: "OS aberta a partir do orçamento " + atual.num + " (Comercial · enviado ao pedido · autorizado por " + por + (docMeta ? " · documento " + docMeta.nome : "") + ")" + (comOd ? " · comodato Angela" : "") }],
          orcamento: { id: atual.id, num: atual.num }, autorizacao, servicosOrc: orcServicos(d), produtosOrc: orcProdutos(d).itens, descontoProd: orcProdutos(d).desconto
        };
        if (comOd) { dados.comodato = comOd; dados.omieEmpresa = "angela"; }
        try {
          await env.DB.batch([
            env.DB.prepare("INSERT INTO ordens_servico (id, num, stage, dados, versao, atualizado_em, atualizado_por) VALUES (?,?,0,?,1,?,?)").bind(oid, num, JSON.stringify(dados), agora, u.login),
            env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", oid, num, "OS aberta a partir do orçamento " + atual.num)
          ]);
          os = { id: oid, num };
        } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; }
        if (os && svs.length) os.mensal = await abrirOsMensal(env, { od: d, orc: atual.num, cliente: atual.cliente, cidade: cid || "—", histTxt: histOrc, irma: { id: os.id, num: os.num }, orcamento: { id: atual.id, num: atual.num } }, u);
      }
      if (!os) throw new Error("num");
      await env.DB.batch([
        env.DB.prepare("UPDATE orcamentos SET os_id = ?, os_num = ?, status = 'aprovado', dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(os.id, os.num, JSON.stringify(d), agora, u.login, id),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", id, atual.num, "Enviado ao pedido · OS " + os.num + " · autorizado por " + por)
      ]);
      if (atual.lt_id) {
        const lt = await env.DB.prepare("SELECT os_id FROM levantamentos WHERE id = ?").bind(atual.lt_id).first();
        if (lt) await orcNotaCRM(env, lt.os_id, "Orçamento " + atual.num + " enviado ao pedido · OS " + os.num + " aberta no Quadro de OS.", u, null);
      }
      return json({ item: orcSaida(await env.DB.prepare(ORC_SEL + " WHERE o.id = ?").bind(id).first(), true), os });
    } catch (e) {
      await env.DB.prepare("UPDATE orcamentos SET os_id = NULL WHERE id = ? AND os_id = 'gerando'").bind(id).run();
      throw e;
    }
  }
  if (!r[2] && m === "DELETE") {
    if (atual.os_id) return json({ erro: "Orçamento já enviado ao pedido (OS " + atual.os_num + ") não pode ser excluído." }, 409);
    if (!ehAdmin(u) && atual.criado_por !== u.login) return json({ erro: "Só quem criou o orçamento ou um administrador pode excluir." }, 403);
    const ops = [
      env.DB.prepare("UPDATE orcamentos SET excluido = 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(agora, u.login, id),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", id, atual.num, "Orçamento excluído")
    ];
    if (atual.lt_id) ops.push(env.DB.prepare("UPDATE levantamentos SET status = 'pendente', orc_id = NULL, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND orc_id = ?").bind(agora, u.login, atual.lt_id, id));
    await env.DB.batch(ops);
    if (atual.op_id) {
      const op = await env.DB.prepare("SELECT id, etapa, dados FROM crm_oportunidades WHERE id = ?").bind(atual.op_id).first();
      if (op && op.etapa !== "final") { try { const d = JSON.parse(op.dados); if (d.orc === atual.num) d.orc = ""; d.hist = (d.hist || []).concat([{ data: orcHoje(), tipo: "sis", autor: u.nome || "Sistema", texto: "Orçamento " + atual.num + " excluído por " + (u.nome || u.login) + "." }]); await env.DB.prepare("UPDATE crm_oportunidades SET dados = ?, versao = versao + 1 WHERE id = ?").bind(JSON.stringify(d), op.id).run(); } catch {} }
    }
    return json({ ok: true });
  }
  return json({ erro: "Não encontrado" }, 404);
}

// ---- Cadastro de serviços mensais (monitoramento, rastreamento…) usados nos orçamentos
var SVC_PERM = "cad-servicos";
var svcPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, SVC_PERM) : podeVer(u, SVC_PERM));
var SVC_COLS = ["codigo", "descricao", "categoria", "unidade", "preco_venda", "custo", "situacao", "obs"];
function svcLimpa(d) {
  return {
    codigo: cadTxt(d.codigo, 40), descricao: cadTxt(d.descricao, 200), categoria: cadTxt(d.categoria, 60),
    unidade: (cadTxt(d.unidade, 6) || "MÊS").toUpperCase(), preco_venda: cadNum(d.preco_venda), custo: cadNum(d.custo),
    situacao: d.situacao === "Inativo" ? "Inativo" : "Ativo", obs: String(d.obs || "").trim().slice(0, 1000) || null
  };
}
async function svcRotas(request, env, url, u) {
  const r = url.pathname.match(/^\/api\/cadastros\/servicos(?:\/(\d+))?$/), m = request.method;
  if (!r) return json({ erro: "Não encontrado" }, 404);
  const id = r[1] ? parseInt(r[1], 10) : null;
  if (m === "GET") {
    if (!svcPode(u) && !orcPode(u)) return json({ erro: "Sem permissão para esta área." }, 403);
    if (id) {
      const row = await env.DB.prepare("SELECT * FROM servicos WHERE id = ?").bind(id).first();
      return row ? json({ item: row }) : json({ erro: "Não encontrado" }, 404);
    }
    const q = cadNorm(url.searchParams.get("q") || "").slice(0, 80), sit = url.searchParams.get("situacao") || "Ativo";
    const cond = [], args = [];
    if (sit !== "todos") { cond.push("situacao = ?"); args.push(sit === "Inativo" ? "Inativo" : "Ativo"); }
    for (const t of q.split(" ").filter(Boolean).slice(0, 6)) { cond.push("busca LIKE ?"); args.push("%" + t + "%"); }
    const { results } = await env.DB.prepare("SELECT * FROM servicos " + (cond.length ? "WHERE " + cond.join(" AND ") : "") + " ORDER BY descricao COLLATE NOCASE LIMIT 500").bind(...args).all();
    return json({ total: results.length, pagina: 1, por: 500, itens: results });
  }
  if (!svcPode(u, true)) return json({ erro: "Sem permissão para alterar os serviços mensais." }, 403);
  if (!((m === "POST" && !id) || (m === "PUT" && id))) return json({ erro: "Não encontrado" }, 404);
  let d; try { d = await lerJson(request, 2e4); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const s = svcLimpa(d), agora = Date.now();
  if (!s.descricao) return json({ erro: "Informe a descrição do serviço." }, 400);
  if (!s.codigo) {
    if (id) return json({ erro: "Informe o código." }, 400);
    const mx = await env.DB.prepare("SELECT MAX(CAST(substr(codigo, 5) AS INTEGER)) AS n FROM servicos WHERE codigo LIKE 'SRV-%'").first();
    s.codigo = "SRV-" + String(((mx && mx.n) || 0) + 1).padStart(4, "0");
  }
  const busca = cadNorm([s.codigo, s.descricao, s.categoria].join(" "));
  const vals = SVC_COLS.map((c) => s[c]);
  try {
    if (!id) {
      const res = await env.DB.prepare(`INSERT INTO servicos (${SVC_COLS.join(",")}, busca, criado_em, atualizado_em, atualizado_por) VALUES (${SVC_COLS.map(() => "?").join(",")},?,?,?,?)`).bind(...vals, busca, agora, agora, u.login).run();
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "servicos", String(res.meta.last_row_id), s.codigo, "Serviço mensal criado · " + s.descricao).run();
      return json({ item: await env.DB.prepare("SELECT * FROM servicos WHERE id = ?").bind(res.meta.last_row_id).first() }, 201);
    }
    const res = await env.DB.prepare(`UPDATE servicos SET ${SVC_COLS.map((c) => c + " = ?").join(", ")}, busca = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ? AND versao = ?`).bind(...vals, busca, agora, u.login, id, parseInt(d.versao, 10) || 0).run();
    if (!res.meta.changes) return json({ erro: "Outra pessoa alterou este serviço. Abra de novo para ver a versão atual." }, 409);
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "servicos", String(id), s.codigo, "Serviço mensal alterado · " + s.descricao).run();
    return json({ item: await env.DB.prepare("SELECT * FROM servicos WHERE id = ?").bind(id).first() });
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) return json({ erro: "Já existe um serviço com o código " + s.codigo + "." }, 409);
    throw e;
  }
}

// ---- Ligações com o CRM: L.T. e orçamentos de cada oportunidade
async function crmVinculos(env) {
  const [a, b] = await env.DB.batch([
    env.DB.prepare("SELECT c.id AS op, l.id, l.num, l.status, l.os_num, json_array_length(l.itens) AS n FROM crm_oportunidades c JOIN levantamentos l ON l.os_id = c.os_id"),
    env.DB.prepare("SELECT id, num, op_id, total, mensal, status, os_num, atualizado_em FROM orcamentos WHERE excluido = 0 AND op_id IS NOT NULL ORDER BY ano, seq")
  ]);
  const v = {};
  for (const r of a.results) v[r.op] = { lt: { id: r.id, num: r.num, status: r.status, os_num: r.os_num, n: r.n }, orcs: [] };
  for (const r of b.results) (v[r.op_id] = v[r.op_id] || { lt: null, orcs: [] }).orcs.push({ id: r.id, num: r.num, total: r.total, mensal: r.mensal, status: r.status, os_num: r.os_num });
  return v;
}
// Orçamento que vale para a oportunidade: o do campo "Nº do orçamento" ou o último ligado a ela
async function orcDaOp(env, op) {
  const n = String(op.orc || "").trim();
  let r = null;
  if (n) r = await env.DB.prepare("SELECT * FROM orcamentos WHERE excluido = 0 AND num = ? AND (op_id = ? OR op_id IS NULL)").bind(n, op.id).first();
  if (!r) r = await env.DB.prepare("SELECT * FROM orcamentos WHERE excluido = 0 AND op_id = ? ORDER BY atualizado_em DESC LIMIT 1").bind(op.id).first();
  return r;
}

function orcDocAutorizacao(doc) {
  if (!doc || !doc.base64) return { bin: null };
  const tipos = {
    "application/pdf": "application/pdf",
    "image/jpeg": "image/jpeg",
    "image/png": "image/png",
    "image/webp": "image/webp",
    "application/msword": "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  };
  const nomeArq = String(doc.nome || "").toLowerCase();
  const tipo = tipos[String(doc.tipo || "").toLowerCase()] || (nomeArq.endsWith(".pdf") ? "application/pdf" : nomeArq.endsWith(".png") ? "image/png" : nomeArq.endsWith(".webp") ? "image/webp" : nomeArq.endsWith(".jpg") || nomeArq.endsWith(".jpeg") ? "image/jpeg" : nomeArq.endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : nomeArq.endsWith(".doc") ? "application/msword" : "");
  if (!tipo) return { erro: "O documento precisa ser PDF, imagem ou Word.", status: 400 };
  const nome = String(doc.nome || "documento").replace(/[^\w.\- ()áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180) || "documento";
  let bin;
  try {
    const limpo = String(doc.base64).replace(/\s/g, "");
    bin = typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(limpo, "base64")) : Uint8Array.from(atob(limpo), (c) => c.charCodeAt(0));
  } catch { return { erro: "Documento inválido.", status: 400 }; }
  if (!bin.byteLength || bin.byteLength > 8 * 1024 * 1024) return { erro: "O documento está vazio ou passa de 8 MB.", status: 400 };
  return { bin, tipo, nome };
}
async function orcAutorizacaoArquivo(env, chave) {
  const k = decodeURIComponent(String(chave || "")).slice(0, 40);
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(k)) return json({ erro: "Orçamento inválido" }, 400);
  const row = await env.DB.prepare("SELECT id FROM orcamentos WHERE (id = ? OR num = ?) AND excluido = 0").bind(k, k.toUpperCase()).first();
  if (!row || !env.FOTOS) return json({ erro: "Documento não encontrado" }, 404);
  const obj = await env.FOTOS.get("orcamentos/" + row.id + "/autorizacao");
  if (!obj) return json({ erro: "Documento não encontrado" }, 404);
  const nome = (obj.customMetadata && obj.customMetadata.nome) || "autorizacao";
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata && obj.httpMetadata.contentType || "application/octet-stream", "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(nome), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
}
// Documento do orçamento "anexado" à OS e à oportunidade: leitura para quem trabalha na OS, CRM, Compras e Estoque
async function orcVer(env, chave) {
  const k = decodeURIComponent(String(chave || "")).slice(0, 40);
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(k)) return json({ erro: "Orçamento inválido" }, 400);
  const row = await env.DB.prepare(ORC_SEL + " WHERE (o.id = ? OR o.num = ?) AND o.excluido = 0").bind(k, k.toUpperCase()).first();
  if (!row) return json({ erro: "Orçamento não encontrado" }, 404);
  return json({ item: orcSaida(row, true) });
}

// Regras de comissão: os tipos de contrato são os serviços mensais do cadastro (o % e a forma de pagar ficam nas regras)
async function crmRegrasComServicos(env, R) {
  const { results } = await env.DB.prepare("SELECT id, descricao, situacao FROM servicos ORDER BY descricao COLLATE NOCASE").all();
  if (!results.length) return R;
  const antigos = Array.isArray(R.contratos) ? R.contratos : [];
  const contratos = results.map((s) => {
    const id = "srv-" + s.id, a = antigos.find((t) => t.id === id) || antigos.find((t) => cadNorm(t.nome) === cadNorm(s.descricao));
    return { id, nome: s.descricao + (s.situacao === "Ativo" ? "" : " (inativo)"), modo: a && a.modo === "primeira" ? "primeira" : "mensal", venda: a ? +a.venda || 0 : 3, equipe: a ? +a.equipe || 0 : 2, servico_id: s.id };
  });
  return Object.assign({}, R, { contratos });
}

// Orçamento avulso → oportunidade no CRM (com ou sem vendedor responsável)
async function orcParaOportunidade(env, request, u, atual) {
  if (atual.op_id) return json({ erro: "Este orçamento já está na oportunidade " + (atual.op_cod || "do CRM") + "." }, 409);
  if (atual.os_id) return json({ erro: "Este orçamento já foi enviado ao pedido (OS " + atual.os_num + ")." }, 409);
  let b; try { b = await lerJson(request, 2e3); } catch { b = {}; }
  const vend = cadTxt(b.vendedor, 120) || "";
  if (vend && !(await env.DB.prepare("SELECT 1 FROM usuarios WHERE ativo = 1 AND vendedor = 1 AND nome = ?").bind(vend).first())) return json({ erro: "Vendedor não encontrado (marque “Vendedor” no cadastro de usuários)." }, 400);
  let D = {}; try { D = JSON.parse(atual.dados); } catch {}
  const c = D.cliente || {}, mm = D.mensal && D.mensal.ativo ? D.mensal : null, hoje = orcHoje();
  const total = +atual.total || 0, mensal = +atual.mensal || 0;
  const itens = (D.itens || []).map((i) => ({ q: Math.round(i.qtd) || 1, d: String(i.descricao || "") + (i.obs ? " (" + i.obs + ")" : "") }))
    .concat(mm ? (mm.itens || []).map((i) => ({ q: Math.round(i.qtd) || 1, d: String(i.descricao || "") + " (serviço mensal)" })) : []);
  const op = {
    id: "op-" + aleatorio(8), cod: "", cliente: atual.cliente || "", contato: c.contato || "", tel: c.telefone || "",
    cidade: String(c.cidade || "").replace(/\s*\([A-Z]{2}\)\s*$/, ""), servico: "", descricao: D.ref || String(D.obs || "").slice(0, 200),
    os: "", osId: null, tecnico: "", visita: "", vendedor: vend, aux: [], apoio: [], etapa: "montado", desde: hoje, criado: hoje,
    valor: mensal, total, prazo: (mm && mm.prazo_meses) || 36, validade: D.validade || "", orc: atual.num,
    tv: mensal > 0 ? (total > 0 ? "misto" : "recorrente") : "execucao", tvAuto: true, itens, levObs: "",
    hist: [{ data: hoje, tipo: "sis", autor: u.nome || "Sistema", texto: "Criada a partir do orçamento " + atual.num + " por " + (u.nome || u.login) + (vend ? " · responsável: " + vend : " · sem vendedor (visível para todos)") + " (" + orcValTxt({ total, mensal }) + ")." }]
  };
  if (mm && mm.itens && mm.itens.length) { const top = mm.itens.slice().sort((x, y) => (y.total || 0) - (x.total || 0))[0]; op.modalidade = "srv-" + top.servico_id; op.modAuto = true; }
  const criada = await crmInserir(env, op, u.login);
  if (!criada) return json({ erro: "Não foi possível criar a oportunidade." }, 500);
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE orcamentos SET op_id = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND op_id IS NULL").bind(op.id, agora, u.login, atual.id),
    env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "orcamentos", atual.id, atual.num, "Enviado para a oportunidade " + criada.cod + (vend ? " · " + vend : ""))
  ]);
  return json({ item: orcSaida(await env.DB.prepare(ORC_SEL + " WHERE o.id = ?").bind(atual.id).first(), true), op: { id: op.id, cod: criada.cod } });
}
// CRM: oportunidade sem vendedor é de todos; com vendedor, só dele (e de quem participa) — administrador e financeiro veem tudo
function crmPodeVer(d, u) {
  if (!d || !d.vendedor) return true;
  const n = u.nome || "";
  return d.vendedor === n || (d.aux || []).includes(n) || (d.apoio || []).includes(n);
}

// ===== Leads (Comercial · pré-venda) =====
// Lead = contato que chegou (Instagram, Facebook, WhatsApp, bot do site, formulário, indicação, telefone).
// Etapas: novo → contato → qualificado → convertido (oportunidade ou visita técnica) | descartado.
// Visibilidade igual às oportunidades: sem vendedor = todos; com vendedor = ele, o vendedor auxiliar e o apoio técnico; admin e Comissões veem tudo.
var LEAD_PERM = "com-leads";
var LEAD_ETAPAS = ["novo", "contato", "qualificado", "convertido", "descartado"];
var LEAD_ORIGENS = { instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp", bot: "Bot do site", site: "Formulário do site", indicacao: "Indicação", telefone: "Telefone", outro: "Outro" };
var LEAD_MOTIVOS = ["Sem interesse", "Fora da área de atendimento", "Só pesquisando preço", "Contato inválido / não responde", "Duplicado", "Já é cliente (encaminhado ao atendimento)", "Outro"];
var LEAD_SEL = "SELECT id, cod, etapa, vendedor, op_id, os_id, dados, versao, criado_em, atualizado_em FROM leads";
var leadTelNorm = (t) => {
  let d = String(t || "").replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length >= 8 ? d.slice(-11) : "";
};
var leadVerTudo = (u) => ehAdmin(u) || (u.permissoes.includes("com-comissoes") && !soProprio(u, "com-comissoes"));
// Vê o lead: quem vê tudo, todos se não tem vendedor, o responsável, o vendedor auxiliar e o apoio técnico
// (do lead ou da oportunidade que nasceu dele).
function leadPodeVer(d, u, op) {
  if (leadVerTudo(u) || !d.vendedor) return true;
  const n = u.nome || "";
  const na = (x) => !!x && (x.vendedor === n || (x.aux || []).includes(n) || (x.apoio || []).includes(n));
  return na(d) || na(op);
}
// Equipe das oportunidades (para quem participa da oportunidade ver também o lead de origem)
async function leadOpsEquipe(env) {
  const { results } = await env.DB.prepare("SELECT id, dados FROM crm_oportunidades").all();
  const m = {};
  for (const r of results || []) { try { const o = JSON.parse(r.dados); m[r.id] = { vendedor: o.vendedor || "", aux: o.aux || [], apoio: o.apoio || [] }; } catch {} }
  return m;
}
async function leadTecnicos(env) {
  const { results } = await env.DB.prepare("SELECT nome FROM usuarios WHERE ativo = 1 AND perfil = 'tecnico' ORDER BY nome COLLATE NOCASE").all();
  return [...new Set(results.map((r) => r.nome))];
}
function leadSaida(r) {
  let d = {};
  try { d = JSON.parse(r.dados); } catch {}
  d.id = r.id; d.cod = r.cod; d.etapa = r.etapa; d.vendedor = r.vendedor || ""; d.versao = r.versao;
  return d;
}
function leadLimparEntrada(b) {
  const t = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const origem = String(b.origem || "").toLowerCase().trim();
  return {
    nome: t(b.nome, 120),
    empresa: t(b.empresa, 160),
    tel: t(b.telefone || b.tel || b.whatsapp, 40),
    email: t(b.email, 120).toLowerCase(),
    cidade: t(b.cidade, 80),
    origem: LEAD_ORIGENS[origem] ? origem : "outro",
    campanha: t(b.campanha || b.anuncio, 160),
    pagina: t(b.pagina, 300),
    mensagem: String(b.mensagem || "").trim().slice(0, 4000),
    conversa: String(b.conversa || "").trim().slice(0, 20000),
    interesse: t(b.interesse, 80),
    tipoCliente: t(b.tipo_cliente || b.tipoCliente, 40),
    melhorHorario: t(b.melhor_horario || b.melhorHorario, 80),
  };
}
async function leadProxCod(env) {
  const r = await env.DB.prepare("SELECT COALESCE(MAX(seq),0) AS m FROM leads").first();
  const seq = (r ? r.m : 0) + 1;
  return { seq, cod: "LD-" + String(seq).padStart(5, "0") };
}
// cria o lead (ou junta ao lead aberto com o mesmo telefone/e-mail)
async function leadCriar(env, e, quem, autor, vendedor) {
  const agora = Date.now();
  const tn = leadTelNorm(e.tel);
  let dup = null;
  if (tn) dup = await env.DB.prepare(LEAD_SEL + " WHERE tel_norm = ? AND etapa IN ('novo','contato','qualificado') ORDER BY criado_em DESC LIMIT 1").bind(tn).first();
  if (!dup && e.email) dup = await env.DB.prepare(LEAD_SEL + " WHERE email = ? AND etapa IN ('novo','contato','qualificado') ORDER BY criado_em DESC LIMIT 1").bind(e.email).first();
  if (dup) {
    const d = leadSaida(dup);
    for (const k of ["nome", "empresa", "tel", "email", "cidade", "campanha", "interesse", "tipoCliente", "melhorHorario"]) if (!d[k] && e[k]) d[k] = e[k];
    if (e.conversa) d.conversa = (d.conversa ? d.conversa + "\n\n— nova conversa —\n" : "") + e.conversa;
    if (e.aux) d.aux = [...new Set((d.aux || []).concat(e.aux))].filter((x) => x !== d.vendedor);
    if (e.apoio) d.apoio = [...new Set((d.apoio || []).concat(e.apoio))];
    d.hist = d.hist || [];
    d.hist.push({ q: agora, autor, tipo: "sis", texto: "Novo contato pelo canal " + LEAD_ORIGENS[e.origem] + (e.mensagem ? ": " + e.mensagem.slice(0, 600) : "") + " (lead já estava aberto — juntado a este card)." });
    d.novoContato = agora;
    await env.DB.prepare("UPDATE leads SET dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ?").bind(JSON.stringify(d), agora, quem, dup.id).run();
    return { id: dup.id, cod: dup.cod, duplicado: true };
  }
  const pre = !!(e.interesse && e.cidade);
  const d = Object.assign({}, e, {
    chegou: agora, desde: agora, primeiroContato: null, contatos: [], retorno: "",
    preQualificado: pre,
    hist: [{ q: agora, autor, tipo: "sis", texto: "Lead recebido · " + LEAD_ORIGENS[e.origem] + (e.campanha ? " · " + e.campanha : "") + (vendedor ? " · responsável: " + vendedor : " · sem vendedor (visível para todos)") + (pre ? " · já chegou com interesse e cidade (pré-qualificado)" : "") }],
  });
  for (let i = 0; i < 3; i++) {
    const { seq, cod } = await leadProxCod(env);
    const id = "ld-" + aleatorio(8);
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO leads (id, seq, cod, etapa, origem, tel_norm, email, vendedor, dados, versao, criado_em, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)")
          .bind(id, seq, cod, "novo", e.origem, tn || null, e.email || null, vendedor || null, JSON.stringify(d), agora, agora, quem),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, quem, "leads", id, cod, "Lead recebido · " + LEAD_ORIGENS[e.origem]),
      ]);
      return { id, cod, duplicado: false };
    } catch (err) {
      if (!/UNIQUE/i.test(String(err && err.message))) throw err;
    }
  }
  throw new Error("Não foi possível gerar o número do lead.");
}
async function leadVendedores(env) {
  const { results } = await env.DB.prepare("SELECT nome FROM usuarios WHERE ativo = 1 AND vendedor = 1 ORDER BY nome COLLATE NOCASE").all();
  return results.map((r) => r.nome);
}
async function leadToken(env, novo) {
  let r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'leads_token'").first();
  if (!r || novo) {
    const t = "ld_" + aleatorio(24);
    await env.DB.prepare("INSERT INTO crm_config (chave, valor) VALUES ('leads_token', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(t).run();
    return t;
  }
  return r.valor;
}
// ---- entrada pública (bot do site, formulário, Meta, WhatsApp) ----
var LEAD_CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, x-sgo-chave", "access-control-max-age": "86400" };
async function leadEntrada(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: LEAD_CORS });
  if (request.method !== "POST") return json({ erro: "Use POST." }, 405, LEAD_CORS);
  let b;
  try { b = await lerJson(request, 3e4); } catch { return json({ erro: "JSON inválido." }, 400, LEAD_CORS); }
  const chave = request.headers.get("x-sgo-chave") || String(b.chave || "");
  const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'leads_token'").first();
  if (!r || !chave || !iguais(chave, r.valor)) return json({ erro: "Chave inválida." }, 401, LEAD_CORS);
  if (b.site_url) return json({ ok: true }, 200, LEAD_CORS); // armadilha anti-robô do formulário (campo escondido)
  const e = leadLimparEntrada(b);
  if (!e.nome && !e.tel && !e.email) return json({ erro: "Informe pelo menos nome e telefone ou e-mail." }, 400, LEAD_CORS);
  if (!e.tel && !e.email) return json({ erro: "Informe telefone ou e-mail para contato." }, 400, LEAD_CORS);
  if (!b.origem) e.origem = "site";
  const res = await leadCriar(env, e, "integracao", LEAD_ORIGENS[e.origem], "");
  return json({ ok: true, lead: res.cod, duplicado: res.duplicado }, 200, LEAD_CORS);
}
// ---- rotas internas ----
async function leadRotas(request, env, url, u) {
  const p = url.pathname, m = request.method;
  if (p === "/api/leads" && m === "GET") {
    const { results } = await env.DB.prepare(LEAD_SEL + " ORDER BY criado_em DESC LIMIT 3000").all();
    const ops = leadVerTudo(u) ? {} : await leadOpsEquipe(env);
    const docs = results.map(leadSaida).filter((d) => leadPodeVer(d, u, d.op && ops[d.op.id]));
    return json({ docs, eu: { nome: u.nome, admin: ehAdmin(u), verTudo: leadVerTudo(u) }, vendedores: await leadVendedores(env), tecnicos: await leadTecnicos(env), motivos: LEAD_MOTIVOS, origens: LEAD_ORIGENS });
  }
  if (p === "/api/leads" && m === "POST") {
    let b;
    try { b = await lerJson(request, 3e4); } catch { return json({ erro: "Dados inválidos." }, 400); }
    const e = leadLimparEntrada(b);
    if (!e.nome) return json({ erro: "Informe o nome do contato." }, 400);
    if (!e.tel && !e.email) return json({ erro: "Informe o telefone ou o e-mail." }, 400);
    if (!b.origem) return json({ erro: "Escolha a origem do lead." }, 400);
    let vend = String(b.vendedor || "").trim();
    const vends = await leadVendedores(env);
    if (vend && !vends.includes(vend)) return json({ erro: "Vendedor não encontrado." }, 400);
    // Equipe já na criação: vendedor auxiliar e apoio técnico (só nomes cadastrados)
    const tecs = await leadTecnicos(env);
    const lim = (l, ok) => [...new Set((Array.isArray(l) ? l : []).map((x) => String(x || "").trim().slice(0, 120)).filter((x) => x && ok.includes(x)))].slice(0, 20);
    const aux = lim(b.aux, vends).filter((x) => x !== vend), apoio = lim(b.apoio, tecs);
    if (aux.length) e.aux = aux;
    if (apoio.length) e.apoio = apoio;
    const res = await leadCriar(env, e, u.login, u.nome || u.login, vend);
    return json({ ok: true, id: res.id, cod: res.cod, duplicado: res.duplicado });
  }
  if (p === "/api/leads/config") {
    if (!ehAdmin(u)) return json({ erro: "Só o administrador vê a chave da integração." }, 403);
    const token = await leadToken(env, m === "POST");
    return json({ token, url: url.origin + "/api/leads/entrada" });
  }
  const r = p.match(/^\/api\/leads\/(ld-[a-z0-9]{6,40})\/acao$/);
  if (!r || m !== "POST") return json({ erro: "Não encontrado" }, 404);
  const row = await env.DB.prepare(LEAD_SEL + " WHERE id = ?").bind(r[1]).first();
  if (!row) return json({ erro: "Lead não encontrado." }, 404);
  const d = leadSaida(row);
  let opEq = null;
  if (d.op && d.op.id && !leadVerTudo(u)) opEq = (await leadOpsEquipe(env))[d.op.id] || null;
  if (!leadPodeVer(d, u, opEq)) return json({ erro: "Este lead está com o vendedor " + d.vendedor + "." }, 403);
  let b;
  try { b = await lerJson(request, 3e4); } catch { return json({ erro: "Dados inválidos." }, 400); }
  if (b.versao && +b.versao !== row.versao) return json({ erro: "Outra pessoa alterou este lead. Atualizando…" }, 409);
  const agora = Date.now(), autor = u.nome || u.login, t = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
  const fim = d.etapa === "convertido" || d.etapa === "descartado";
  const hist = (texto, tipo = "nota") => { d.hist = d.hist || []; d.hist.push({ q: agora, autor, tipo, texto }); };
  const souVend = async () => ehAdmin(u) || (await leadVendedores(env)).includes(autor);
  let extra = {};
  switch (b.acao) {
    case "assumir": {
      if (fim) return json({ erro: "Lead finalizado." }, 400);
      if (d.vendedor && d.vendedor !== autor && !leadVerTudo(u)) return json({ erro: "Lead já está com " + d.vendedor + "." }, 409);
      if (!(await souVend())) return json({ erro: "Só quem está marcado como Vendedor pode assumir leads." }, 403);
      d.vendedor = autor; hist("Assumido por " + autor + ".", "sis"); break;
    }
    case "encaminhar": {
      if (fim) return json({ erro: "Lead finalizado." }, 400);
      if (d.vendedor && d.vendedor !== autor && !leadVerTudo(u)) return json({ erro: "Só o responsável pode encaminhar." }, 403);
      const v = t(b.vendedor, 120);
      if (v && !(await leadVendedores(env)).includes(v)) return json({ erro: "Vendedor não encontrado." }, 400);
      const mot = t(b.motivo, 300);
      if (!mot) return json({ erro: "Informe o motivo do encaminhamento." }, 400);
      hist((v ? "Encaminhado de " + (d.vendedor || "ninguém") + " para " + v : "Devolvido para todos (sem vendedor)") + " · " + mot, "sis");
      d.vendedor = v; break;
    }
    case "contato": {
      if (fim) return json({ erro: "Lead finalizado." }, 400);
      const tipos = { ligacao: "Ligação", whatsapp: "WhatsApp", email: "E-mail", direct: "Mensagem no Instagram/Facebook", presencial: "Presencial" };
      const res = { falou: "Falou com o cliente", sem_resposta: "Sem resposta", retornar: "Pediu para retornar" };
      if (!tipos[b.tipo]) return json({ erro: "Escolha como foi o contato." }, 400);
      if (!res[b.resultado]) return json({ erro: "Escolha o resultado do contato." }, 400);
      const txt = t(b.texto, 2000);
      if (!txt) return json({ erro: "Descreva o que aconteceu no contato." }, 400);
      const ret = /^\d{4}-\d{2}-\d{2}$/.test(String(b.retorno || "")) ? b.retorno : "";
      if (b.resultado === "retornar" && !ret) return json({ erro: "Informe a data do retorno." }, 400);
      if (!d.vendedor) { if (!(await souVend())) return json({ erro: "Só quem está marcado como Vendedor pode atender leads." }, 403); d.vendedor = autor; }
      d.contatos = d.contatos || [];
      d.contatos.push({ q: agora, tipo: b.tipo, resultado: b.resultado, texto: txt, retorno: ret, autor });
      if (!d.primeiroContato) d.primeiroContato = agora;
      d.retorno = ret;
      d.novoContato = null;
      hist(tipos[b.tipo] + " · " + res[b.resultado] + (ret ? " · retornar em " + ret.split("-").reverse().join("/") : "") + ": " + txt, "contato");
      if (d.etapa === "novo") { d.etapa = "contato"; d.desde = agora; }
      break;
    }
    case "qualificar": {
      if (fim) return json({ erro: "Lead finalizado." }, 400);
      const q = { interesse: t(b.interesse, 80), tipoCliente: t(b.tipoCliente, 40), cidade: t(b.cidade, 80), porte: t(b.porte, 120), obsQualif: t(b.obs, 2000) };
      if (!q.interesse) return json({ erro: "Escolha o serviço de interesse." }, 400);
      if (!q.tipoCliente) return json({ erro: "Escolha o tipo de cliente." }, 400);
      if (!q.cidade) return json({ erro: "Informe a cidade." }, 400);
      if (!d.primeiroContato) return json({ erro: "Registre o primeiro contato antes de qualificar." }, 400);
      Object.assign(d, q);
      if (!d.vendedor) d.vendedor = autor;
      hist("Qualificado: " + q.interesse + " · " + q.tipoCliente + " · " + q.cidade + (q.porte ? " · " + q.porte : "") + (q.obsQualif ? ". " + q.obsQualif : ""), "sis");
      if (d.etapa !== "qualificado") { d.etapa = "qualificado"; d.desde = agora; }
      break;
    }
    case "converter": {
      if (d.etapa !== "qualificado") return json({ erro: "Qualifique o lead antes de converter." }, 400);
      const vend = t(b.vendedor, 120);
      if (vend && vend !== d.vendedor && !(await leadVendedores(env)).includes(vend)) return json({ erro: "Vendedor não encontrado." }, 400);
      const cliente = d.empresa || d.nome;
      const desc = [d.interesse, d.tipoCliente, d.porte, d.obsQualif || d.mensagem].filter(Boolean).join(" · ").slice(0, 400);
      if (b.destino === "oportunidade") {
        const hoje = crmHoje();
        const op = {
          id: "op-" + aleatorio(8), cod: "", cliente, contato: d.nome, tel: d.tel, cidade: d.cidade || "",
          servico: d.interesse || "", descricao: desc, os: "", osId: null, tecnico: "", visita: "",
          vendedor: vend, aux: (d.aux || []).filter((x) => x !== vend), apoio: (d.apoio || []).slice(), etapa: "montar", desde: hoje, criado: hoje,
          valor: 0, total: 0, prazo: 36, validade: "", itens: [], levObs: "",
          lead: { id: d.id, cod: d.cod, origem: LEAD_ORIGENS[d.origem] || "" },
          hist: [{ data: hoje, tipo: "sis", autor, texto: "Criada a partir do lead " + d.cod + " (" + (LEAD_ORIGENS[d.origem] || "") + (d.campanha ? " · " + d.campanha : "") + ") · orçar sem visita técnica" + (vend ? " · responsável: " + vend : "") + (desc ? ". " + desc : "") }],
        };
        const criada = await crmInserir(env, op, u.login);
        if (!criada) return json({ erro: "Não foi possível criar a oportunidade." }, 500);
        d.op = { id: op.id, cod: criada.cod }; d.destino = "oportunidade";
        hist("Convertido em oportunidade " + criada.cod + " (orçamento a montar).", "sis");
        extra.op_id = op.id;
      } else if (b.destino === "visita") {
        const q = rotulo(agora);
        let os = null;
        for (let i = 0; i < 3 && !os; i++) {
          const num = await proximoNumero(env, "os"), id = "os-" + aleatorio(6);
          const dados = {
            id, num, tipo: "visita", sub: null, orc: null, cliente, cidade: d.cidade || "—",
            obs: "Lead " + d.cod + " (" + (LEAD_ORIGENS[d.origem] || "") + ") · contato: " + d.nome + (d.tel ? " · " + d.tel : "") + (desc ? ". " + desc : "") + (t(b.obs, 600) ? ". " + t(b.obs, 600) : ""),
            servico: "Levantamento para orçamento" + (d.interesse ? " · " + d.interesse : ""),
            stage: 3, agenda: "A agendar", tecnico: null, pending: null, itens: [],
            lead: { id: d.id, cod: d.cod, vendedor: vend, aux: d.aux || [], apoio: d.apoio || [], contato: d.nome, tel: d.tel, origem: LEAD_ORIGENS[d.origem] || "" },
            hist: [{ quando: q, quem: autor, acao: "OS de visita técnica aberta a partir do lead " + d.cod + " (Comercial) · direto para agendamento" }],
          };
          try {
            await env.DB.batch([
              env.DB.prepare("INSERT INTO ordens_servico (id, num, stage, dados, versao, atualizado_em, atualizado_por) VALUES (?,?,3,?,1,?,?)").bind(id, num, JSON.stringify(dados), agora, u.login),
              env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", id, num, "OS de visita aberta a partir do lead " + d.cod),
            ]);
            os = { id, num };
          } catch (err) { if (!/UNIQUE/i.test(String(err && err.message))) throw err; }
        }
        if (!os) return json({ erro: "Não foi possível abrir a OS de visita." }, 500);
        d.os = os; d.destino = "visita";
        hist("Convertido em visita técnica · OS " + os.num + " aberta em Aguardando agendamento. Quando a visita for concluída, a oportunidade nasce com " + (vend || "o vendedor") + " como responsável.", "sis");
        extra.os_id = os.id;
      } else return json({ erro: "Escolha: visita técnica ou oportunidade." }, 400);
      d.vendedor = vend; d.etapa = "convertido"; d.desde = agora; d.convertido = agora;
      break;
    }
    case "descartar": {
      if (fim) return json({ erro: "Lead já finalizado." }, 400);
      const mot = t(b.motivo, 120), obs = t(b.obs, 1000);
      if (!LEAD_MOTIVOS.includes(mot)) return json({ erro: "Escolha o motivo do descarte." }, 400);
      if (mot === "Outro" && !obs) return json({ erro: "Descreva o motivo." }, 400);
      d.motivo = mot; d.motivoObs = obs; d.etapaAnterior = d.etapa; d.etapa = "descartado"; d.desde = agora; d.descartado = agora;
      hist("Descartado · " + mot + (obs ? ": " + obs : ""), "sis");
      break;
    }
    case "reabrir": {
      if (d.etapa !== "descartado") return json({ erro: "Só lead descartado pode ser reaberto." }, 400);
      const mot = t(b.motivo, 300);
      if (!mot) return json({ erro: "Informe o motivo para reabrir." }, 400);
      d.etapa = d.primeiroContato ? "contato" : "novo"; d.desde = agora; d.motivo = ""; d.motivoObs = "";
      hist("Reaberto: " + mot, "sis");
      break;
    }
    case "equipe": {
      if (fim) return json({ erro: "Lead finalizado: a equipe agora fica na oportunidade." }, 400);
      if (d.vendedor && d.vendedor !== autor && !leadVerTudo(u) && !(d.aux || []).includes(autor)) return json({ erro: "Só o responsável pode mudar a equipe." }, 403);
      const vends = await leadVendedores(env), tecs = await leadTecnicos(env);
      const lim = (l, ok) => [...new Set((Array.isArray(l) ? l : []).map((x) => t(x, 120)).filter((x) => x && ok.includes(x)))].slice(0, 20);
      const aux = lim(b.aux, vends).filter((x) => x !== d.vendedor), apoio = lim(b.apoio, tecs);
      if (JSON.stringify([d.aux || [], d.apoio || []]) === JSON.stringify([aux, apoio])) return json({ ok: true, item: d });
      d.aux = aux; d.apoio = apoio;
      hist("Equipe: " + (aux.length ? "vendedor auxiliar " + aux.join(", ") : "sem vendedor auxiliar") + " · " + (apoio.length ? "apoio técnico " + apoio.join(", ") : "sem apoio técnico") + ".", "sis");
      break;
    }
    case "nota": {
      const txt = t(b.texto, 2000);
      if (!txt) return json({ erro: "Escreva a anotação." }, 400);
      hist(txt, "nota"); break;
    }
    case "editar": {
      if (fim) return json({ erro: "Lead finalizado não pode ser editado." }, 400);
      const e = leadLimparEntrada(Object.assign({ origem: d.origem }, b.campos || {}));
      if (!e.nome) return json({ erro: "Informe o nome do contato." }, 400);
      if (!e.tel && !e.email) return json({ erro: "Informe o telefone ou o e-mail." }, 400);
      const mud = [];
      for (const k of ["nome", "empresa", "tel", "email", "cidade", "origem", "campanha", "melhorHorario"]) if ((d[k] || "") !== e[k]) { mud.push(k); d[k] = e[k]; }
      if (!mud.length) return json({ ok: true, item: d });
      hist("Dados do contato alterados (" + mud.join(", ") + ").", "sis");
      break;
    }
    default:
      return json({ erro: "Ação desconhecida." }, 400);
  }
  if (d.aux && d.vendedor) d.aux = d.aux.filter((x) => x !== d.vendedor);
  const set = ["dados = ?", "etapa = ?", "vendedor = ?", "origem = ?", "tel_norm = ?", "email = ?", "versao = versao + 1", "atualizado_em = ?", "atualizado_por = ?"];
  const vals = [JSON.stringify(Object.assign({}, d, { versao: undefined })), d.etapa, d.vendedor || null, d.origem, leadTelNorm(d.tel) || null, d.email || null, agora, u.login];
  if (extra.op_id) { set.push("op_id = ?"); vals.push(extra.op_id); }
  if (extra.os_id) { set.push("os_id = ?"); vals.push(extra.os_id); }
  const up = await env.DB.prepare("UPDATE leads SET " + set.join(", ") + " WHERE id = ? AND versao = ?").bind(...vals, row.id, row.versao).run();
  if (!up.meta || !up.meta.changes) return json({ erro: "Outra pessoa alterou este lead. Atualizando…" }, 409);
  await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "leads", row.id, row.cod, (d.hist[d.hist.length - 1] || {}).texto ? d.hist[d.hist.length - 1].texto.slice(0, 300) : b.acao).run();
  const novo = await env.DB.prepare(LEAD_SEL + " WHERE id = ?").bind(row.id).first();
  return json({ ok: true, item: leadSaida(novo) });
}
// visita técnica de um lead concluída → a oportunidade criada pelo crmDaOS herda vendedor, contato e telefone do lead
async function leadNaOportunidade(env, os, op) {
  if (!os || !os.lead || !op) return;
  op.lead = { id: os.lead.id, cod: os.lead.cod, origem: os.lead.origem || "" };
  if (!op.vendedor && os.lead.vendedor) op.vendedor = os.lead.vendedor;
  if (!(op.aux || []).length && Array.isArray(os.lead.aux)) op.aux = os.lead.aux.filter((x) => x !== op.vendedor);
  if (!(op.apoio || []).length && Array.isArray(os.lead.apoio)) op.apoio = os.lead.apoio.slice();
  if (!op.contato && os.lead.contato) op.contato = os.lead.contato;
  if (!op.tel && os.lead.tel) op.tel = os.lead.tel;
  if (op.hist && op.hist[0]) op.hist[0].texto += " · origem: lead " + os.lead.cod + (os.lead.origem ? " (" + os.lead.origem + ")" : "") + (op.vendedor ? " · responsável: " + op.vendedor : "");
}
async function leadLigarOp(env, os, op) {
  if (!os || !os.lead || !op || !op.cod) return;
  try {
    const row = await env.DB.prepare(LEAD_SEL + " WHERE id = ?").bind(os.lead.id).first();
    if (!row) return;
    const d = leadSaida(row);
    d.op = { id: op.id, cod: op.cod };
    d.hist = d.hist || [];
    d.hist.push({ q: Date.now(), autor: "Sistema", tipo: "sis", texto: "Visita técnica da OS " + os.num + " concluída · oportunidade " + op.cod + " criada no CRM." });
    delete d.versao;
    await env.DB.prepare("UPDATE leads SET dados = ?, op_id = ?, versao = versao + 1, atualizado_em = ? WHERE id = ?").bind(JSON.stringify(d), op.id, Date.now(), row.id).run();
  } catch (e) {}
}

// ===== Compras · ciclo do pedido (v20) =====
// Pedido nasce "Aguardando enviar ao fornecedor" (status 'aguardando' + dados.enviado vazio)
// → Marcar pedido enviado (dados.enviado, nova previsão) → "Aguardando entrega"
// → Marcar entregue: por Compras (aqui) ou pelo Estoque no Quadro de OS ("Chegou · dar entrada"), e um atualiza o outro.
async function cmpOrigensPedido(env, p) {
  if (!p.cot_id) return [];
  const cot = await env.DB.prepare("SELECT dados FROM compras_cotacoes WHERE id = ?").bind(p.cot_id).first();
  if (!cot) return [];
  let pd = {};
  try { pd = JSON.parse(p.dados); } catch {}
  const ks = new Set((pd.itens || []).map((i) => i.k));
  const out = [];
  for (const l of JSON.parse(cot.dados).linhas || []) if (ks.has(l.k)) for (const o of l.origem || []) out.push(Object.assign({ k: l.k }, o));
  return out;
}
var cmpChegou = (st) => st && st !== "comprar" && st !== "comprado";
// itens das OS desse pedido: muda situação/previsão com controle de versão
async function cmpAtualizarOS(env, origens, u, fn, textoHist) {
  const porOS = new Map();
  for (const o of origens) if (o.tipo === "os") {
    if (!porOS.has(o.os_id)) porOS.set(o.os_id, []);
    porOS.get(o.os_id).push(o);
  }
  const agora = Date.now(), q = rotulo(agora), mexidas = [];
  for (const [osId, its] of porOS) {
    for (let t = 0; t < 4; t++) {
      const row = await env.DB.prepare("SELECT id, num, versao, dados FROM ordens_servico WHERE id = ?").bind(osId).first();
      if (!row) break;
      const od = JSON.parse(row.dados);
      let n = 0;
      for (const o of its) {
        const it = (od.itens || [])[o.idx];
        if (!it || it.nome !== o.nome) continue;
        const novo = fn(it);
        if (novo) { od.itens[o.idx] = Object.assign({}, it, novo); n++; }
      }
      if (!n) break;
      const falta = (od.itens || []).filter((x) => x.st === "comprar" || x.st === "comprado").length;
      let extra = "";
      if (textoHist.volta && !falta && od.stage === 2) { od.stage = 1; od.fromCompras = true; extra = " · todo o material chegou, volta para Separação"; }
      od.hist = (od.hist || []).concat([{ quando: q, quem: u.nome || u.login, acao: textoHist.txt(n) + extra }]);
      const r = await env.DB.batch([
        env.DB.prepare("UPDATE ordens_servico SET stage = ?, dados = ?, versao = versao + 1, atualizado_em = ?, atualizado_por = ? WHERE id = ? AND versao = ?").bind(od.stage, JSON.stringify(od), agora, u.login, osId, row.versao),
        env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "os", osId, row.num, (textoHist.txt(n) + extra).slice(0, 300)),
      ]);
      if (r[0].meta.changes) { mexidas.push(row.num); break; }
    }
  }
  return mexidas;
}
async function cmpEntregar(env, p, u, origem) {
  const agora = Date.now(), pd = JSON.parse(p.dados);
  if (!pd.enviado) pd.enviado = { em: agora, por: u.nome || u.login, obs: "marcado junto com a entrega" };
  pd.entregue = { em: agora, por: u.nome || u.login, origem };
  const r = await env.DB.prepare("UPDATE compras_pedidos SET status = 'entregue', dados = ?, atualizado_em = ? WHERE id = ? AND status = 'aguardando'").bind(JSON.stringify(pd), agora, p.id).run();
  if (!r.meta.changes) return false;
  const origens = await cmpOrigensPedido(env, p);
  const ops = [env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "compras", p.id, p.num, "Pedido entregue · " + (origem === "estoque" ? "entrada dada pelo Estoque no Quadro de OS" : "marcado por Compras"))];
  for (const o of origens) if (o.tipo === "sc") ops.push(env.DB.prepare("UPDATE compras_solicitacoes SET status = 'recebido', atualizado_em = ? WHERE id = ? AND status = 'comprado'").bind(agora, o.id));
  await env.DB.batch(ops);
  try { await estEntradaCompra(env, p, pd, u); } catch (e) {}
  return origens;
}
async function cmpAcaoPedido2(env, request, u, id) {
  let d;
  try { d = await lerJson(request, 4e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const p = await env.DB.prepare("SELECT * FROM compras_pedidos WHERE id = ?").bind(id).first();
  if (!p) return json({ erro: "Pedido não encontrado." }, 404);
  if (p.status !== "aguardando") return json({ erro: "Este pedido já está " + (p.status === "entregue" ? "entregue" : "cancelado") + "." }, 409);
  const pd = JSON.parse(p.dados), agora = Date.now();
  if (d.acao === "enviado") {
    if (pd.enviado) return json({ erro: "Este pedido já foi enviado ao fornecedor." }, 409);
    const hoje = cmpHoje();
    let prev = /^\d{4}-\d{2}-\d{2}$/.test(String(d.prev || "")) ? d.prev : cmpAddUteis(hoje, parseInt(pd.prazo, 10) || 0);
    if (prev < hoje) return json({ erro: "A previsão de entrega não pode ser antes de hoje." }, 400);
    pd.enviado = { em: agora, por: u.nome || u.login, obs: cadTxt(d.obs, 300) || "" };
    const origens = await cmpOrigensPedido(env, p);
    const ops = [
      env.DB.prepare("UPDATE compras_pedidos SET dados = ?, prev = ?, atualizado_em = ? WHERE id = ? AND status = 'aguardando'").bind(JSON.stringify(pd), prev, agora, id),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "compras", id, p.num, "Pedido enviado ao fornecedor " + pd.fornecedor + " · previsão " + prev + (pd.enviado.obs ? " · " + pd.enviado.obs : "")),
    ];
    for (const o of origens) if (o.tipo === "sc") ops.push(env.DB.prepare("UPDATE compras_solicitacoes SET prev = ?, atualizado_em = ? WHERE id = ?").bind(prev, agora, o.id));
    await env.DB.batch(ops);
    const pv = prev.slice(8, 10) + "/" + prev.slice(5, 7);
    await cmpAtualizarOS(env, origens, u, (it) => (it.st === "comprado" ? { prev, pc: p.num } : null), { txt: (n) => "Compras: pedido " + p.num + " enviado ao fornecedor " + pd.fornecedor + " · " + n + (n === 1 ? " item chega " : " itens chegam ") + pv });
    return json({ ok: true, prev });
  }
  if (d.acao === "entregue") {
    const origens = await cmpEntregar(env, p, u, "compras");
    if (!origens) return json({ erro: "Este pedido mudou. Atualize a tela." }, 409);
    const os = await cmpAtualizarOS(env, origens, u, (it) => (it.st === "comprado" ? { st: "recebido", pc: p.num } : null), { volta: true, txt: (n) => "Entrada no estoque: " + n + (n === 1 ? " item" : " itens") + " do pedido " + p.num + " (" + pd.fornecedor + ") · entrega marcada por Compras" });
    return json({ ok: true, os });
  }
  if (d.acao === "cancelar") {
    await env.DB.batch([
      env.DB.prepare("UPDATE compras_pedidos SET status = 'cancelado', atualizado_em = ? WHERE id = ?").bind(agora, id),
      env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "compras", id, p.num, "Pedido cancelado"),
    ]);
    return json({ ok: true });
  }
  return json({ erro: "Ação inválida" }, 400);
}
// Estoque deu entrada no Quadro de OS → quando todos os itens de OS de um pedido chegaram, o pedido fica "Entregue"
async function cmpSyncDaOS(env, os, email) {
  if (!os || !Array.isArray(os.itens) || !os.itens.some((i) => i && i.pc && cmpChegou(i.st))) return;
  const pcs = [...new Set(os.itens.filter((i) => i && i.pc && cmpChegou(i.st)).map((i) => i.pc))];
  for (const num of pcs) {
    const p = await env.DB.prepare("SELECT * FROM compras_pedidos WHERE num = ? AND status = 'aguardando'").bind(num).first();
    if (!p) continue;
    const origens = (await cmpOrigensPedido(env, p)).filter((o) => o.tipo === "os");
    if (!origens.length) continue;
    let todos = true;
    const cache = new Map([[os.id, os]]);
    for (const o of origens) {
      let od = cache.get(o.os_id);
      if (!od) {
        const row = await env.DB.prepare("SELECT dados FROM ordens_servico WHERE id = ?").bind(o.os_id).first();
        od = row ? JSON.parse(row.dados) : null;
        cache.set(o.os_id, od);
      }
      const it = od && (od.itens || [])[o.idx];
      if (!it || !cmpChegou(it.st)) { todos = false; break; }
    }
    if (todos) {
      const us = await env.DB.prepare("SELECT nome FROM usuarios WHERE login = ?").bind(email).first();
      await cmpEntregar(env, p, { login: email, nome: us ? us.nome : email }, "estoque");
    }
  }
}

// ===== Mão de obra (Cadastros) e Tabela de preços (Comercial) · v21 =====
/* Análise de lucro do orçamento: alíquotas padrão de imposto (produto e serviço) e comissão.
 * Ver: quem pode ver custos (administrador ou cadastro de produtos). Alterar o padrão: administrador. */
var ANALISE_PADRAO = { imp_produto: 0, imp_servico: 0, comissao: 0 };
async function analiseConfigRota(request, env, u) {
  if (!verFinanceiro(u)) return json({ erro: "Sem permissão para ver a análise financeira. Peça ao administrador para marcar \"Vê análise financeira\" em Orçamentos no seu usuário." }, 403);
  const n = (v) => Math.min(100, Math.max(0, Math.round((Number(String(v).replace(",", ".")) || 0) * 100) / 100));
  if (request.method === "PUT") {
    if (!ehAdmin(u)) return json({ erro: "Só o administrador altera o padrão." }, 403);
    let d; try { d = await lerJson(request, 2e3); } catch { return json({ erro: "Dados inválidos" }, 400); }
    const v = { imp_produto: n(d.imp_produto), imp_servico: n(d.imp_servico), comissao: n(d.comissao) };
    await env.DB.prepare("INSERT INTO crm_config (chave, valor) VALUES ('analise_lucro', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify(v)).run();
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "orcamentos", "analise_lucro", null, "Padrão da análise de lucro: produto " + v.imp_produto + "%, serviço " + v.imp_servico + "%, comissão " + v.comissao + "%").run();
    return json({ ok: true, config: v, podeAlterar: true });
  }
  let v = Object.assign({}, ANALISE_PADRAO);
  try { const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'analise_lucro'").first(); if (r) { const x = JSON.parse(r.valor); v = { imp_produto: n(x.imp_produto), imp_servico: n(x.imp_servico), comissao: n(x.comissao) }; } } catch (e) {}
  return json({ config: v, podeAlterar: ehAdmin(u) });
}
/* ===== Análise financeira da OS finalizada (o que foi cobrado × o que custou de verdade) =====
 * Produto: venda = itens do orçamento (com desconto do item e a parte do desconto geral) + material adicional do fechamento;
 *          custo = última compra do produto, senão custo médio do cadastro.
 * Mão de obra: venda = valor fechado na finalização (sem fechamento: o previsto no orçamento);
 *          custo = tempo real no cliente × custo/hora do cadastro de Mão de obra (técnicos marcados + auxiliar).
 * Impostos: % de produto e % de serviço do padrão da análise. Comissão: a da venda no CRM; venda sem CRM usa o % padrão. */
async function finAnaliseConfig(env) {
  const n = (v) => Math.min(100, Math.max(0, Number(v) || 0));
  let v = Object.assign({}, ANALISE_PADRAO);
  try { const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'analise_lucro'").first(); if (r) { const x = JSON.parse(r.valor); v = { imp_produto: n(x.imp_produto), imp_servico: n(x.imp_servico), comissao: n(x.comissao) }; } } catch (e) { /* padrão */ }
  return v;
}
function finR2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
function finNorm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
/* custo por hora de técnico e de auxiliar: os campos "Custo por hora" da tela de Mão de obra;
 * sem eles, cai nos itens do cadastro (hora; senão meio dia ÷ 4; senão dia ÷ 8) */
function finCustoHora(mo, fixo) {
  const out = { tec: null, aux: null, tecTxt: "", auxTxt: "" };
  for (const papel of ["tec", "aux"]) {
    if (fixo && fixo[papel] > 0) { out[papel] = finR2(fixo[papel]); out[papel + "Txt"] = "custo por hora do " + (papel === "tec" ? "técnico" : "auxiliar") + " (cadastro de Mão de obra)"; continue; }
    const lista = mo.filter((x) => (/aux/.test(finNorm(x.categoria + " " + x.descricao)) ? "aux" : "tec") === papel && Number(x.custo) > 0);
    const achar = (f) => lista.find((x) => f(finNorm(x.unidade)));
    const h = achar((u) => u === "hora" || u === "h"), m = achar((u) => u.indexOf("meio") >= 0), d = achar((u) => u === "dia");
    const it = h ? [h, 1] : m ? [m, 4] : d ? [d, 8] : null;
    if (it) { out[papel] = finR2(Number(it[0].custo) / it[1]); out[papel + "Txt"] = String(it[0].descricao || "") + (it[1] > 1 ? " ÷ " + it[1] + " h" : ""); }
  }
  return out;
}
async function finCalcular(env, rows) {
  const cfg = await finAnaliseConfig(env);
  const lista = [];
  for (const r of rows) { let c; try { c = JSON.parse(r.dados || "{}"); } catch { continue; } lista.push({ r, c }); }
  // orçamentos ligados (itens com o produto do cadastro)
  const orcIds = [...new Set(lista.map((x) => x.c.orcamento && x.c.orcamento.id).filter(Boolean).map(String))];
  const orcs = new Map();
  for (let i = 0; i < orcIds.length; i += 80) {
    const parte = orcIds.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT id, num, dados FROM orcamentos WHERE id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
    for (const o of results || []) { let d = {}; try { d = JSON.parse(o.dados || "{}"); } catch { d = {}; } orcs.set(String(o.id), { num: o.num, d }); }
  }
  // linhas de produto vendidas por OS (ainda sem custo)
  const porOs = lista.map(({ r, c }) => {
    const fe = c.fech || null, itens = [];
    const orc = c.orcamento && c.orcamento.id ? orcs.get(String(c.orcamento.id)) : null;
    if (orc) {
      const todos = Array.isArray(orc.d.itens) ? orc.d.itens : [];
      let sub = 0;
      for (const i of todos) sub += (Number(i.qtd) || 0) * (Number(i.preco) || 0) * (1 - Math.min(100, Math.max(0, Number(i.desc) || 0)) / 100);
      const dg = Math.min(sub, Math.max(0, Number(orc.d.desconto) || 0)), fator = sub > 0 ? 1 - dg / sub : 1;
      for (const i of todos) {
        if (!i || i.tipo === "servico") continue;
        const q = Number(i.qtd) || 0;
        if (!(q > 0)) continue;
        const venda = q * (Number(i.preco) || 0) * (1 - Math.min(100, Math.max(0, Number(i.desc) || 0)) / 100) * fator;
        itens.push({ descricao: String(i.descricao || ""), codigo: String(i.codigo || ""), pid: Number(i.produto_id) || null, qtd: q, venda: finR2(venda), origem: "Orçamento " + (orc.num || c.orcamento.num || "") });
      }
    } else if (Array.isArray(c.produtosOrc) && c.produtosOrc.length) {
      const tot = c.produtosOrc.reduce((s, p) => s + (Number(p.total) || 0), 0), desc = Math.min(tot, Math.max(0, Number(c.descontoProd) || 0)), f = tot > 0 ? 1 - desc / tot : 1;
      for (const p of c.produtosOrc) { const q = Number(p.qtd) || 1; itens.push({ descricao: String(p.nome || p.descricao || ""), codigo: String(p.codigo || ""), pid: Number(p.produto_id || p.pid) || null, qtd: q, venda: finR2((Number(p.total) || 0) * f), origem: "Produtos da OS" }); }
    }
    for (const m of (fe && fe.mat) || []) {
      if (!m || !(Number(m.qtd) > 0)) continue;
      const it = (c.itens || []).find((x) => x && x.pid && finNorm(x.nome) === finNorm(m.descricao));
      itens.push({ descricao: String(m.descricao || ""), codigo: String(m.codigo || ""), pid: it ? Number(it.pid) || null : null, qtd: Number(m.qtd), venda: m.coberto ? 0 : finR2(Number(m.qtd) * (Number(m.preco) || 0)), origem: m.coberto ? "Adicional coberto (sem cobrança)" : "Adicional da OS" });
    }
    /* orçamento traz a qtd prevista; se a conferência marcou `usado`, cobra só o aplicado */
    const usadoMap = osUsadoPorNome(c);
    for (const i of itens) {
      const k = finNorm(i.descricao);
      if (!Object.prototype.hasOwnProperty.call(usadoMap, k)) continue;
      const qOld = Number(i.qtd) || 0;
      const qNew = usadoMap[k];
      if (!(qOld > 0) || qNew === qOld) { i.qtd = qNew; continue; }
      i.venda = finR2((Number(i.venda) || 0) * (qNew / qOld));
      i.qtd = qNew;
    }
    return { r, c, fe, itens: itens.filter((i) => Number(i.qtd) > 0), orc };
  });
  // produtos do cadastro: por id e, sem id, pelo código
  const cods = [...new Set(porOs.flatMap((x) => x.itens.filter((i) => !i.pid && i.codigo).map((i) => i.codigo)))];
  const porCod = new Map();
  for (let i = 0; i < cods.length; i += 80) {
    const parte = cods.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT id, codigo FROM produtos WHERE codigo IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
    for (const p of results || []) porCod.set(String(p.codigo), Number(p.id));
  }
  for (const x of porOs) for (const i of x.itens) if (!i.pid && i.codigo && porCod.has(i.codigo)) i.pid = porCod.get(i.codigo);
  const ids = [...new Set(porOs.flatMap((x) => x.itens.map((i) => i.pid).filter(Boolean)))];
  const prod = new Map(), ult = {};
  for (let i = 0; i < ids.length; i += 80) {
    const parte = ids.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT id, custo FROM produtos WHERE id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
    for (const p of results || []) prod.set(Number(p.id), Number(p.custo) || 0);
    Object.assign(ult, await cadUltimasCompras(env, parte));
  }
  // mão de obra: custo por hora
  let mo = [];
  try { mo = (await env.DB.prepare("SELECT descricao, categoria, unidade, custo FROM mao_obra WHERE situacao = 'Ativo'").all()).results || []; } catch (e) { mo = []; }
  const ch = finCustoHora(mo, await moCustoHoraLer(env));
  // comissão: a venda do CRM ligada à OS (a OS principal da venda leva a comissão inteira)
  const opIds = [...new Set(porOs.map((x) => x.c.crm && x.c.crm.id).filter(Boolean).map(String))];
  const ops = new Map();
  for (let i = 0; i < opIds.length; i += 80) {
    const parte = opIds.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT id, cod, dados FROM crm_oportunidades WHERE id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
    for (const o of results || []) { try { ops.set(String(o.id), { cod: o.cod, d: JSON.parse(o.dados || "{}") }); } catch (e) {} }
  }
  return { config: cfg, custoHora: ch, os: porOs.map(({ r, c, fe, itens, orc }) => {
    const avisos = [];
    // OS bonificada no passo 8: nada é cobrado do cliente (venda zero, sem imposto nem comissão), só o custo
    const bonif = osBonificada(c);
    if (bonif) { for (const i of itens) i.venda = 0; avisos.push("OS bonificada (sem cobrança): motivo \"" + String(c.bonif.motivo || "") + "\", aprovada por " + (c.bonif.aprov || []).map((a) => a.nome).join(" e ") + "."); }
    // produtos
    let pVenda = 0, pCusto = 0, semCusto = 0;
    for (const i of itens) {
      const u = i.pid && ult[i.pid] && Number(ult[i.pid].preco) > 0 ? { v: Number(ult[i.pid].preco), f: "última compra" + (ult[i.pid].data ? " (" + String(ult[i.pid].data).slice(0, 10).split("-").reverse().join("/") + ")" : "") }
        : i.pid && prod.get(i.pid) > 0 ? { v: prod.get(i.pid), f: "custo médio do cadastro" } : null;
      i.custoUnit = u ? finR2(u.v) : null; i.custo = u ? finR2(u.v * i.qtd) : null; i.fonte = u ? u.f : "sem custo";
      if (!u) semCusto++;
      pVenda += i.venda; pCusto += i.custo || 0;
    }
    if (semCusto) avisos.push(semCusto + (semCusto === 1 ? " produto sem custo" : " produtos sem custo") + " (sem compra nem custo no cadastro): o custo de produto está menor que o real.");
    // mão de obra
    const minutos = relOsMin(c);
    const pessoas = fe && Array.isArray(fe.pessoas) && fe.pessoas.length ? fe.pessoas : (c.tecnico ? [c.tecnico] : []);
    const aux = (fe && fe.auxiliar) || c.auxiliar || "";
    const nTec = Math.max(1, pessoas.length);
    let moVenda, moFonte;
    if (fe && fe.valorMO != null) { moVenda = Number(fe.valorMO) || 0; moFonte = fe.cobertura && fe.cobertura.mo ? "coberta (" + (fe.cobertura.tipo || "contrato") + ") · sem cobrança" : "valor fechado na finalização"; }
    else { moVenda = (c.servicosOrc || []).reduce((s, x) => s + (Number(x && x.total) || 0), 0); moFonte = "previsto no orçamento (OS sem fechamento)"; if (!fe) avisos.push("OS finalizada sem o fechamento da mão de obra: usei o valor do orçamento."); }
    if (bonif) { moVenda = 0; moFonte = "OS bonificada · sem cobrança"; }
    const horas = minutos / 60;
    const moCustoTec = ch.tec != null ? horas * ch.tec * nTec : 0, moCustoAux = aux && ch.aux != null ? horas * ch.aux : 0;
    if (ch.tec == null) avisos.push("Sem o custo por hora do técnico (Cadastros › Mão de obra): custo da mão de obra ficou zerado.");
    else if (aux && ch.aux == null) avisos.push("Sem o custo por hora do auxiliar (Cadastros › Mão de obra): o auxiliar não entrou no custo.");
    if (!(minutos > 0)) avisos.push("Sem tempo no cliente registrado: custo da mão de obra ficou zerado.");
    const moCusto = moCustoTec + moCustoAux;
    // impostos e comissão
    const impProd = pVenda * cfg.imp_produto / 100, impServ = moVenda * cfg.imp_servico / 100;
    const receita = pVenda + moVenda;
    let comissao = 0, comFonte = "sem venda ligada";
    const op = c.crm && c.crm.id ? ops.get(String(c.crm.id)) : null;
    if (op && op.d.res && op.d.res.st === "ganho" && op.d.osInstalacao && String(op.d.osInstalacao.id || "") === String(r.id)) {
      try { const k = crmCalcComissao(op.d, op.d.comRegras || CRM_REGRAS_PADRAO_SEGURO()); comissao = (k.pessoas || []).reduce((s, p) => s + (Number(p.total) || 0), 0); comFonte = "comissão da venda " + (op.cod || "") + " no CRM"; } catch (e) { comFonte = "erro ao calcular a comissão do CRM"; }
    } else if (op) comFonte = "venda " + (op.cod || "") + " · a comissão fica na OS principal da venda";
    else if (orc) { comissao = receita * cfg.comissao / 100; comFonte = cfg.comissao + "% padrão (orçamento sem venda no CRM)"; }
    if (bonif) { comissao = 0; comFonte = "OS bonificada · sem comissão"; }
    const custo = pCusto + moCusto, imp = impProd + impServ;
    const liquido = receita - imp - comissao - custo;
    return {
      id: r.id, num: r.num, cliente: c.cliente || "", cidade: c.cidade || "", tipo: c.tipo || "pedido", sub: c.sub || "", servico: c.servico || "",
      fim: c.finDate || "", equipe: (fe && fe.equipe) || c.tecnico || "", pessoas, auxiliar: aux, minutos: Math.round(minutos),
      orcNum: orc ? String(orc.num || "") : (c.orcamento && c.orcamento.num) || c.orc || "",
      coberto: !!(fe && fe.cobertura), cobertura: fe && fe.cobertura ? fe.cobertura.tipo || "contrato" : "",
      bonificada: bonif, bonifMotivo: bonif ? String(c.bonif.motivo || "") : "",
      produtos: { venda: finR2(pVenda), custo: finR2(pCusto), semCusto, itens },
      maoObra: { venda: finR2(moVenda), custo: finR2(moCusto), fonte: moFonte, horas: Math.round(horas * 100) / 100, nTec, aux: !!aux, horaTec: ch.tec, horaAux: ch.aux, custoTec: finR2(moCustoTec), custoAux: finR2(moCustoAux) },
      impProd: finR2(impProd), impServ: finR2(impServ), impostos: finR2(imp), comissao: finR2(comissao), comFonte,
      receita: finR2(receita), custo: finR2(custo), liquido: finR2(liquido), margem: receita > 0 ? Math.round(liquido / receita * 1000) / 10 : null, avisos
    };
  }) };
}
/* GET /api/financeiro-os?id=...  → análise de uma OS finalizada
 * GET /api/financeiro-os?de=AAAA-MM-DD&ate=AAAA-MM-DD → todas as OS finalizadas no período (pela data de finalização) */
async function finOsRota(request, env, url, u) {
  if (request.method !== "GET") return json({ erro: "Método não permitido" }, 405);
  const id = String(url.searchParams.get("id") || "");
  const abaFin = ehAdmin(u) || (u.permissoes || []).indexOf("at-relfin-os") >= 0;
  if (id ? !(verFinOs(u) || abaFin) : !abaFin) return json({ erro: id ? "Sem permissão para ver o lucro da OS. Peça ao administrador para marcar \"Vê o lucro da OS\" no seu usuário (Quadro de OS)." : "Sem permissão para a aba \"Análise das OS\" do Relatório financeiro. Peça ao administrador para liberar em Usuários." }, 403);
  if (id) {
    const r = await env.DB.prepare("SELECT id, num, stage, dados FROM ordens_servico WHERE id = ?").bind(id).first();
    if (!r) return json({ erro: "OS não encontrada." }, 404);
    if (Number(r.stage) < 7) return json({ erro: "A análise financeira sai quando a OS é finalizada." }, 409);
    const x = await finCalcular(env, [r]);
    return json({ config: x.config, custoHora: x.custoHora, podeAlterar: ehAdmin(u), os: x.os[0] || null });
  }
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  const de = url.searchParams.get("de") || "", ate = url.searchParams.get("ate") || "";
  if (!dia.test(de) || !dia.test(ate) || de > ate) return json({ erro: "Período inválido." }, 400);
  const { results } = await env.DB.prepare("SELECT id, num, stage, dados FROM ordens_servico WHERE stage >= 7").all();
  const rows = (results || []).filter((r) => { try { const f = JSON.parse(r.dados || "{}").finDate || ""; return f && f >= de && f <= ate; } catch { return false; } });
  const x = await finCalcular(env, rows);
  x.os.forEach((o) => { delete o.produtos.itens; });
  x.os.sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : String(a.num).localeCompare(String(b.num))));
  return json({ de, ate, config: x.config, custoHora: x.custoHora, podeAlterar: ehAdmin(u), os: x.os });
}
var MO_PERM = "cad-maoobra";
var moPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, MO_PERM) : podeVer(u, MO_PERM));
var precosPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, "com-precos") : podeVer(u, "com-precos"));
var MO_COLS = ["codigo", "descricao", "categoria", "unidade", "preco_venda", "custo", "situacao", "obs"];
function moLimpa(d) {
  return {
    codigo: cadTxt(d.codigo, 40), descricao: cadTxt(d.descricao, 200), categoria: cadTxt(d.categoria, 60),
    unidade: (cadTxt(d.unidade, 12) || "HORA").toUpperCase(), preco_venda: cadNum(d.preco_venda), custo: cadNum(d.custo),
    situacao: d.situacao === "Inativo" ? "Inativo" : "Ativo", obs: String(d.obs || "").trim().slice(0, 1000) || null
  };
}
/* Custo por hora do técnico e do auxiliar (usado no custo da mão de obra da análise financeira da OS). */
async function moCustoHoraLer(env) {
  try {
    const r = await env.DB.prepare("SELECT valor FROM crm_config WHERE chave = 'mo_custo_hora'").first();
    if (r) { const x = JSON.parse(r.valor || "{}"); const n = (v) => (Number(v) > 0 ? finR2(v) : null); return { tec: n(x.tec), aux: n(x.aux), em: x.em || null, por: x.por || "" }; }
  } catch (e) { /* sem config */ }
  return { tec: null, aux: null, em: null, por: "" };
}
async function moCustoHoraRota(request, env, u) {
  if (request.method === "GET") {
    if (!moPode(u)) return json({ erro: "Sem permissão para esta área." }, 403);
    return json(await moCustoHoraLer(env));
  }
  if (request.method !== "PUT") return json({ erro: "Método não permitido" }, 405);
  if (!moPode(u, true)) return json({ erro: "Sem permissão para alterar a mão de obra." }, 403);
  const d = await request.json().catch(() => ({}));
  const n = (v) => { if (v === "" || v == null) return null; const x = Number(String(v).replace(",", ".")); return Number.isFinite(x) && x >= 0 ? finR2(x) : NaN; };
  const tec = n(d.tec), aux = n(d.aux);
  if (Number.isNaN(tec) || Number.isNaN(aux)) return json({ erro: "Informe um valor válido (ex.: 45,00)." }, 400);
  const v = { tec, aux, em: Date.now(), por: u.login };
  await env.DB.prepare("INSERT INTO crm_config (chave, valor) VALUES ('mo_custo_hora', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify(v)).run();
  const t = (x) => (x == null ? "vazio" : "R$ " + x.toFixed(2).replace(".", ","));
  await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(v.em, u.login, "mao_obra", "custo_hora", null, "Custo por hora: técnico " + t(tec) + ", auxiliar " + t(aux)).run();
  return json(v);
}
async function moRotas(request, env, url, u) {
  if (url.pathname === "/api/cadastros/maoobra/custo-hora") return moCustoHoraRota(request, env, u);
  const r = url.pathname.match(/^\/api\/cadastros\/maoobra(?:\/(\d+))?$/), m = request.method;
  if (!r) return json({ erro: "Não encontrado" }, 404);
  const id = r[1] ? parseInt(r[1], 10) : null;
  if (m === "GET") {
    if (!moPode(u) && !precosPode(u) && !u.permissoes.includes("com-orc") && !u.permissoes.includes("com-crm") && !u.permissoes.includes("at-os")) return json({ erro: "Sem permissão para esta área." }, 403);
    if (id) {
      const row = await env.DB.prepare("SELECT * FROM mao_obra WHERE id = ?").bind(id).first();
      return row ? json({ item: row }) : json({ erro: "Não encontrado" }, 404);
    }
    const q = cadNorm(url.searchParams.get("q") || "").slice(0, 80), sit = url.searchParams.get("situacao") || "Ativo";
    const cond = [], args = [];
    if (sit !== "todos") { cond.push("situacao = ?"); args.push(sit === "Inativo" ? "Inativo" : "Ativo"); }
    for (const t of q.split(" ").filter(Boolean).slice(0, 6)) { cond.push("busca LIKE ?"); args.push("%" + t + "%"); }
    const { results } = await env.DB.prepare("SELECT * FROM mao_obra " + (cond.length ? "WHERE " + cond.join(" AND ") : "") + " ORDER BY codigo LIMIT 500").bind(...args).all();
    return json({ total: results.length, pagina: 1, por: 500, itens: results });
  }
  if (!moPode(u, true)) return json({ erro: "Sem permissão para alterar a mão de obra." }, 403);
  if (!((m === "POST" && !id) || (m === "PUT" && id))) return json({ erro: "Não encontrado" }, 404);
  let d; try { d = await lerJson(request, 2e4); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const s = moLimpa(d), agora = Date.now();
  if (!s.descricao) return json({ erro: "Informe a descrição da mão de obra." }, 400);
  if (!s.codigo) {
    if (id) return json({ erro: "Informe o código." }, 400);
    const mx = await env.DB.prepare("SELECT MAX(CAST(substr(codigo, 4) AS INTEGER)) AS n FROM mao_obra WHERE codigo LIKE 'MO-%'").first();
    s.codigo = "MO-" + String(((mx && mx.n) || 0) + 1).padStart(4, "0");
  }
  const busca = cadNorm([s.codigo, s.descricao, s.categoria, s.unidade].join(" "));
  const vals = MO_COLS.map((c) => s[c]);
  try {
    if (!id) {
      const res = await env.DB.prepare(`INSERT INTO mao_obra (${MO_COLS.join(",")}, busca, criado_em, atualizado_em, atualizado_por) VALUES (${MO_COLS.map(() => "?").join(",")},?,?,?,?)`).bind(...vals, busca, agora, agora, u.login).run();
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "mao_obra", String(res.meta.last_row_id), s.codigo, "Mão de obra criada · " + s.descricao).run();
      return json({ item: await env.DB.prepare("SELECT * FROM mao_obra WHERE id = ?").bind(res.meta.last_row_id).first() }, 201);
    }
    const res = await env.DB.prepare(`UPDATE mao_obra SET ${MO_COLS.map((c) => c + " = ?").join(", ")}, busca = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ? AND versao = ?`).bind(...vals, busca, agora, u.login, id, parseInt(d.versao, 10) || 0).run();
    if (!res.meta.changes) return json({ erro: "Outra pessoa alterou este item. Abra de novo para ver a versão atual." }, 409);
    await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "mao_obra", String(id), s.codigo, "Mão de obra alterada · " + s.descricao).run();
    return json({ item: await env.DB.prepare("SELECT * FROM mao_obra WHERE id = ?").bind(id).first() });
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) return json({ erro: "Já existe um item com o código " + s.codigo + "." }, 409);
    throw e;
  }
}
// Tabela de preços: só o que está ativo; custo e margem só para o administrador
async function precosRotas(request, env, url, u) {
  if (url.pathname !== "/api/precos" || request.method !== "GET") return json({ erro: "Não encontrado" }, 404);
  const custo = ehAdmin(u);
  const sel = (t) => "SELECT id, codigo, descricao, categoria, unidade, preco_venda, " + (custo ? "custo, " : "") + "obs, atualizado_em FROM " + t + " WHERE situacao = 'Ativo' ORDER BY " + (t === "mao_obra" ? "codigo" : "categoria IS NULL, categoria COLLATE NOCASE, descricao COLLATE NOCASE");
  const [a, b] = await env.DB.batch([env.DB.prepare(sel("servicos")), env.DB.prepare(sel("mao_obra"))]);
  const ult = Math.max(0, ...a.results.map((x) => x.atualizado_em || 0), ...b.results.map((x) => x.atualizado_em || 0));
  return json({ servicos: a.results, maoobra: b.results, verCusto: custo, atualizado: ult || null, podeEditar: { servicos: svcPode(u, true), maoobra: moPode(u, true) } });
}

// ===== Equipes técnicas (Assistência Técnica) · v22 =====
// A equipe tem um nome, um técnico principal e 1 ou mais técnicos (usuários com perfil Técnico).
// A OS enviada para a equipe vai para o App do Técnico do principal.
var EQ_PERM = "at-equipes";
var eqPode = (u, write) => ehAdmin(u) || (write ? podeUsar(u, EQ_PERM) : podeVer(u, EQ_PERM));
function eqIds(v) {
  let l = v;
  if (typeof l === "string") { try { l = JSON.parse(l); } catch { l = []; } }
  return Array.isArray(l) ? [...new Set(l.map((x) => parseInt(x, 10)).filter((x) => x > 0))] : [];
}
async function eqCarregar(env, soAtivas) {
  const [e, t] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM equipes_tecnicas " + (soAtivas ? "WHERE ativo = 1 " : "") + "ORDER BY nome COLLATE NOCASE"),
    env.DB.prepare("SELECT id, nome, login, ativo FROM usuarios WHERE perfil = 'tecnico' ORDER BY nome COLLATE NOCASE")
  ]);
  const tec = new Map(t.results.map((x) => [x.id, x]));
  const equipes = e.results.map((r) => {
    const ids = eqIds(r.membros);
    if (!ids.includes(r.principal_id)) ids.unshift(r.principal_id);
    const membros = ids.map((id) => tec.get(id)).filter(Boolean).map((x) => ({ id: x.id, nome: x.nome, ativo: !!x.ativo, principal: x.id === r.principal_id }));
    membros.sort((a, b) => (b.principal ? 1 : 0) - (a.principal ? 1 : 0));
    const p = tec.get(r.principal_id);
    return { id: r.id, nome: r.nome, ativo: !!r.ativo, obs: r.obs || "", versao: r.versao, principal_id: r.principal_id, principal: p ? p.nome : "", principalAtivo: !!(p && p.ativo), membros, atualizado_em: r.atualizado_em, atualizado_por: r.atualizado_por };
  });
  return { equipes, tecnicos: t.results.map((x) => ({ id: x.id, nome: x.nome, login: x.login, ativo: !!x.ativo })) };
}
// Atualiza o nome de equipe mostrado no App do Técnico (cabeçalho e menu)
async function eqSincronizarUsuarios(env) {
  const { equipes, tecnicos } = await eqCarregar(env, true);
  const ops = tecnicos.map((t) => {
    const pri = equipes.filter((e) => e.principal_id === t.id).map((e) => e.nome);
    const mem = equipes.filter((e) => e.principal_id !== t.id && e.membros.some((m) => m.id === t.id)).map((e) => e.nome);
    const nome = (pri.length ? pri : mem).join(" / ").slice(0, 80) || null;
    return env.DB.prepare("UPDATE usuarios SET equipe = ? WHERE id = ?").bind(nome, t.id);
  });
  if (ops.length) await env.DB.batch(ops);
}
// Lista usada no Quadro de OS (agendar e colocar em execução): cada equipe ativa com o técnico principal ativo
async function eqParaOS(env) {
  const [{ equipes }, a, mo] = await Promise.all([
    eqCarregar(env, true),
    env.DB.prepare("SELECT id, nome FROM auxiliares WHERE ativo = 1 ORDER BY nome COLLATE NOCASE").all(),
    env.DB.prepare("SELECT id, codigo, descricao, categoria, unidade, preco_venda FROM mao_obra WHERE situacao = 'Ativo' AND preco_venda IS NOT NULL ORDER BY codigo").all()
  ]);
  const tecnicos = equipes.filter((e) => e.principalAtivo).map((e) => ({
    id: e.principal_id, nome: e.principal, equipe: e.nome, equipeId: e.id,
    outros: e.membros.filter((m) => !m.principal && m.ativo).map((m) => m.nome)
  }));
  return json({ tecnicos, auxiliares: a.results, maoobra: mo.results });
}
async function eqRotas(request, env, url, u) {
  const r = url.pathname.match(/^\/api\/equipes-tecnicas(?:\/(\d+))?$/), m = request.method;
  if (!r) return json({ erro: "Não encontrado" }, 404);
  if (!eqPode(u)) return json({ erro: "Sem permissão para as equipes técnicas." }, 403);
  const id = r[1] ? parseInt(r[1], 10) : null;
  if (m === "GET" && !id) return json(await eqCarregar(env, false));
  if (!((m === "POST" && !id) || (m === "PUT" && id))) return json({ erro: "Não encontrado" }, 404);
  let d; try { d = await lerJson(request, 1e4); } catch { return json({ erro: "Dados inválidos" }, 400); }
  const nome = String(d.nome || "").replace(/\s+/g, " ").trim();
  if (!nome || nome.length > 40) return json({ erro: "Informe o nome da equipe (até 40 caracteres)." }, 400);
  const membros = eqIds(d.membros).slice(0, 10);
  if (!membros.length) return json({ erro: "Vincule pelo menos um técnico à equipe." }, 400);
  let principal = parseInt(d.principal_id, 10);
  if (!membros.includes(principal)) principal = membros[0];
  const ordem = [principal].concat(membros.filter((y) => y !== principal));
  const { results: tec } = await env.DB.prepare(`SELECT id, nome, ativo FROM usuarios WHERE perfil = 'tecnico' AND id IN (${ordem.map(() => "?").join(",")})`).bind(...ordem).all();
  if (tec.length !== ordem.length) return json({ erro: "Só usuários com o perfil Técnico podem fazer parte da equipe." }, 400);
  const pri = tec.find((t) => t.id === principal);
  if (!pri.ativo) return json({ erro: "O técnico principal (" + pri.nome + ") está desativado em Usuários." }, 400);
  const ativo = d.ativo === false ? 0 : 1, obs = String(d.obs || "").trim().slice(0, 500) || null, agora = Date.now();
  const nomes = ordem.map((x) => tec.find((t) => t.id === x).nome).join(", ");
  try {
    let novoId = id;
    if (!id) {
      const res = await env.DB.prepare("INSERT INTO equipes_tecnicas (nome, principal_id, membros, ativo, obs, criado_em, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,?,?)").bind(nome, principal, JSON.stringify(ordem), ativo, obs, agora, agora, u.login).run();
      novoId = res.meta.last_row_id;
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "equipes", String(novoId), nome, ("Equipe criada · " + nomes).slice(0, 300)).run();
    } else {
      const antes = await env.DB.prepare("SELECT nome FROM equipes_tecnicas WHERE id = ?").bind(id).first();
      if (!antes) return json({ erro: "Equipe não encontrada." }, 404);
      const res = await env.DB.prepare("UPDATE equipes_tecnicas SET nome = ?, principal_id = ?, membros = ?, ativo = ?, obs = ?, atualizado_em = ?, atualizado_por = ?, versao = versao + 1 WHERE id = ? AND versao = ?").bind(nome, principal, JSON.stringify(ordem), ativo, obs, agora, u.login, id, parseInt(d.versao, 10) || 0).run();
      if (!res.meta.changes) return json({ erro: "Outra pessoa alterou esta equipe. Abra de novo para ver a versão atual." }, 409);
      const ren = antes.nome !== nome ? " · renomeada de " + antes.nome : "";
      await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(agora, u.login, "equipes", String(id), nome, ("Equipe alterada · " + (ativo ? "" : "desativada · ") + nomes + ren).slice(0, 300)).run();
    }
    await eqSincronizarUsuarios(env);
    const { equipes } = await eqCarregar(env, false);
    return json({ item: equipes.find((e) => e.id === novoId) }, id ? 200 : 201);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) return json({ erro: "Já existe uma equipe chamada " + nome + "." }, 409);
    throw e;
  }
}
// ===== Relatórios de OS (Assistência Técnica) · v22 =====
// OS finalizadas no período: tipo, tempo no cliente, mão de obra fechada, valor do orçamento (pedidos),
// equipe, técnicos e auxiliar. A tela agrupa por técnico, equipe, auxiliar e tipo.
var RELOS_PERM = "at-rel";
function relOsMin(c) {
  if (c.fech && c.fech.minutos > 0) return c.fech.minutos;
  const l = (c.visitas || []).slice();
  if (c.ci) l.push({ ci: c.ci, co: c.co || null, pausaMs: pausaTotalMs(c, Date.now()) });
  return Math.round(l.reduce((s, v) => s + idaMin(v), 0));
}
async function relatoriosOsRotas(request, env, url, u) {
  if (url.pathname !== "/api/relatorios/os" || request.method !== "GET") return json({ erro: "Não encontrado" }, 404);
  if (!(ehAdmin(u) || podeVer(u, RELOS_PERM))) return json({ erro: "Sem permissão para os relatórios de OS." }, 403);
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  let de = url.searchParams.get("de") || "", ate = url.searchParams.get("ate") || "";
  if (!dia.test(de) || !dia.test(ate) || de > ate) return json({ erro: "Período inválido." }, 400);
  const { results } = await env.DB.prepare("SELECT id, num, stage, dados FROM ordens_servico WHERE stage >= 6").all();
  const orcIds = new Set(), linhas = [];
  let pendentes = 0;
  for (const r of results) {
    let c; try { c = JSON.parse(r.dados); } catch { continue; }
    if (r.stage === 6) { pendentes++; continue; }
    const fim = c.finDate || "";
    if (!fim || fim < de || fim > ate) continue;
    const f = c.fech || null;
    const orc = c.tipo === "pedido" && c.orcamento && c.orcamento.id ? c.orcamento.id : null;
    if (orc) orcIds.add(orc);
    linhas.push({
      id: r.id, num: r.num, tipo: c.tipo || "pedido", sub: c.sub || "", cliente: c.cliente || "", cidade: c.cidade || "", servico: c.servico || "",
      fim, agDate: c.agDate || "", equipe: (f && f.equipe) || c.tecnico || "", pessoas: f && f.pessoas && f.pessoas.length ? f.pessoas : (c.tecnico ? [c.tecnico] : []),
      auxiliar: (f && f.auxiliar) || c.auxiliar || "", minutos: relOsMin(c), manual: !!(f && f.manual),
      valorMO: f ? Number(f.valorMO) || 0 : 0, sugestao: f && f.sugestao ? f.sugestao.valor : null, ajuste: f ? f.ajuste || null : null,
      mo: f ? (f.mo || []).map((x) => x.qtd + " × " + x.descricao).join(" + ") : "",
      valorAux: f ? Math.round((f.mo || []).filter((x) => /aux/i.test(String(x.categoria || "") + " " + String(x.descricao || ""))).reduce((t, x) => t + (Number(x.qtd) || 0) * (Number(x.preco) || 0), 0) * 100) / 100 : 0, fechado: !!f, fechadoPor: f ? f.por || "" : "",
      orcId: orc, orcNum: orc ? (c.orcamento.num || c.orc || "") : (c.orc || ""), valorOrc: 0, mensal: 0, nItens: (c.itens || []).length,
      coberto: !!(f && f.cobertura && (!f.cobertura.tipo || f.cobertura.tipo === "preventiva")), valorMORef: f && f.cobertura ? Number(f.cobertura.valorMORef) || 0 : 0, valorMatRef: f && f.cobertura ? Number(f.cobertura.valorMatRef) || 0 : 0,
      prevId: (c.preventiva && c.preventiva.id) || (f && f.cobertura && f.cobertura.preventivaId) || null, prevAlvo: c.preventiva && c.preventiva.alvo ? c.preventiva.alvo.rot : "",
      valorMat: f ? Number(f.valorMat) || 0 : 0,
      vinc: c.vinculo ? { origemNum: c.vinculo.origemNum || "", origemTec: c.vinculo.origemTec || "", origemEquipe: c.vinculo.origemEquipe || "", diasDesde: c.vinculo.diasDesde == null ? null : Number(c.vinculo.diasDesde), dentroPrazo: c.vinculo.dentroPrazo !== false, problema: c.vinculo.problema || "" } : null,
      vincRes: f && f.vinculo ? { confirmado: !!f.vinculo.confirmado, causa: f.vinculo.causa || "", causaTxt: f.vinculo.causaTxt || "", constatacao: f.vinculo.constatacao || "" } : null
    });
  }
  // Contratos de manutenção preventiva (mensalidade da Omie), para comparar com o tempo gasto
  let preventivas = [];
  try {
    const { results: pv } = await env.DB.prepare("SELECT p.id, p.cliente, p.freq, p.ativo, c.numero, c.valor_mensal FROM preventivas p LEFT JOIN omie_contratos c ON c.id = p.omie_contrato_id ORDER BY p.cliente").all();
    preventivas = pv.map((p) => ({ id: Number(p.id), cliente: p.cliente || "", freq: p.freq || "", ativo: !!p.ativo, omie: p.numero || "", mensal: p.valor_mensal == null ? null : Number(p.valor_mensal) }));
  } catch (e) { preventivas = []; }
  if (orcIds.size) {
    const ids = [...orcIds];
    for (let i = 0; i < ids.length; i += 80) {
      const parte = ids.slice(i, i + 80);
      const { results: os } = await env.DB.prepare(`SELECT id, total, mensal, dados FROM orcamentos WHERE id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
      const m = new Map(os.map((o) => [o.id, o]));
      for (const l of linhas) if (l.orcId && m.has(l.orcId)) {
        const o = m.get(l.orcId); let it = []; try { it = JSON.parse(o.dados).itens || []; } catch (e) {}
        const tot = Number(o.total) || 0, sub = it.reduce((s, x) => s + (Number(x.total) || 0), 0), f = sub > 0 ? tot / sub : 1;
        const sv = it.filter((x) => x.tipo === "servico").reduce((s, x) => s + (Number(x.total) || 0), 0);
        l.valorOrc = Math.round((sub - sv) * f * 100) / 100; l.valorOrcSvc = Math.round(sv * f * 100) / 100; l.mensal = Number(o.mensal) || 0;
      }
    }
  }
  linhas.sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : String(a.num).localeCompare(String(b.num))));
  return json({ de, ate, os: linhas, pendentes, preventivas });
}

// emb:estatico
function servirEstatico(request) {
  return servirArquivo(new URL(request.url).pathname);
}

// v23 · serviços (mão de obra) do orçamento guardados na OS para o fechamento
function orcServicos(d) {
  // o desconto geral do orçamento é repartido na proporção de cada linha: os serviços levam a parte deles
  const itens = d && Array.isArray(d.itens) ? d.itens : [];
  const allSub = itens.reduce((s, i) => s + (i ? +i.total || 0 : 0), 0);
  const desc = Math.min(allSub, Math.max(0, +(d && d.desconto) || 0));
  const f = allSub > 0 && desc > 0 ? 1 - desc / allSub : 1;
  return itens.filter((i) => i && i.tipo === "servico").map((i) => {
    const total = f < 1 ? Math.round((+i.total || 0) * f * 100) / 100 : i.total;
    return { mo_id: i.mo_id, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade, qtd: i.qtd, preco: f < 1 ? Math.round((+i.preco || 0) * f * 100) / 100 : i.preco, desc: i.desc || 0, total, descGeral: f < 1 ? Math.round((1 - f) * 10000) / 100 : 0 };
  });
}
function orcProdutos(d) {
  const itens = d && Array.isArray(d.itens) ? d.itens : [];
  let prodSub = 0, allSub = 0;
  const lista = [];
  for (const i of itens) {
    if (!i) continue;
    const linha = +i.total || 0;
    allSub += linha;
    if (i.tipo === "servico") continue;
    prodSub += linha;
    const qtd = +i.qtd || 1;
    lista.push({ nome: (String(i.descricao || "") + (i.obs ? " (" + i.obs + ")" : "")).slice(0, 120), qtd, preco: Math.round((linha / qtd) * 100) / 100, total: linha });
  }
  const desc = Math.min(allSub, Math.max(0, +(d && d.desconto) || 0));
  return { itens: lista, desconto: allSub > 0 ? Math.round(desc * (prodSub / allSub) * 100) / 100 : 0 };
}
// src/worker.js
var PUBLICOS = /* @__PURE__ */ new Set(["/login", "/login.html", "/img/logo-ancora.png", "/favicon.ico", "/api/login", "/api/health"]);
var REGRAS = [
  [/^\/api\/config\//, ["config", "cfg-integracoes", "cfg-banco"]],
  [/^\/(telas\/config|configuracoes)(\/|\.html|$)/, ["config", "cfg-integracoes", "cfg-banco"]],
  [/^\/api\/estoque\//, ["op-estoque", "op-est-emp", "op-est-tec", "op-est-mov", "op-est-sep", "op-est-conf", "at-os", "at-agenda"]],
  [/^\/(telas\/estoque|operacoes\/estoque)(\/|\.html|$)/, ["op-est-emp", "op-est-tec", "op-est-mov"]],
  [/^\/(api\/os|telas\/os|assistencia\/os|assistencia\/agenda|assistencia\/historico|assistencia\/checklists|api\/checklists|api\/geo)(\/|\.html|$)/, ["at-os", "at-agenda"]],
  [/^\/(api\/tickets|telas\/tickets|tickets)(\/|\.html|$)/, ["tickets"]],
  [/^\/(painel|views\/painel)(\/|\.html|$)/, ["painel"]],
  [/^\/(usuarios|api\/usuarios|api\/auxiliares)(\/|\.html|$)/, ["usuarios"]],
  [/^\/api\/equipes$/, ["at-os", "at-agenda", "usuarios", "at-equipes"]],
  [/^\/(api\/equipes-tecnicas|telas\/equipes|assistencia\/equipes)(\/|\.html|$)/, ["at-equipes"]],
  [/^\/(api\/relatorios\/os|telas\/relatorios-os|assistencia\/relatorios)(\/|\.html|$)/, ["at-rel"]],
  [/^\/api\/fotos\//, ["at-os", "at-agenda"]],
  [/^\/(voip|api\/voip\/admin|api\/voip\/softphone)(\/|\.html|$)/, ["voip"]],
  [/^\/(telas\/crm|api\/crm)(\/|\.html|$)/, ["com-crm", "com-crm-rel", "com-comissoes"]],
  [/^\/(telas\/compras|api\/compras)(\/|\.html|$)/, ["op-compras"]],
  [/^\/telas\/cadastros(\/|\.html|$)/, ["cad-parceiros", "cad-produtos", "cad-servicos", "cad-maoobra"]],
  [/^\/(telas\/precos|api\/precos)(\/|\.html|$)/, ["com-precos"]],
  [/^\/(telas\/postos|api\/postos)(\/|\.html|$)/, ["com-postos"]],
  [/^\/(orcamento\/ver|api\/orcamento-ver)\//, ["com-orc", "com-crm", "com-crm-rel", "at-os", "at-agenda", "op-compras", "op-estoque", "op-est-sep", "op-est-conf", "op-est-tec"]],
  [/^\/(telas\/orcamentos|api\/orcamentos|api\/levantamentos)(\/|\.html|$)/, ["com-orc"]],
  [/^\/(telas\/leads|api\/leads)(\/|\.html|$)/, ["com-leads"]]
];
var TECNICO_LIVRE = /^\/(app(\.html)?|app-sw\.js|tecnico\/.*|img\/.*|api\/eu(\/senha)?|api\/tecnico\/.*)$/;
function podeAcessar(u, caminho, metodo) {
  const write = metodo && !/^(GET|HEAD|OPTIONS)$/i.test(metodo);
  // Compras "Só solicitação": pode criar/cancelar as próprias solicitações (o resto é barrado em cmpRotas).
  if (write && soProprio(u, "op-compras") && /^\/api\/compras\/solicitacoes(\/[A-Za-z0-9_-]+)?$/.test(caminho)) return true;
  for (const [re, itens] of REGRAS) {
    if (!re.test(caminho)) continue;
    if (write) return podeUsarAlgum(u, itens);
    return itens.some((i) => podeVer(u, i));
  }
  return true;
}
async function painelDados(env) {
  const agora = Date.now();
  const BR = 3 * 3600e3;
  const hojeBR = new Date(agora - BR);
  const hoje = hojeBR.toISOString().slice(0, 10);
  const y = hojeBR.getUTCFullYear(), m = hojeBR.getUTCMonth();
  const iniMes = Date.UTC(y, m, 1) + BR;
  const dow = (hojeBR.getUTCDay() + 6) % 7;
  const iniSem = Date.UTC(y, m, hojeBR.getUTCDate() - dow) + BR;
  const mesStr = hoje.slice(0, 7);
  const semStr = new Date(iniSem - BR).toISOString().slice(0, 10);
  const js = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };
  const all = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results || [];
  const [osR, tkR, eqR, pcR, orcR, ltR, setR, movR, docR, prodR] = await Promise.all([
    all("SELECT id, num, stage, dados, criado_em, atualizado_em FROM ordens_servico WHERE stage < 7 OR atualizado_em > ?", agora - 70 * 864e5),
    all("SELECT id, num, status, setores, dados, criado_em, atualizado_em FROM tickets WHERE status NOT IN ('resolvido','os') OR criado_em > ?", Math.min(iniMes, iniSem)),
    all("SELECT id, nome, principal_id FROM equipes_tecnicas WHERE ativo = 1 ORDER BY nome"),
    all("SELECT num, status, prev, dados FROM compras_pedidos WHERE status = 'aguardando'"),
    all("SELECT num, status, total, mensal, cliente FROM orcamentos WHERE excluido = 0 AND criado_em >= ?", iniMes),
    all("SELECT id, num, cliente, os_num FROM levantamentos WHERE status = 'pendente' ORDER BY seq"),
    all("SELECT id, nome_curto FROM setores WHERE ativo = 1 AND recebe_tickets = 1 ORDER BY nome"),
    all("SELECT de, para, SUM(qtd) q FROM estoque_mov WHERE de LIKE 'eq:%' OR para LIKE 'eq:%' GROUP BY de, para"),
    all("SELECT num, tipo, equipe_id FROM estoque_docs WHERE status = 'pendente'"),
    all("SELECT COUNT(*) n, SUM(CASE WHEN estoque > 0 THEN 1 ELSE 0 END) comsaldo FROM produtos WHERE situacao = 'Ativo'")
  ]);
  const os = osR.map((r) => Object.assign(js(r.dados, {}), { _id: r.id, num: r.num, stage: r.stage, _cri: r.criado_em, _upd: r.atualizado_em }));
  const ativas = os.filter((o) => o.stage < 7);
  const tipoN = { pedido: 0, manut: 0, monit: 0, visita: 0 };
  ativas.forEach((o) => { if (tipoN[o.tipo] != null) tipoN[o.tipo]++; });
  const etapas = [0, 0, 0, 0, 0, 0, 0, 0], parado = [0, 0, 0, 0, 0, 0, 0, 0];
  ativas.forEach((o) => { if (o.stage >= 0 && o.stage < 7) { etapas[o.stage]++; if (agora - o._upd > 2 * 864e5) parado[o.stage]++; } });
  const finSem = os.filter((o) => o.stage === 7 && (o.finDate || "") >= semStr);
  etapas[7] = finSem.length;
  const finMes = os.filter((o) => o.stage === 7 && (o.finDate || "").slice(0, 7) === mesStr);
  const media = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const tPedido = media(os.filter((o) => o.tipo === "pedido" && o.co && o._cri).map((o) => (o.co - o._cri) / 864e5).filter((x) => x >= 0));
  const tManut = media(os.filter((o) => o.tipo === "manut" && o.ci && o._cri).map((o) => (o.ci - o._cri) / 864e5).filter((x) => x >= 0));
  const noLocal = { pedido: [], manut: [], monit: [], visita: [] };
  os.forEach((o) => {
    if (!noLocal[o.tipo]) return;
    const quando = o.co || (o.fech && o.fech.quando);
    if (!quando || quando < iniMes) return;
    let min = o.fech && o.fech.minCheck != null ? o.fech.minCheck : null;
    if (min == null && o.ci && o.co) min = Math.round(idaMin({ ci: o.ci, co: o.co, pausaMs: o.pausaMs }));
    if (min != null && min >= 0) noLocal[o.tipo].push(min);
  });
  const tempoLocal = {};
  Object.keys(noLocal).forEach((k) => { tempoLocal[k] = { min: media(noLocal[k]), n: noLocal[k].length }; });

  // Equipes hoje
  const equipes = eqR.map((e) => {
    const minhas = ativas.filter((o) => o.tecnicoId === e.principal_id || o.tecnico === e.nome);
    const exec = minhas.filter((o) => o.stage === 5);
    const local = exec.find((o) => o.ci && !o.co);
    const atual = local || exec[0] || null;
    const prox = minhas.filter((o) => o.stage === 4 && o.agDate && o.agDate >= hoje && (!atual || o.num !== atual.num))
      .sort((a, b) => (a.agDate + (a.hora || "")).localeCompare(b.agDate + (b.hora || "")))[0] || null;
    const st = local ? "local" : atual ? "execucao" : minhas.some((o) => o.stage === 4 && o.agDate === hoje) ? "agendada" : "livre";
    const r = (o) => o ? { num: o.num, cliente: o.cliente || "", cidade: o.cidade || "", agDate: o.agDate || null, periodo: o.periodo || null, hora: o.hora || null, ci: o.ci || null } : null;
    return { nome: e.nome, status: st, atual: r(atual), proxima: r(prox), hoje: minhas.filter((o) => o.agDate === hoje && o.stage >= 4).length };
  });

  // Tickets
  const abertos = tkR.filter((t) => ["aberto", "andamento", "encaminhado", "teste"].includes(t.status)).map((t) => Object.assign(js(t.dados, {}), { _id: t.id, _st: t.status, _set: js(t.setores, []), _cri: t.criado_em }));
  const mais24 = abertos.filter((t) => agora - t._cri > 864e5).length;
  const urg = abertos.filter((t) => t.prio === "Urgente").length;
  const porSetor = setR.map((s) => ({ id: s.id, nome: s.nome_curto, n: abertos.filter((t) => t._set.includes(s.id)).length }));
  const tkSem = tkR.filter((t) => t.criado_em >= iniSem).map((t) => js(t.dados, {}));
  const prim = tkSem.map((t) => {
    const tl = (t.tl || []).filter((x) => x.tipo !== "abertura");
    if (!tl.length || !t.criado) return null;
    return (Date.parse(tl[0].t) - Date.parse(t.criado)) / 6e4;
  }).filter((x) => x != null && x >= 0);
  const tkMes = tkR.filter((t) => t.criado_em >= iniMes);
  const viraramOS = tkMes.filter((t) => t.status === "os").length;

  // Compras
  const atrasados = pcR.filter((p) => p.prev && p.prev < hoje).map((p) => { const d = js(p.dados, {}); return { num: p.num, prev: p.prev, fornecedor: d.fornecedor || "", destinos: [...new Set((d.itens || []).flatMap((i) => (i.destinos || []).map((x) => x.num)))].slice(0, 3) }; });

  // Orçamentos do mês
  const orc = { salvos: orcR.length, enviados: orcR.filter((o) => o.status !== "salvo").length, aprovados: orcR.filter((o) => o.status === "aprovado").length, recusados: orcR.filter((o) => o.status === "recusado").length };
  orc.valorAprovado = orcR.filter((o) => o.status === "aprovado").reduce((s, o) => s + (o.total || 0), 0);
  orc.mensalAprovado = orcR.filter((o) => o.status === "aprovado").reduce((s, o) => s + (o.mensal || 0), 0);

  // Estoque
  const saldoEq = {};
  movR.forEach((r) => {
    if (r.para.startsWith("eq:")) saldoEq[r.para] = (saldoEq[r.para] || 0) + r.q;
    if (r.de.startsWith("eq:")) saldoEq[r.de] = (saldoEq[r.de] || 0) - r.q;
  });
  const comEquipes = Object.values(saldoEq).reduce((s, x) => s + Math.max(0, x), 0);
  let aComprar = 0;
  ativas.forEach((o) => (o.itens || []).forEach((i) => { if (i.st === "comprar") aComprar++; }));
  const confPend = ativas.filter((o) => o.confPend).length;

  // Contas monitoradas × contratos Omie: conta que saiu do Moni com contrato ativo, ou contrato que saiu da Omie com conta ativa.
  const moniAl = await all(`SELECT m.empresa, coalesce(e.nome, 'Empresa ' || m.empresa) emp, coalesce(m.segundo_codigo, m.codigo::text) conta, m.nome,
      m.cancelado, (m.excluido_em IS NOT NULL) m_exc, c.numero, c.situacao, (c.excluido_em IS NOT NULL) c_exc
    FROM sgo.moni_conta_vinculos v
    JOIN public.moni_contas m ON m.empresa = v.empresa AND m.codigo = v.conta
    JOIN public.omie_contratos c ON c.id = v.omie_contrato_id
    LEFT JOIN sgo.moni_empresas e ON e.codigo = m.empresa
    WHERE v.fim IS NULL AND (
      ((m.cancelado OR m.excluido_em IS NOT NULL) AND c.situacao = '10' AND c.excluido_em IS NULL)
      OR (NOT m.cancelado AND m.excluido_em IS NULL AND (c.situacao <> '10' OR c.excluido_em IS NOT NULL)))
    ORDER BY m.empresa, conta`).catch(() => []);

  // Precisa de atenção
  const att = [];
  const SITC = { "00": "em elaboração", "90": "suspenso", "99": "cancelado" };
  moniAl.forEach((r) => {
    const contaAtiva = !r.cancelado && !r.m_exc;
    const t = contaAtiva
      ? "Contrato " + (r.c_exc ? "excluído" : SITC[String(r.situacao).padStart(2, "0")] || "inativo") + " na Omie com conta ativa no Moni · conta " + r.conta
      : "Conta " + (r.m_exc ? "excluída" : "cancelada") + " no Moni com contrato ativo na Omie · conta " + r.conta;
    att.push({ cor: "red", t, s: r.emp + " · " + (r.nome || "") + (r.numero ? " · contrato " + r.numero : ""), link: "/faturamento/contratos" });
  });
  atrasados.forEach((p) => att.push({ cor: "red", t: "Pedido de compra atrasado · " + p.num, s: "Compras · previsto " + p.prev.split("-").reverse().slice(0, 2).join("/") + " · " + p.fornecedor + (p.destinos.length ? " · " + p.destinos.join(", ") : ""), link: "/operacoes/compras?tab=peds&ped=" + encodeURIComponent(p.num) }));
  abertos.filter((t) => t.prio === "Urgente" && t._st === "aberto").forEach((t) => att.push({ cor: "red", t: "Ticket urgente sem atendimento · " + t.num, s: (t.cli || "") + " · há " + Math.max(1, Math.round((agora - t._cri) / 36e5)) + " h", link: "/tickets?ticket=" + encodeURIComponent(t._id) }));
  abertos.filter((t) => t.prio !== "Urgente" && t._st === "aberto" && agora - t._cri > 864e5).forEach((t) => att.push({ cor: "yel", t: "Ticket sem atendimento há mais de 24 h · " + t.num, s: (t.cli || "") + " · " + (t.desc || "").slice(0, 60), link: "/tickets?ticket=" + encodeURIComponent(t._id) }));
  const pstLib = await all("SELECT id, num, cliente, margem, lib_pedido_por FROM postos_orcamentos WHERE NOT excluido AND lib_status = 'pendente' ORDER BY id").catch(() => []);
  pstLib.forEach((r) => att.push({ cor: "yel", t: "Margem aguardando liberação · Orçamento Posto " + r.num, s: (r.cliente || "") + " · margem de " + String(Number(r.margem)).replace(".", ",") + "% · pedido por " + (r.lib_pedido_por || ""), link: "/comercial/postos?orc=" + r.id }));
  ativas.filter((o) => o.pending).forEach((o) => att.push({ cor: "yel", t: "Retorno aguardando aprovação · OS " + o.num, s: (o.cliente || "") + " · Administrador", link: "/assistencia/os?os=" + encodeURIComponent(o._id) }));
  ativas.filter((o) => o.confPend).forEach((o) => att.push({ cor: "yel", t: "Conferência aguardando aceite · OS " + o.num, s: (o.tecnico || "") + " · app do técnico", link: "/assistencia/os?os=" + encodeURIComponent(o._id) }));
  ativas.filter((o) => o.stage < 7 && agora - o._upd > 2 * 864e5).forEach((o) => att.push({ cor: "yel", t: "OS parada há " + Math.floor((agora - o._upd) / 864e5) + " dias · OS " + o.num, s: (o.cliente || "") + " · etapa " + (o.stage + 1), link: "/assistencia/os?os=" + encodeURIComponent(o._id) }));
  ltR.forEach((l) => att.push({ cor: "blue", t: "Levantamento técnico para orçar · L.T. " + l.num, s: (l.cliente || "") + (l.os_num ? " · OS " + l.os_num : ""), link: "/comercial/orcamentos?lt=" + encodeURIComponent(l.id) }));
  docR.forEach((d) => att.push({ cor: "blue", t: (d.tipo === "retirada" ? "Retirada" : "Devolução") + " aguardando confirmação · " + d.num, s: "Estoque dos técnicos", link: "/operacoes/estoque/tecnicos" }));

  return {
    gerado: agora,
    tickets: { abertos: abertos.length, mais24, urgentes: urg, porSetor, primeiroMin: media(prim), viraramOS, mes: tkMes.length },
    os: { andamento: ativas.length, tipos: tipoN, etapas, parado, finMes: finMes.length, finMesExtras: finMes.filter((o) => (o.itens || []).some((i) => i.st === "extra")).length, tPedidoDias: tPedido, tManutDias: tManut, tempoLocal },
    equipes,
    compras: { atrasadas: atrasados.length, aguardando: pcR.length },
    orcamentos: orc,
    levantamentos: ltR.length,
    estoque: { produtos: prodR[0] ? prodR[0].n : 0, comSaldo: prodR[0] ? prodR[0].comsaldo || 0 : 0, paraSeparar: etapas[1], aComprar, comEquipes, confPend, docsPend: docR.length },
    /* a lista inteira (o Painel mostra 10 e abre o resto em "Ver todos"); g = tipo do item, para filtrar */
    atencao: att.slice(0, 1000).map((a) => Object.assign({}, a, { g: String(a.t || "").split(" · ")[0].replace(/ há \d+ dias?$/, "").trim() })),
    atencaoTotal: att.length
  };
}
async function menu(env, permitidos) {
  if (!MENU_FIN_OK) { try { await garantirMenuFinalizadas(env); MENU_FIN_OK = true; } catch (e) { /* tenta de novo na próxima carga */ } }
  if (!MENU_HIST_OK) { try { await garantirMenuHistorico(env); } catch (e) { /* tenta de novo na próxima carga */ } }
  if (!MENU_RELFIN_OK) { try { await garantirMenuRelFin(env); MENU_RELFIN_OK = true; } catch (e) { /* tenta de novo na próxima carga */ } }
  const { results } = await env.DB.prepare(
    `SELECT id, grupo, titulo, ordem, destino, url, pai
       FROM menu_itens
      WHERE ativo = 1
      ORDER BY ordem`
  ).all();
  const arvore = [];
  const grupos = /* @__PURE__ */ new Map();
  const porId = /* @__PURE__ */ new Map();
  const filhos = [];
  for (const item of results) {
    if (item.id === "com-postos-desc" || item.id === "com-postos-par") continue; // só permissão (Usuários), não é tela
    if (!permitidos.has(item.id) && !results.some((x) => x.pai === item.id && permitidos.has(x.id))) continue;
    const no = { id: item.id, titulo: item.titulo, destino: item.destino, url: item.url, filhos: [] };
    porId.set(item.id, no);
    if (item.pai) {
      filhos.push([item.pai, no]);
      continue;
    }
    if (!item.grupo) {
      arvore.push({ tipo: "item", ...no });
      continue;
    }
    let g = grupos.get(item.grupo);
    if (!g) {
      g = { tipo: "grupo", id: "g-" + item.grupo, titulo: item.grupo, itens: [] };
      grupos.set(item.grupo, g);
      arvore.push(g);
    }
    g.itens.push(no);
  }
  for (const [paiId, no] of filhos) {
    const pai = porId.get(paiId);
    if (pai) pai.filhos.push(no);
  }
  return arvore;
}
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const caminho = url.pathname;
    const cors = corsDe(request);
    corsDev = cors || {};
    if (request.method === "OPTIONS" && cors) return new Response(null, { status: 204, headers: cors });
    if (caminho === "/api/health") {
      const row = await env.DB.prepare("SELECT MAX(versao) AS versao FROM schema_migracoes").first();
      return json({ ok: true, banco: "D1", versao_schema: row ? row.versao : null });
    }
    if (caminho === "/api/leads/entrada") {
      try {
        return await leadEntrada(request, env);
      } catch (e) {
        return json({ erro: "Falha ao receber o lead." }, 500, LEAD_CORS);
      }
    }
    if (caminho.startsWith("/api/externo/")) {
      try {
        return await externoRotas(request, env, url);
      } catch (e) {
        return json({ erro: "Falha na API do SGO." }, 500);
      }
    }
    if (caminho.startsWith("/api/") && request.method !== "GET" && request.headers.get("x-sgo") !== "1") {
      return json({ erro: "Requisi\xE7\xE3o recusada" }, 403);
    }
    if (caminho === "/api/login" && request.method === "POST") return login(request, env);
    if (caminho === "/api/logout" && request.method === "POST") return logout(request, env);
    if (caminho === "/img/logo-sgo.png") {
      const obj = await env.FOTOS.get("img/logo-sgo.png");
      if (!obj) return Response.redirect(new URL("/img/logo-ancora.png", request.url).toString(), 302);
      return new Response(obj.body, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    }
    if (PUBLICOS.has(caminho)) return servirEstatico(request, env);
    if (caminho === "/app-sw.js" || /^\/tecnico\/[a-z0-9.-]+$/.test(caminho)) return servirEstatico(request, env);
    const viaM = request.method === "GET" ? caminho.match(VIA_RE) : null;
    if (viaM) {
      try {
        return await viaPublica(env, viaM);
      } catch (e) {
        return new Response("Via indispon\xEDvel no momento. Tente de novo.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
      }
    }
    const u = await usuarioDaSessao(request, env);
    if (!u) {
      if (caminho.startsWith("/api/")) return json({ erro: "Sess\xE3o expirada. Entre novamente." }, 401);
      const navegacao = (request.headers.get("accept") || "").includes("text/html");
      if (!navegacao) return new Response("N\xE3o autorizado", { status: 401 });
      const volta = caminho === "/" ? "" : "?volta=" + encodeURIComponent(caminho + url.search);
      return Response.redirect(url.origin + "/login" + volta, 302);
    }
    if (caminho === "/login" || caminho === "/login.html") return Response.redirect(url.origin + (u.perfil === "tecnico" ? "/app" : "/painel"), 302);
    if (u.perfil === "tecnico" && !TECNICO_LIVRE.test(caminho)) {
      if (caminho.startsWith("/api/")) return json({ erro: "Sem permiss\xE3o para esta \xE1rea." }, 403);
      return Response.redirect(url.origin + "/app", 302);
    }
    if (!podeAcessar(u, caminho, request.method)) {
      if (caminho.startsWith("/api/")) {
        return json({
          erro: /^(GET|HEAD)$/i.test(request.method)
            ? "Sem permiss\xE3o para esta \xE1rea."
            : "Seu acesso \xE9 s\xF3 consulta nesta \xE1rea. Pe\xE7a libera\xE7\xE3o de uso ao administrador.",
        }, 403);
      }
      if (caminho.startsWith("/telas/") || caminho.startsWith("/views/")) return new Response("Sem permiss\xE3o", { status: 403 });
    }
    if (caminho === "/api/eu") {
      const extra = u.perfil === "tecnico" ? { "set-cookie": cookieSessao(cookie(request, COOKIE), duracao(u.perfil) / 1e3) } : {};
      return json({
        id: u.id,
        login: u.login,
        nome: u.nome,
        perfil: u.perfil,
        admin: ehAdmin(u),
        setor: u.setor_id,
        setor_nome: u.setor_nome,
        setores: u.setores || [],
        equipe: u.equipe || null,
        permissoes: u.permissoes,
        permissoes_detalhe: u.permissoes_detalhe || [],
        permissoes_nivel: u.permissoes_nivel || {},
        os_transicoes: u.os_transicoes || [],
        os_papeis: papeisOsDoUsuario(u),
        abre_retrab: !!u.abre_retrab,
        bonifica_os: podeBonificar(u),
        ver_financeiro: verFinanceiro(u),
        ver_fin_os: verFinOs(u),
        ver_val_ctr: verValCtr(u),
        modo_consulta: false,
      }, 200, extra);
    }
    if (caminho === "/api/eu/senha" && request.method === "POST") return trocarSenha(request, env, u);
    if (caminho === "/api/menu") {
      try {
        return json({ menu: await menu(env, new Set(u.permissoes)) });
      } catch (e) {
        return json({ erro: "Falha ao carregar o menu" }, 500);
      }
    }
    if (caminho === "/api/painel") {
      if (!u.permissoes.includes("painel")) return json({ erro: "Sem acesso ao Painel" }, 403);
      try {
        return json(await painelDados(env));
      } catch (e) {
        return json({ erro: "Falha ao montar o Painel" }, 500);
      }
    }
    if (caminho === "/api/contadores") {
      try {
        if (!u.permissoes.includes("tickets")) return json({ tickets_abertos: null });
        const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE status IN ('aberto','andamento','encaminhado','teste')`).first();
        return json({ tickets_abertos: row ? row.n : 0 });
      } catch (e) {
        return json({ tickets_abertos: null });
      }
    }
    if (caminho.startsWith("/api/voip/")) {
      try {
        return await voipRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha no VoIP. Tente de novo." }, 500);
      }
    }
    const spm = caminho.match(/^\/softphone\/([a-z0-9.-]+)$/);
    if (spm && request.method === "GET") return voipServirArquivo(request, env, spm[1]);
    if (caminho === "/api/os-notas") {
      if (!(ehAdmin(u) || u.permissoes.includes("at-os") || u.permissoes.includes("at-agenda"))) return json({ erro: "Sem acesso." }, 403);
      try {
        return await osNotasRota(request, env, url, u, () => true);
      } catch (e) { return json({ erro: "Falha nas notas internas. Tente de novo." }, 500); }
    }
    if (caminho === "/api/geo/os" && request.method === "GET") {
      if (!(ehAdmin(u) || u.permissoes.includes("at-os") || u.permissoes.includes("at-agenda"))) return json({ erro: "Sem acesso." }, 403);
      try {
        const g = await geoDaOs(env, String(url.searchParams.get("id") || ""));
        if (g && g.erro) return json({ erro: g.erro }, g.status || 400);
        return json(g);
      } catch (e) { return json({ erro: "Não foi possível calcular a distância." }, 500); }
    }
    if (caminho === "/api/equipes") return eqParaOS(env);
    if (caminho === "/api/equipes-tecnicas" || caminho.startsWith("/api/equipes-tecnicas/")) {
      try {
        return await eqRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nas equipes técnicas. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/relatorios/os") {
      try {
        return await relatoriosOsRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha no relatório de OS. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/tecnico/estoque" || caminho.startsWith("/api/tecnico/estoque/")) {
      try {
        // gravações de estoque em fila (leituras seguem livres)
        return await (request.method === "GET" ? estoqueTecnico(request, env, url, u) : estFila(() => estoqueTecnico(request, env, url, u)));
      } catch (e) {
        return json({ erro: "Falha no estoque. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/tecnico/")) {
      try {
        return await rotaTecnico(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha no servidor. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/fotos/") && request.method === "GET") return verFoto(env, caminho);
    if (caminho.startsWith("/api/fotos/") && request.method === "PUT") {
      const fa = caminho.match(FOTO);
      if (!fa) return json({ erro: "N\xE3o encontrado" }, 404);
      try {
        return await enviarAnexoOs(request, env, u, fa[1], fa[2]);
      } catch (e) {
        return json({ erro: "Falha ao guardar o anexo. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/os/via-link") {
      try {
        return await viaCriarLink(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha ao gerar o link da via. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/config/")) {
      try {
        return await configRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nas configurações: " + (e && e.message || "erro") }, 500);
      }
    }
    if (caminho.startsWith("/api/estoque/")) {
      try {
        return await (request.method === "GET" ? estoqueRotas(request, env, url, u) : estFila(() => estoqueRotas(request, env, url, u)));
      } catch (e) {
        return json({ erro: "Falha no estoque. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/auxiliares")) {
      try {
        const r = await rotaAuxiliares(request, env, url);
        if (r) return r;
      } catch (e) {
        return json({ erro: "Falha ao salvar o auxiliar" }, 500);
      }
    }
    if (caminho.startsWith("/api/usuarios")) {
      try {
        const r = await rotaUsuarios(request, env, url, u);
        if (r) return r;
      } catch (e) {
        return json({ erro: "Falha ao salvar o usu\xE1rio" }, 500);
      }
    }
    if (caminho === "/telas/crm") return crmTela(env);
    if (caminho.startsWith("/ajuda/")) {
      const mA = caminho.match(/^\/ajuda\/(app\.js|img\/[a-z0-9-]{1,60}\.jpg|pdf\/[A-Za-z0-9._-]{1,90}\.pdf)$/);
      if (!mA) return new Response("N\u00e3o encontrado", { status: 404 });
      const objA = env.FOTOS ? await env.FOTOS.get("ajuda/" + mA[1]) : null;
      if (!objA) return new Response("N\u00e3o encontrado", { status: 404 });
      const tipoA = mA[1].endsWith(".js") ? "application/javascript; charset=utf-8" : mA[1].endsWith(".pdf") ? "application/pdf" : "image/jpeg";
      const hA = { "content-type": tipoA, "cache-control": mA[1] === "app.js" ? "no-cache" : "private, max-age=3600", "x-content-type-options": "nosniff" };
      if (mA[1].endsWith(".pdf")) hA["content-disposition"] = (url.searchParams.get("baixar") ? "attachment" : "inline") + '; filename="' + mA[1].slice(4) + '"';
      return new Response(objA.body, { headers: hA });
    }
    if (caminho.startsWith("/api/ajuda/")) {
      if (caminho === "/api/ajuda/pdfs" && request.method === "GET") {
        const oL = env.FOTOS ? await env.FOTOS.get("ajuda/pdfs.json") : null;
        let lista = null; if (oL) { try { lista = JSON.parse(await oL.text()); } catch (e) {} }
        return json({ pdfs: lista, admin: ehAdmin(u) });
      }
      if (!ehAdmin(u)) return json({ erro: "Só o administrador altera os arquivos da ajuda." }, 403);
      if (caminho === "/api/ajuda/pdfs" && request.method === "PUT") {
        let d; try { d = await lerJson(request, 1e5); } catch (e) { return json({ erro: "Dados inválidos" }, 400); }
        const lista = (Array.isArray(d.pdfs) ? d.pdfs : []).slice(0, 200).filter((p) => p && /^[A-Za-z0-9._-]{1,90}\.pdf$/.test(String(p.arq || ""))).map((p) => ({ nome: String(p.nome || p.arq).slice(0, 120), arq: String(p.arq), desc: String(p.desc || "").slice(0, 300) }));
        await env.FOTOS.put("ajuda/pdfs.json", JSON.stringify(lista), { httpMetadata: { contentType: "application/json" } });
        await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "ajuda", "pdfs", null, "Lista de manuais atualizada (" + lista.length + ")").run();
        return json({ ok: true, pdfs: lista });
      }
      const mU = caminho.match(/^\/api\/ajuda\/arquivo\/(img\/[a-z0-9-]{1,60}\.jpg|pdf\/[A-Za-z0-9._-]{1,90}\.pdf)$/);
      if (mU && request.method === "PUT") {
        const corpo = await request.arrayBuffer();
        if (!corpo.byteLength || corpo.byteLength > 25e6) return json({ erro: "Arquivo vazio ou maior que 25 MB." }, 400);
        const ini = new Uint8Array(corpo.slice(0, 4));
        const ehPdf = mU[1].endsWith(".pdf");
        if (ehPdf ? !(ini[0] === 0x25 && ini[1] === 0x50 && ini[2] === 0x44 && ini[3] === 0x46) : !(ini[0] === 0xff && ini[1] === 0xd8)) return json({ erro: "O arquivo não é um " + (ehPdf ? "PDF" : "JPG") + " válido." }, 400);
        await env.FOTOS.put("ajuda/" + mU[1], corpo, { httpMetadata: { contentType: ehPdf ? "application/pdf" : "image/jpeg" } });
        await env.DB.prepare("INSERT INTO auditoria (quando, email, colecao, doc_id, num, acao) VALUES (?,?,?,?,?,?)").bind(Date.now(), u.login, "ajuda", mU[1], null, "Arquivo da ajuda enviado (" + Math.round(corpo.byteLength / 1024) + " KB)").run();
        return json({ ok: true, arquivo: mU[1] });
      }
      if (mU && request.method === "DELETE" && mU[1].startsWith("pdf/")) {
        await env.FOTOS.delete("ajuda/" + mU[1]);
        return json({ ok: true });
      }
      return json({ erro: "Não encontrado" }, 404);
    }
    if (caminho === "/telas/compras" || caminho === "/telas/cadastros" || caminho === "/telas/postos" || caminho === "/telas/orcamentos" || caminho === "/telas/leads" || caminho === "/telas/precos" || caminho === "/telas/equipes" || caminho === "/telas/relatorios-os" || caminho === "/telas/estoque" || caminho === "/telas/config") return telaR2(env, caminho.slice(7));
    if (/^\/orcamento\/ver\/[A-Za-z0-9_-]{3,40}$/.test(caminho)) return telaR2(env, "orcamentos");
    if (caminho.startsWith("/api/orcamento-ver/") && request.method === "GET") {
      try {
        const resto = caminho.slice(19);
        if (resto.endsWith("/autorizacao")) return await orcAutorizacaoArquivo(env, resto.slice(0, -"/autorizacao".length));
        return await orcVer(env, resto);
      } catch (e) {
        return json({ erro: "Falha ao abrir o orçamento." }, 500);
      }
    }
    if (caminho === "/api/orcamentos" || caminho.startsWith("/api/orcamentos/") || caminho === "/api/levantamentos" || caminho.startsWith("/api/levantamentos/")) {
      try {
        return await orcRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nos orçamentos. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/leads" || caminho.startsWith("/api/leads/")) {
      try {
        return await leadRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nos leads. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/postos" || caminho.startsWith("/api/postos/")) {
      try {
        return await postoRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nos orçamentos de posto. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/cadastros/maoobra" || caminho.startsWith("/api/cadastros/maoobra/")) {
      try {
        return await moRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha na mão de obra. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/precos") {
      try {
        return await precosRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha na tabela de preços. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/cadastros/servicos" || caminho.startsWith("/api/cadastros/servicos/")) {
      try {
        return await svcRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nos serviços mensais. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/financeiro-os") {
      try { return await finOsRota(request, env, url, u); }
      catch (e) { return json({ erro: "Falha na análise financeira da OS. Tente de novo." }, 500); }
    }
    if (caminho === "/api/analise-lucro/config") {
      try { return await analiseConfigRota(request, env, u); }
      catch (e) { return json({ erro: "Falha ao ler a configuração da análise." }, 500); }
    }
    if (caminho.startsWith("/api/cadastros/")) {
      try {
        return await cadRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha nos cadastros. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/compras/")) {
      try {
        return await cmpRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha em Compras. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/crm/")) {
      try {
        return await crmRotas(request, env, url, u);
      } catch (e) {
        return json({ erro: "Falha no CRM. Tente de novo." }, 500);
      }
    }
    if (caminho === "/api/checklists") {
      try {
        return await rotaChecklists(request, env, u);
      } catch (e) {
        return json({ erro: "Falha nos checklists. Tente de novo." }, 500);
      }
    }
    if (caminho.startsWith("/api/")) {
      const r = await rotaDocs(request, env, url, u);
      if (r) return r;
      return json({ erro: "N\xE3o encontrado" }, 404);
    }
    return servirEstatico(request, env);
  }
};
export {
  worker_default as default
};

// Usado pela ponte de sessão com as telas do sistema base (src/sgo/server/sessao.ts)
export { usuarioDaSessao, ehAdmin };
