// Lógica original da tela (mesmas regras do SGO). Empacotada como módulo para o React.
/* eslint-disable */
// @ts-nocheck
export function montar(__EU) {
  var DCLogic = window.DCLogic,
    SGO = window.SGO;

  var EU = __EU,
    EU_ADMIN = !EU || !!EU.admin;
  function levsDaCard(e) {
    if (!e) return [];
    if (Array.isArray(e.levs) && e.levs.length)
      return e.levs
        .map(function (o, i) {
          return {
            id: (o && o.id) || "q-" + i,
            titulo: String((o && o.titulo) || "").trim(),
            itens: Array.isArray(o && o.itens) ? o.itens : [],
            obs: String((o && o.obs) || ""),
          };
        })
        .filter(function (o) {
          return o.itens.length || o.titulo || o.obs;
        });
    if (e.lev && Array.isArray(e.lev.itens) && e.lev.itens.length)
      return [{ id: "os:" + e.id, titulo: String(e.lev.titulo || "").trim(), itens: e.lev.itens, obs: String(e.lev.obs || "") }];
    return [];
  }
  function linhasDeItens(itens) {
    var rows = (itens || []).map(function (o) {
      return {
        qtd: String(parseInt(o.qtd, 10) || 1),
        nome: o.nome || "",
        obs: o.obs || "",
        codigo: o.codigo || "",
        pid: o.pid || 0,
      };
    });
    return rows.length ? rows : [{ qtd: "1", nome: "", obs: "" }];
  }
  function novoOrcId() {
    return "q-" + Math.random().toString(36).slice(2, 8);
  }
  var ADMIN = "Administrador",
    SENHA_DEMO = "1234",
    STAGES = [
      {
        name: "OS aberta \xB7 pedido aprovado",
        mover: "Assist\xEAncia",
        hint: "Or\xE7amento aprovado virou OS. Solicitar separa\xE7\xE3o ao estoque. (Manuten\xE7\xF5es n\xE3o passam aqui.)",
      },
      {
        name: "Em separa\xE7\xE3o",
        mover: "Estoque",
        hint: "Separar o que h\xE1 em estoque e listar os faltantes.",
      },
      {
        name: "Compras",
        mover: "Compras",
        hint: "Comprar faltantes e informar a previs\xE3o. Ao chegar, o Estoque d\xE1 entrada e a OS volta para a Separa\xE7\xE3o.",
      },
      {
        name: "Aguardando agendamento",
        mover: "Assist\xEAncia",
        hint: "Pedidos com material separado e manuten\xE7\xF5es novas. Agendar com o cliente.",
      },
      {
        name: "Agendado",
        mover: "Assist\xEAncia",
        hint: "Data definida. No dia, escolher a equipe t\xE9cnica e iniciar.",
      },
      {
        name: "Em execu\xE7\xE3o",
        mover: "Assist\xEAncia",
        hint: "T\xE9cnico em campo. Aguardando retorno.",
      },
      {
        name: "Executado",
        mover: "Assist\xEAncia",
        hint: "Servi\xE7o conclu\xEDdo. Conferir e enviar ao faturamento.",
      },
      {
        name: "Finalizado / Fechamento com cliente",
        mover: null,
        hint: "Ordens finalizadas aguardando o fechamento com o cliente.",
      },
    ],
    LAST = STAGES.length - 1,
    /* Depois do fechamento com o cliente a OS sai do quadro e vai para "OS finalizadas" (envio para a Omie).
       OS finalizadas antes de FECH_CLI_DESDE já contam como fechadas; fechCli === false volta para o passo 8. */
    FECH_CLI_DESDE = "2026-12-05",
    SUBTIPOS = [
      "CFTV",
      "Alarme",
      "Controle de acesso",
      "Port\xE3o / automatizador",
      "Interfonia",
      "Outros",
    ],
    MON_SUB = ["Conectar monitoramento", "Desconectar monitoramento"];
  /* Checklist · v27: mesma regra do servidor (worker.js · ckItemOk) e do app do técnico (regras.js) */
  function ckItemDaOs(it) {
    return Object.assign({}, it, { resultado: null, obs: "", valor: null, fotos: [] });
  }
  function ckAplica(it, c) {
    return !(it && it.so === "monitorado" && !(c && ((c.moni && c.moni.conta) || c.tipo === "monit")));
  }
  function ckItemOk(it, c) {
    if (!it || it.obrigatorio === false || !ckAplica(it, c)) return true;
    var tipo = it.tipo || "check",
      obs = String(it.obs || "").trim(),
      nf = Array.isArray(it.fotos) ? it.fotos.length : 0;
    if (tipo === "foto") return nf >= Math.max(1, Number(it.fotoMin) || 1);
    if (tipo === "texto" || tipo === "escolha") return String(it.valor == null ? "" : it.valor).trim() !== "";
    if (tipo === "numero") {
      var n = parseFloat(String(it.valor == null ? "" : it.valor).replace(",", "."));
      if (!isFinite(n)) return false;
      var fora = (typeof it.min === "number" && n < it.min) || (typeof it.max === "number" && n > it.max);
      return !fora || !!obs;
    }
    if (it.resultado === "ok") return true;
    if (it.resultado === "na") return !!obs;
    if (it.resultado === "nok") return !it.fotoSeNao || (!!obs && nf > 0);
    return false;
  }
  /* Retrabalho (mão de obra · 6 meses) e Garantia (equipamento · 1 ano): OS sem cobrança vinculada a uma OS finalizada */
  var VINC_NOME = { ret: "Retrabalho", gar: "Garantia" },
    VINC_PRAZO = { ret: 180, gar: 365 },
    VINC_PRAZO_TXT = { ret: "6 meses (m\xE3o de obra)", gar: "1 ano (equipamento)" };
  function vincNegado(u) {
    return !!(u && u.fech && u.fech.vinculo && u.fech.vinculo.confirmado === false);
  }
  function fimDaOs(u) {
    if (u.finDate) return u.finDate;
    if (u.fech && u.fech.quando) return isoOf(new Date(u.fech.quando));
    return "";
  }
  function tipoLabel(u) {
    if (u.tipo === "ret" || u.tipo === "gar")
      return VINC_NOME[u.tipo] + (vincNegado(u) ? " negado \xB7 cobrado" : "") + (u.sub ? " \xB7 " + u.sub : "") + (u.vinculo && u.vinculo.origemNum ? " \xB7 OS " + u.vinculo.origemNum : "");
    if (u.tipo === "prev") return "Manuten\xE7\xE3o preventiva" + (u.sub ? " \xB7 " + u.sub : "");
    return u.tipo === "manut"
      ? "Manuten\xE7\xE3o \xB7 " + u.sub
      : u.tipo === "monit"
        ? "Monitoramento \xB7 " + u.sub
        : u.tipo === "visita"
          ? "Or\xE7amento \xB7 visita t\xE9cnica"
          : "Pedido aprovado (instala\xE7\xE3o)";
  }
  function tipoShort(u) {
    if (u.tipo === "ret" || u.tipo === "gar") return VINC_NOME[u.tipo] + (vincNegado(u) ? (u.tipo === "gar" ? " negada" : " negado") : "") + (u.vinculo && u.vinculo.origemNum ? " \xB7 OS " + u.vinculo.origemNum : "");
    if (u.tipo === "prev") return "Preventiva";
    return u.tipo === "manut"
      ? "Manuten\xE7\xE3o \xB7 " + u.sub
      : u.tipo === "monit"
        ? "Monitoramento \xB7 " + u.sub.replace(" monitoramento", "")
        : u.tipo === "visita"
          ? "Or\xE7amento"
          : "Pedido";
  }
  function isDirect(u) {
    return u.tipo !== "pedido";
  }
  function equipesLista() {
    var u = ((window.SGO && SGO.equipes && SGO.equipes.tecnicos) || []).slice();
    u.sort(function (a, b) {
      return (a.km == null ? 1e9 : a.km) - (b.km == null ? 1e9 : b.km);
    });
    return u.map(function (e) {
      var dist =
        e.km == null
          ? ""
          : e.km < 1
            ? " \u00B7 a menos de 1 km"
            : " \u00B7 a " + String(e.km).replace(".", ",") + " km";
      var ha = e.ha ? " \u00B7 localiza\u00E7\u00E3o " + e.ha : "";
      return {
        id: e.id,
        nome: e.equipe || "Equipe " + e.nome.split(" ")[0],
        info:
          "Principal: " +
          e.nome +
          (e.outros && e.outros.length ? " \u00B7 com " + e.outros.join(", ") : "") +
          dist +
          ha,
      };
    });
  }
  function auxiliaresLista() {
    return ((window.SGO && SGO.equipes && SGO.equipes.auxiliares) || []).map(function (u) {
      return u.nome;
    });
  }
  function tecId(u) {
    var e = equipesLista().find(function (a) {
      return a.nome === u;
    });
    return e ? e.id : null;
  }
  function comAux(u) {
    return u.tecnico ? u.tecnico + (u.auxiliar ? " + " + u.auxiliar : "") : "";
  }
  var ROLES = ["Assist\xEAncia", "Estoque", "Compras", ADMIN],
    MESES = [
      "janeiro",
      "fevereiro",
      "mar\xE7o",
      "abril",
      "maio",
      "junho",
      "julho",
      "agosto",
      "setembro",
      "outubro",
      "novembro",
      "dezembro",
    ],
    DOWS = ["Seg", "Ter", "Qua", "Qui", "Sex", "S\xE1b", "Dom"],
    PER_SLOT = { Manhã: 8, Tarde: 13, Noite: 19 },
    H0 = 7,
    H1 = 22,
    CAL_BANDS = [
      { id: "manha", label: "Manhã", hint: "até 12h" },
      { id: "tarde", label: "Tarde", hint: "12–18h" },
      { id: "noite", label: "Noite", hint: "após 18h" },
    ],
    CAL_LIM = 6;
  function calBandOf(t) {
    if (t.periodo === "Dia inteiro" && !t.hora) return "all";
    var h = t.hora ? parseInt(t.hora, 10) : PER_SLOT[t.periodo] || 8;
    if (!(h >= 0)) h = 8;
    if (h < 12) return "manha";
    if (h < 18) return "tarde";
    return "noite";
  }
  function mondayOf(u) {
    var e = new Date(u),
      a = (e.getDay() + 6) % 7;
    return (e.setDate(e.getDate() - a), e);
  }
  function addDays(u, e) {
    var a = new Date(u);
    return (a.setDate(a.getDate() + e), a);
  }
  var ST_LABEL = {
    pendente: "A separar",
    separado: "Separado",
    comprar: "A comprar",
    comprado: "Comprado",
    recebido: "Recebido \xB7 a separar",
    campo: "Saiu p/ equipe",
    extra: "Adicional",
    aplicado: "Aplicado",
    chegou: "Chegou",
  };
  function it(u, e, a, o) {
    return { qtd: u, nome: e, st: a, prev: o || "" };
  }
  function qn(u) {
    return parseInt(u.qtd, 10) || 1;
  }
  function origemLabel(u) {
    return u.origem === "tecnico"
      ? "Adicional \xB7 estoque do t\xE9cnico" + (u.equipe ? " (" + u.equipe + ")" : "")
      : "Adicional \xB7 estoque da empresa";
  }
  function fechadaCli(c) {
    if (!c || c.stage !== LAST || c.fechCli === false) return !1;
    return !!c.fechCli || String(c.finDate || "") < FECH_CLI_DESDE;
  }
  function h(u, e, a) {
    return {
      quando: u,
      quem: EU && EU.nome && (e === ADMIN || ROLES.indexOf(e) >= 0) ? EU.nome + " (" + e + ")" : e,
      acao: a,
    };
  }
  var TODAY = new Date();
  TODAY.setHours(0, 0, 0, 0);
  function pad(u) {
    return (u < 10 ? "0" : "") + u;
  }
  function isoOf(u) {
    return u.getFullYear() + "-" + pad(u.getMonth() + 1) + "-" + pad(u.getDate());
  }
  function parseIso(u) {
    var e = u.split("-");
    return new Date(+e[0], +e[1] - 1, +e[2]);
  }
  function rel(u) {
    var e = new Date(TODAY);
    return (e.setDate(e.getDate() + u), isoOf(e));
  }
  function dm(u) {
    if (!u || typeof u !== "string") return "";
    var e = u.split("-");
    return e.length >= 3 ? e[2] + "/" + e[1] : String(u);
  }
  /* OS em teste (coluna 7.1): a OS continua na etapa Executado (6) com u.teste = {desde, ate, dias, motivo, por, quando} */
  function diasEntre(de, ate) {
    return Math.round((parseIso(ate) - parseIso(de)) / 864e5);
  }
  function moniTesteTxt(t) {
    if (!t || !t.conta) return "";
    var s = (t.setores || []).map(function (x) {
      return "setor " + x.setor + (x.descricao ? " (" + x.descricao + ")" : "");
    });
    return "Conta " + t.conta + (t.particao ? "-" + t.particao : "") + (s.length ? " \xB7 " + s.join(", ") : " \xB7 todos os setores");
  }
  function testeInfo(u) {
    var t = u && u.stage === 6 ? u.teste : null;
    if (!t || !t.ate) return null;
    var hoje = isoOf(TODAY),
      total = Math.max(1, diasEntre(t.desde || hoje, t.ate)),
      falta = diasEntre(hoje, t.ate),
      frac = Math.min(1, Math.max(0, (total - falta) / total)),
      nivel = falta < 0 ? "venc" : falta <= 2 || frac >= 0.8 ? "red" : frac >= 0.5 ? "warn" : "ok",
      label =
        falta < 0
          ? "Prazo vencido h\xE1 " + -falta + (falta === -1 ? " dia" : " dias")
          : falta === 0
            ? "Teste termina hoje"
            : "Faltam " + falta + (falta === 1 ? " dia" : " dias") + " \xB7 at\xE9 " + dm(t.ate);
    return {
      ate: t.ate,
      desde: t.desde || hoje,
      falta: falta,
      frac: frac,
      nivel: nivel,
      label: label,
      motivo: t.motivo || "",
      moniTxt: moniTesteTxt(t.moni),
      por: t.por || "",
      cor: falta < 0 ? "#8E1B14" : "hsl(" + Math.round(120 * (1 - frac)) + ",65%,38%)",
    };
  }
  function agLabel(u) {
    return u.agDate ? dm(u.agDate) + " \xB7 " + (u.hora || u.periodo) : u.agenda || "A agendar";
  }
  var SEED = [];
  function hm(u) {
    var e = new Date(u);
    return pad(e.getHours()) + ":" + pad(e.getMinutes());
  }
  // p = tempo pausado (ms) que não conta como tempo no local
  function dur(u, e, p) {
    var a = Math.max(1, Math.round((e - u - (Number(p) || 0)) / 6e4)),
      o = Math.floor(a / 60),
      r = a % 60;
    return o ? o + " h " + pad(r) + " min" : r + " min";
  }
  /* Pausa da OS (igual em src/sgo/server/worker.js): pausaMs = pausas já encerradas na ida atual,
     pausa.em = início da pausa em aberto. Só conta o que fica depois do check-in. */
  function pausaTrechoMs(c, agora) {
    if (!c || !c.pausa || !c.ci) return 0;
    var ini = Math.max(Number(c.pausa.em) || 0, Number(c.ci) || 0),
      fim = Math.min(agora, Number(c.co) || agora);
    return ini > 0 && fim > ini ? fim - ini : 0;
  }
  function pausaTotalMs(c, agora) {
    return Math.max(0, Number(c && c.pausaMs) || 0) + pausaTrechoMs(c, agora);
  }
  function pausaDurTxt(ms) {
    var a = Math.round(ms / 6e4);
    return a < 60 ? a + " min" : Math.floor(a / 60) + " h" + (a % 60 ? " " + pad(a % 60) + " min" : "");
  }
  function nowLabel() {
    var u = new Date();
    return (
      pad(u.getDate()) +
      "/" +
      pad(u.getMonth() + 1) +
      " " +
      pad(u.getHours()) +
      ":" +
      pad(u.getMinutes())
    );
  }
  function papeisDoUsuario() {
    if (EU && Array.isArray(EU.os_papeis) && EU.os_papeis.length) return EU.os_papeis.slice();
    if (EU_ADMIN) return ROLES.slice();
    var out = [],
      lista =
        EU && EU.setores && EU.setores.length
          ? EU.setores
          : EU && EU.setor
            ? [EU.setor]
            : [];
    lista.forEach(function (s) {
      var p = s === "estoque" ? "Estoque" : s === "compras" ? "Compras" : "Assist\xEAncia";
      if (out.indexOf(p) < 0) out.push(p);
    });
    if (!out.length) out.push("Assist\xEAncia");
    return out;
  }
  function roleDoUsuario() {
    var papeis = papeisDoUsuario();
    if (EU_ADMIN) return EU ? ADMIN : papeis[0] || "Assist\xEAncia";
    return papeis[0] || "Assist\xEAncia";
  }
  /** Espelha a regra do servidor: setor/papel + matriz opcional; Estoque confere 6→7 e devolve Compras→Separação na chegada. */
  function podeMoverOsCliente(de, para, papel) {
    if (papel === ADMIN) return true;
    de = +de;
    para = +para;
    if (!(de >= 0 && de <= 7 && para >= 0 && para <= 7) || de === para) return false;
    if (de === 2 && para === 1 && papel === "Estoque") return true;
    var dono = STAGES[de] && STAGES[de].mover;
    var setorOk = papel === dono;
    if (de === 6 && para === 7 && (papel === "Estoque" || papel === "Assist\xEAncia")) setorOk = true;
    if (!setorOk) return false;
    var tr = (EU && EU.os_transicoes) || [];
    if (!tr.length) return true;
    return tr.some(function (t) {
      return +t.de === de && +t.para === para;
    });
  }
  /* Acesso só "Ver": Quadro de OS segue at-os; a aba Agenda segue at-agenda. Administrador sempre usa. */
  function soConsultaOs(tab) {
    if (EU_ADMIN || !EU || !EU.permissoes_nivel) return false;
    var n = EU.permissoes_nivel[tab === "agenda" ? "at-agenda" : "at-os"];
    return n === "ver" || (!n && tab === "agenda" && EU.permissoes_nivel["at-os"] === "ver");
  }
  class Component extends DCLogic {
    soConsulta() {
      return soConsultaOs(this.state && this.state.tab);
    }
    avisoConsulta() {
      var e = this;
      if (this.__avisouConsulta && Date.now() - this.__avisouConsulta < 3000) return;
      this.__avisouConsulta = Date.now();
      setTimeout(function () {
        e.showToast("err", "Seu acesso aqui é só para ver. Peça ao administrador a liberação de uso.");
      }, 0);
    }
    // Com acesso só "Ver", nenhuma alteração de OS passa (arrastar, botões, checklist…)
    setState(p, cb) {
      if (p && this.soConsulta()) {
        var e = this;
        if (typeof p === "function") {
          var f = p;
          p = function (s, pr) {
            var r = f(s, pr);
            if (r && r.cards && r.cards !== s.cards) {
              e.avisoConsulta();
              r = Object.assign({}, r);
              delete r.cards;
            }
            return r;
          };
        } else if (p.cards && p.cards !== this.state.cards) {
          this.avisoConsulta();
          p = Object.assign({}, p);
          delete p.cards;
        }
      }
      return super.setState(p, cb);
    }
    constructor(e) {
      (super(e),
        (this.state = {
          role: roleDoUsuario(),
          q: "",
          cards: SEED,
          over: null,
          openId: null,
          openAba: "detalhes",
          toast: null,
          ret: null,
          testeM: null,
          vincM: null,
          sched: null,
          exec: null,
          tab:
            /[?&]tab=agenda/.test(location.search) || location.pathname === "/assistencia/agenda"
              ? "agenda"
              : "kanban",
          calView: "week",
          cal: isoOf(TODAY),
          eqFilter: "all",
          calQ: "",
          calSit: "all",
          calDiaLista: null,
          calBandExpand: null,
          showAllFin: !1,
          conf: null,
          addx: null,
          newOs: null,
          req: null,
          tipoF: "all",
          sitF: "all",
          levM: null,
          vdone: null,
          rep: null,
          estPend: {},
        }),
        (this.dragId = null),
        (this.toastTimer = null),
        (window.sgoTela = this));
      // Link direto (ex.: Painel › Precisa de atenção): /assistencia/os?os=<id> abre a OS.
      var self = this, alvo = null;
      try { alvo = new URLSearchParams(location.search).get("os"); } catch (er) { alvo = null; }
      if (alvo) {
        try { history.replaceState(history.state, "", location.pathname); } catch (er) {}
        setTimeout(function () { if (self.find(alvo)) self.setState({ openId: alvo, openAba: "detalhes", tab: "kanban" }); }, 0);
      }
      // material de OS que não saiu do estoque do técnico (sem saldo/sem bolsa): aviso no quadro e na OS
      this.estPendTimer = null;
      setTimeout(function () { self.carregarEstPend(); }, 0);
    }
    componentWillUnmount() {
      this.toastTimer && clearTimeout(this.toastTimer);
      this.estPendTimer && clearTimeout(this.estPendTimer);
      this.estPendFim = !0;
    }
    carregarEstPend() {
      var e = this;
      if (e.estPendFim) return;
      e.estPendTimer && clearTimeout(e.estPendTimer);
      fetch("/api/estoque/pendencias", { credentials: "same-origin", headers: { "x-sgo": "1" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || e.estPendFim) return;
          var m = {};
          (d.itens || []).forEach(function (x) { (m[x.os_id] = m[x.os_id] || []).push(x); });
          e.setState({ estPend: m });
        })
        .catch(function () {})
        .then(function () {
          if (!e.estPendFim) e.estPendTimer = setTimeout(function () { e.carregarEstPend(); }, 6e4);
        });
    }
    estPendTxt(id) {
      var l = (this.state.estPend || {})[id];
      if (!l || !l.length) return "";
      return l.map(function (x) {
        return Number(x.faltou) + " " + x.nome + " (" + x.motivo + ")";
      }).join("; ");
    }
    isAdmin() {
      return this.state.role === ADMIN;
    }
    find(e) {
      return this.state.cards.find(function (a) {
        return a.id === e;
      });
    }
    showToast(e, a) {
      (this.toastTimer && clearTimeout(this.toastTimer),
        this.setState({ toast: { kind: e, msg: a } }),
        (this.toastTimer = setTimeout(() => this.setState({ toast: null }), 4e3)));
    }
    /* Passo 8 → OS finalizadas: fechamento com o cliente feito */
    fecharComCliente(id, como) {
      var c = this.find(id);
      como = como || {};
      var meio = String(como.meio || "").trim().slice(0, 60), contato = String(como.contato || "").trim().slice(0, 80);
      if (!c || c.stage !== LAST || fechadaCli(c)) return;
      if (this.soConsulta && this.soConsulta()) return this.avisoConsulta();
      var role = this.state.role;
      this.patch(id, function (o) {
        return Object.assign({}, o, {
          fechCli: Object.assign({ quando: Date.now(), por: (EU && EU.nome) || role }, meio ? { meio: meio } : {}, contato ? { contato: contato } : {}),
          hist: (o.hist || []).concat([h(nowLabel(), role, "Fechamento com o cliente feito" + (meio ? " por " + meio : "") + (contato ? " com " + contato : "") + " → OS finalizadas")]),
        });
      });
      this.setState({ openId: null });
      this.showToast("ok", "OS " + c.num + " foi para OS finalizadas (envio para a Omie).");
    }
    ehFechadaCli(id) {
      return fechadaCli(this.find(id));
    }
    patch(e, a) {
      this.setState({
        cards: this.state.cards.map(function (o) {
          return o.id === e ? a(o) : o;
        }),
      });
      // a gravação e a baixa de estoque rodam no servidor: atualiza o aviso de material sem baixa logo depois
      var self = this;
      if (!this.estPendFim) setTimeout(function () { self.carregarEstPend(); }, 4e3);
    }
    podeVinc() {
      return !!(EU_ADMIN || (EU && EU.abre_retrab) || this.isAdmin());
    }
    abrirVinc(id) {
      var c = this.find(id);
      if (!c) return;
      if (this.soConsulta && this.soConsulta()) return this.avisoConsulta();
      if (c.stage !== LAST) return this.showToast("err", "S\xF3 OS finalizadas podem gerar retrabalho ou garantia.");
      if (!this.podeVinc())
        return this.showToast("err", "Seu usu\xE1rio n\xE3o tem permiss\xE3o para abrir OS de retrabalho/garantia (Usu\xE1rios \u203A Abre OS de retrabalho/garantia).");
      this.setState({ vincM: { id: id, tipo: "ret", problema: "", foraOk: !1, err: "" } });
    }
    setVincM(p) {
      this.setState({ vincM: Object.assign({}, this.state.vincM, p, { err: "" }) });
    }
    salvarVinc() {
      var m = this.state.vincM,
        c = m && this.find(m.id),
        role = this.state.role;
      if (!c) return this.setState({ vincM: null });
      var problema = String(m.problema || "").trim(),
        fim = fimDaOs(c),
        dias = fim ? diasEntre(fim, isoOf(TODAY)) : null,
        prazo = VINC_PRAZO[m.tipo],
        dentro = dias == null || dias <= prazo;
      if (problema.length < 5)
        return this.setState({ vincM: Object.assign({}, m, { err: "Descreva o problema que o cliente relatou." }) });
      if (!dentro && !m.foraOk)
        return this.setState({
          vincM: Object.assign({}, m, { err: "A OS original est\xE1 fora do prazo de " + VINC_PRAZO_TXT[m.tipo] + ". Marque a confirma\xE7\xE3o para abrir mesmo assim." }),
        });
      var nome = VINC_NOME[m.tipo],
        num = this.nextNum(),
        vinc = {
          tipo: m.tipo,
          origemId: c.id,
          origemNum: c.num,
          origemFin: fim || null,
          origemTec: (c.fech && c.fech.pessoas && c.fech.pessoas.length ? c.fech.pessoas.join(", ") : c.tecnico) || "",
          origemEquipe: c.tecnico || "",
          origemServico: c.servico || "",
          origemTipo: tipoLabel(c),
          problema: problema,
          diasDesde: dias,
          prazoDias: prazo,
          dentroPrazo: dentro,
          por: EU && EU.nome ? EU.nome : role,
          quando: Date.now(),
        },
        nova = {
          id: SGO.novoId("os"),
          num: num,
          tipo: m.tipo,
          sub: c.sub || null,
          orc: null,
          cliente: c.cliente,
          cidade: c.cidade || "\u2014",
          endereco: c.endereco || null,
          moni: c.moni || null,
          obs:
            nome + " da OS " + c.num + (fim ? " (finalizada em " + dm(fim) + ", h\xE1 " + dias + (dias === 1 ? " dia" : " dias") + ")" : "") +
            ".\nProblema relatado: " + problema +
            (vinc.origemTec ? "\nQuem executou a OS original: " + vinc.origemTec : "") +
            (dentro ? "" : "\nAten\xE7\xE3o: aberta fora do prazo de " + VINC_PRAZO_TXT[m.tipo] + ".") +
            "\nSem cobran\xE7a se confirmado no fechamento.",
          servico: (nome + " \xB7 " + problema).slice(0, 140),
          stage: 3,
          agenda: "A agendar",
          // Mantém a equipe da OS original para, ao reagendar, a OS voltar no app do técnico.
          tecnico: c.tecnico || null,
          tecnicoId: c.tecnicoId || (c.tecnico ? tecId(c.tecnico) : null),
          auxiliar: c.auxiliar || null,
          pending: null,
          itens: [],
          vinculo: vinc,
          hist: [h(nowLabel(), role, "OS de " + nome.toLowerCase() + " aberta a partir da OS " + c.num + " \xB7 " + problema + " \xB7 direto para agendamento" + (c.tecnico ? " \xB7 equipe " + c.tecnico : ""))],
        };
      this.setState({ cards: this.state.cards.concat([nova]), vincM: null, openId: null });
      this.showToast("ok", "OS de " + nome.toLowerCase() + " " + num + " aberta, vinculada \xE0 OS " + c.num + ", em \u201CAguardando agendamento\u201D.");
    }
    podeTeste(c) {
      return !!c && c.stage === 6 && !c.pending && (this.isAdmin() || podeMoverOsCliente(6, LAST, this.state.role));
    }
    abrirTeste(id, modo) {
      var c = this.find(id);
      if (!c) return;
      if (this.soConsulta && this.soConsulta()) {
        this.avisoConsulta();
        return;
      }
      if (c.stage !== 6) {
        this.showToast("err", "S\xF3 OS na etapa “Executado” podem ir para teste.");
        return;
      }
      if (!this.podeTeste(c)) {
        this.showToast("err", "Seu setor n\xE3o pode colocar a OS " + c.num + " em teste.");
        return;
      }
      var t = c.teste || {},
        dias = 7;
      this.setState({
        testeM: {
          id: id,
          modo: modo || "novo",
          dias: String(dias),
          ate: isoOf(addDays(modo === "prorrogar" && t.ate && t.ate > isoOf(TODAY) ? parseIso(t.ate) : TODAY, dias)),
          motivo: modo === "prorrogar" ? t.motivo || "" : "",
          err: "",
          moni: c.moni && c.moni.conta ? this.moniTesteInicial(c) : null,
        },
      });
      if (c.moni && c.moni.conta) this.carregarMoniTeste(id);
    }
    /* Cliente monitorado: conta e setores do Moni que estão em teste */
    moniTesteInicial(c) {
      var tm = c.teste && c.teste.moni,
        base = Object.assign({}, c.moni),
        contas = [base];
      if (tm && tm.codigo && tm.codigo !== base.codigo) contas.push(tm);
      return {
        contas: contas,
        codigo: tm && tm.codigo ? tm.codigo : base.codigo,
        setores: [],
        sel: tm && Array.isArray(tm.setores) ? tm.setores.map(function (s) { return s.setor; }) : [],
        carregando: !0,
        erro: "",
      };
    }
    moniFetch(url) {
      return fetch(url, { credentials: "same-origin", headers: { "x-sgo": "1" } }).then(function (r) {
        return r.json().then(function (d) {
          if (!r.ok) throw new Error((d && d.erro) || "Falha ao ler o Moni.");
          return d;
        });
      });
    }
    setMoniTeste(id, p) {
      var m = this.state.testeM;
      if (!m || m.id !== id || !m.moni) return;
      this.setState({ testeM: Object.assign({}, m, { moni: Object.assign({}, m.moni, p) }) });
    }
    carregarMoniTeste(id) {
      var e = this,
        c = this.find(id);
      if (!c) return;
      this.moniFetch("/api/moni-ficha/do-cliente?nome=" + encodeURIComponent(c.cliente || ""))
        .then(function (d) {
          var m = e.state.testeM;
          if (!m || m.id !== id || !m.moni) return;
          var contas = m.moni.contas.slice();
          (d.itens || []).forEach(function (x) {
            if (!contas.some(function (k) { return k.codigo === x.codigo; })) contas.push(x);
          });
          e.setMoniTeste(id, { contas: contas });
        })
        .catch(function () {});
      this.carregarSetoresTeste(id, (this.state.testeM.moni || {}).codigo);
    }
    carregarSetoresTeste(id, codigo) {
      var e = this;
      if (!codigo) return this.setMoniTeste(id, { carregando: !1, setores: [] });
      this.setMoniTeste(id, { carregando: !0, erro: "" });
      this.moniFetch("/api/moni-ficha/setores?codigo=" + encodeURIComponent(codigo))
        .then(function (d) {
          var m = e.state.testeM;
          if (!m || m.id !== id || !m.moni || m.moni.codigo !== codigo) return;
          e.setMoniTeste(id, { carregando: !1, setores: d.setores || [] });
        })
        .catch(function (x) {
          e.setMoniTeste(id, { carregando: !1, setores: [], erro: x.message || "Falha ao ler os setores no Moni." });
        });
    }
    escolherContaTeste(codigo) {
      var m = this.state.testeM;
      if (!m || !m.moni) return;
      codigo = Number(codigo);
      this.setMoniTeste(m.id, { codigo: codigo, sel: [], setores: [] });
      this.carregarSetoresTeste(m.id, codigo);
    }
    marcarSetorTeste(setor) {
      var m = this.state.testeM;
      if (!m || !m.moni) return;
      var sel = m.moni.sel.indexOf(setor) >= 0
        ? m.moni.sel.filter(function (s) { return s !== setor; })
        : m.moni.sel.concat([setor]).sort(function (a, b) { return a - b; });
      this.setMoniTeste(m.id, { sel: sel });
    }
    setTesteM(p) {
      var m = Object.assign({}, this.state.testeM, p, { err: "" }),
        c = this.find(m.id),
        base = m.modo === "prorrogar" && c && c.teste && c.teste.ate && c.teste.ate > isoOf(TODAY) ? parseIso(c.teste.ate) : TODAY;
      if ("dias" in p) {
        var n = parseInt(p.dias, 10);
        if (n > 0) m.ate = isoOf(addDays(base, n));
      } else if ("ate" in p && p.ate) {
        var d = diasEntre(isoOf(base), p.ate);
        m.dias = d > 0 ? String(d) : "";
      }
      this.setState({ testeM: m });
    }
    salvarTeste() {
      var m = this.state.testeM,
        c = m && this.find(m.id),
        role = this.state.role;
      if (!c) return this.setState({ testeM: null });
      var motivo = String(m.motivo || "").trim();
      if (!m.ate || m.ate <= isoOf(TODAY))
        return this.setState({ testeM: Object.assign({}, m, { err: "Informe um prazo final depois de hoje." }) });
      if (motivo.length < 5)
        return this.setState({
          testeM: Object.assign({}, m, { err: "Descreva o motivo do teste: o que vai ser observado no cliente." }),
        });
      var prorroga = m.modo === "prorrogar" && c.teste,
        txt = prorroga
          ? "Teste prorrogado at\xE9 " + dm(m.ate) + (motivo !== (c.teste.motivo || "") ? " \xB7 " + motivo : "")
          : "Executado → OS em teste at\xE9 " + dm(m.ate) + " (" + diasEntre(isoOf(TODAY), m.ate) + " dias) \xB7 " + motivo,
        mm = m.moni,
        conta = mm && mm.contas.find(function (k) { return k.codigo === mm.codigo; }),
        tmOld = c.teste && c.teste.moni,
        moniT = conta
          ? {
              empresa: conta.empresa,
              empresaNome: conta.empresaNome || "",
              codigo: conta.codigo,
              conta: conta.conta,
              particao: conta.particao || null,
              nome: conta.nome || "",
              setores: mm.sel.map(function (n) {
                var s = mm.setores.find(function (x) { return x.setor === n; }) ||
                  (tmOld && tmOld.codigo === conta.codigo && (tmOld.setores || []).find(function (x) { return x.setor === n; }));
                return { setor: n, descricao: (s && s.descricao) || "" };
              }),
            }
          : null,
        teste = {
          desde: prorroga ? c.teste.desde || isoOf(TODAY) : isoOf(TODAY),
          ate: m.ate,
          motivo: motivo,
          por: EU && EU.nome ? EU.nome : role,
          quando: nowLabel(),
          moni: moniT,
        };
      if (moniT) txt += " \xB7 " + moniTesteTxt(moniT);
      this.patch(c.id, function (o) {
        return Object.assign({}, o, { teste: teste, hist: o.hist.concat([h(nowLabel(), role, txt)]) });
      });
      this.setState({ testeM: null });
      this.showToast("ok", "OS " + c.num + (prorroga ? " com teste prorrogado at\xE9 " : " em teste at\xE9 ") + dm(m.ate) + ".");
    }
    tirarTeste(id) {
      var c = this.find(id),
        role = this.state.role;
      if (!c || !c.teste) return;
      if (!this.podeTeste(c)) {
        this.showToast("err", "Seu setor n\xE3o pode mexer no teste da OS " + c.num + ".");
        return;
      }
      this.patch(id, function (o) {
        return Object.assign({}, o, {
          teste: null,
          hist: o.hist.concat([h(nowLabel(), role, "OS em teste → Executado (teste encerrado sem finalizar)")]),
        });
      });
      this.showToast("ok", "OS " + c.num + " voltou para “Executado”.");
    }
    applyMove(e, a, o, r, s, d) {
      if (!e || e.id == null) return;
      var c = e.stage,
        m = Array.isArray(e.itens) ? e.itens : [],
        hist0 = Array.isArray(e.hist) ? e.hist : [],
        l = Object.assign({}, e, { stage: a, itens: m, hist: hist0, pending: null }, s || {});
      if (!Array.isArray(l.itens)) l.itens = [];
      if (!Array.isArray(l.hist)) l.hist = hist0.slice();
      (a !== 5 && (l.pausa = null),
        a !== 6 && e.teste && ((l.testeFeito = Object.assign({}, e.teste, { saiu: isoOf(TODAY) })), (l.teste = null)),
        a < 4 &&
          c >= 4 &&
          ((l.agenda = "A reagendar"), (l.agDate = null), (l.hora = null), (l.periodo = null)),
        a < 4 &&
          c >= 4 &&
          !(d && d.keepEquipe) &&
          ((l.tecnico = null), (l.tecnicoId = null), (l.auxiliar = null)),
        a < 5 &&
          c >= 5 &&
          ((l.itens = l.itens.map(function (v) {
            return v && v.st === "campo" ? it(v.qtd, v.nome, "separado") : v;
          })),
          (l.hist = hist0.concat([
            h(
              nowLabel(),
              o,
              "Material devolvido do estoque da " + (e.tecnico || "equipe") + " para o estoque",
            ),
          ])),
          (e = Object.assign({}, e, { hist: l.hist }))),
        c >= 6 &&
          a === 5 &&
          (l.itens = l.itens.map(function (v) {
            return v && v.st === "aplicado" ? it(v.qtd, v.nome, "campo") : v;
          })),
        c === 1 && a !== 1 && ((l.fromCompras = !1), (l.fromTecnico = !1)),
        a !== 4 && !(s && "envio" in s) && (l.envio = null),
        // Retorno para Agendado com equipe + material: recria envio para a OS voltar no app do técnico.
        a === 4 &&
          c > 4 &&
          l.tecnicoId &&
          (l.itens || []).length &&
          !(s && "envio" in s) &&
          !l.envio &&
          (l.envio = {
            equipe: l.tecnico,
            tecnicoId: l.tecnicoId,
            quando: nowLabel(),
            troca: "",
            div: null,
          }),
        a < 5 &&
          (e.ci &&
            (l.visitas = (e.visitas || []).concat([
              { ci: e.ci, co: e.co || null, fim: Date.now(), pausaMs: pausaTotalMs(e, Date.now()) },
            ])),
          (l.ci = null),
          (l.co = null),
          (l.pausaMs = 0)),
        a === LAST && (l.finDate = isoOf(TODAY)),
        c === LAST && a !== LAST && ((l.finDate = null), (l.fech = null)),
        (l.hist = (Array.isArray(e.hist) ? e.hist : hist0).concat([h(nowLabel(), o, r)])),
        this.patch(e.id, function () {
          return l;
        }));
    }
    tryMove(e, a) {
      var o = this.find(e);
      if ((this.setState({ over: null }), !(!o || o.stage === a))) {
        var r = o.stage,
          s = this.state.role,
          d = this.isAdmin();
        if (o.pending) {
          this.showToast(
            "err",
            "A OS " + o.num + " tem um retorno aguardando aprova\xE7\xE3o do Administrador.",
          );
          return;
        }
        if (a > r && r === 5 && o.pausa) {
          this.showToast("err", "A OS " + o.num + " está pausada. Retome antes de avançar.");
          return;
        }
        // Checklist ainda não é obrigatório para concluir a OS.
        if (isDirect(o) && r === 3 && a < 3 && !(o.itens || []).length) {
          this.showToast(
            "err",
            "OS de manuten\xE7\xE3o, monitoramento ou or\xE7amento n\xE3o passa por separa\xE7\xE3o. Se o t\xE9cnico precisar de material, ele solicita dentro da OS durante a execu\xE7\xE3o.",
          );
          return;
        }
        if (a < r) {
          this.openReturn(o, a);
          return;
        }
        if ((r === 1 && a === 3 && (a = 2), r === 2 && a > 2)) {
          var c = o.itens.filter(function (x) {
              return x.st === "comprar";
            }).length,
            m = o.itens.filter(function (x) {
              return x.st === "comprado";
            }).length;
          this.showToast(
            "err",
            c
              ? "Ainda " +
                  (c === 1 ? "h\xE1 1 item" : "h\xE1 " + c + " itens") +
                  " sem compra registrada. Abra a OS, informe a previs\xE3o e marque como comprado."
              : "Aguardando chegada de " +
                  m +
                  (m === 1 ? " item" : " itens") +
                  ". Quando o Estoque der entrada no \xFAltimo item, a OS volta sozinho para a Separa\xE7\xE3o.",
          );
          return;
        }
        if (a > r + 1) {
          this.showToast(
            "err",
            "A OS " +
              o.num +
              " s\xF3 pode avan\xE7ar para a pr\xF3xima etapa: \u201C" +
              STAGES[r + 1].name +
              "\u201D.",
          );
          return;
        }
        if (r !== LAST) {
          if (!podeMoverOsCliente(r, a, s)) {
            this.showToast(
              "err",
              "Voc\xEA n\xE3o pode mover de \u201C" +
                STAGES[r].name +
                "\u201D para \u201C" +
                STAGES[a].name +
                "\u201D com o papel " +
                s +
                (STAGES[r].mover ? " (quem move: " + STAGES[r].mover + ")" : "") +
                ".",
            );
            return;
          }
          if (r === 3) {
            this.openSched(o);
            return;
          }
          if (r === 4 && o.envio) {
            this.showToast(
              "err",
              o.envio.div
                ? "O t\xE9cnico reportou diverg\xEAncia na OS " +
                    o.num +
                    ". Trate a diverg\xEAncia e reenvie pelo painel da OS."
                : "A OS " +
                    o.num +
                    " est\xE1 no app da " +
                    o.envio.equipe +
                    ", aguardando o t\xE9cnico conferir e dar OK.",
            );
            return;
          }
          if (r === 4) {
            this.openExec(o);
            return;
          }
          if (r === 5 && a === 6 && o.confPend) {
            this.showToast(
              "err",
              "A confer\xEAncia do Estoque j\xE1 foi feita. Aguardando o aceite da " +
                (o.tecnico || "equipe") +
                " no app.",
            );
            return;
          }
          if (r === 5 && a === 6 && !o.co) {
            this.showToast(
              "err",
              o.ci
                ? "A OS " +
                    o.num +
                    " est\xE1 em atendimento (check-in " +
                    hm(o.ci) +
                    "). Aguarde o check-out do t\xE9cnico para concluir."
                : "A OS " +
                    o.num +
                    " ainda n\xE3o teve check-in: o t\xE9cnico ainda n\xE3o chegou ao local.",
            );
            return;
          }
          if (r === 5 && o.tipo === "visita") {
            this.openVdone(o);
            return;
          }
          if (r === 5) {
            this.openConf(o);
            return;
          }
          if (r === 1) {
            var l = o.itens.filter(function (x) {
              return x.st === "pendente" || x.st === "recebido";
            }).length;
            if (l) {
              this.showToast(
                "err",
                "Ainda " +
                  (l === 1 ? "h\xE1 1 item" : "h\xE1 " + l + " itens") +
                  " sem marcar. Abra a OS e marque cada item como Separado ou A comprar.",
              );
              return;
            }
            var v = o.itens.filter(function (x) {
              return x.st === "comprar";
            }).length;
            if (!v) {
              (this.applyMove(
                o,
                3,
                s,
                o.fromCompras
                  ? "Em separa\xE7\xE3o \u2192 Material separado (itens recebidos de compras separados)"
                  : "Em separa\xE7\xE3o \u2192 Material separado (tudo em estoque, sem compras)",
              ),
                this.showToast(
                  "ok",
                  o.fromCompras
                    ? "OS " + o.num + " completa: foi para \u201CAguardando agendamento\u201D."
                    : "Tudo separado! OS " +
                        o.num +
                        " foi direto para \u201CAguardando agendamento\u201D.",
                ));
              return;
            }
            (this.applyMove(
              o,
              2,
              s,
              "Em separa\xE7\xE3o \u2192 Compras (" +
                v +
                (v === 1 ? " item a comprar)" : " itens a comprar)"),
            ),
              this.showToast(
                "ok",
                "OS " +
                  o.num +
                  " enviada para Compras com " +
                  v +
                  (v === 1 ? " item a comprar." : " itens a comprar."),
              ));
            return;
          }
          if (r === 2) {
            var A = o.itens.filter(function (x) {
              return x.st === "comprar";
            }).length;
            if (A) {
              this.showToast(
                "err",
                "Ainda " +
                  (A === 1 ? "h\xE1 1 item" : "h\xE1 " + A + " itens") +
                  " sem compra registrada. Abra a OS, marque como comprado e informe a previs\xE3o de chegada.",
              );
              return;
            }
          }
          var O = STAGES[r].name + " \u2192 " + STAGES[a].name;
          a === LAST && (O = "Executado \u2192 Finalizado (faturamento)");
          if (a === LAST && window.sgoFechamento) {
            var Q = this;
            window.sgoFechamento(o, s, function (fe) {
              var rs = fe.resumo;
              delete fe.resumo;
              delete fe.valorTxt;
              (Q.applyMove(o, a, s, O + " \xB7 " + rs, Object.assign(
                { fech: fe, auxiliar: fe.auxiliar },
                fe.conexao ? { conexao: fe.conexao } : {},
                fe.conexao && fe.conexao.empresaMensal ? { omieEmpresaMensal: fe.conexao.empresaMensal } : {},
                /* serviço mensal conectado diferente do orçado: a OS passa a valer o conectado e guarda o orçado */
                fe.mensalAjuste && o.mensal
                  ? { mensal: Object.assign({}, o.mensal, { itens: fe.mensalAjuste.itens, total: fe.mensalAjuste.total }), mensalOrc: o.mensalOrc || o.mensal }
                  : {},
              )),
                Q.showToast(
                  "ok",
                  "OS " +
                    o.num +
                    " finalizada \xB7 m\xE3o de obra " +
                    fe.valorMO.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) +
                    ".",
                ));
            });
            return;
          }
          (this.applyMove(o, a, s, O),
            this.showToast(
              "ok",
              "OS " + o.num + " movida para \u201C" + STAGES[a].name + "\u201D.",
            ));
        }
      }
    }
    setItem(e, a, o, r) {
      var s = this.state.role;
      this.patch(e, function (d) {
        var c = d.itens.map(function (l, v) {
            return v === a ? Object.assign({}, l, o) : l;
          }),
          m = r ? d.hist.concat([h(nowLabel(), s, r)]) : d.hist;
        return Object.assign({}, d, { itens: c, hist: m });
      });
    }
    receiveItem(e, a) {
      var o = this,
        r = this.state.role,
        s = this.find(e),
        d = s.itens[a],
        c = s.itens.map(function (A, O) {
          return O === a ? Object.assign({}, A, { st: "recebido" }) : A;
        }),
        m = c.filter(function (A) {
          return A.st === "comprar" || A.st === "comprado";
        }).length,
        l = s.hist.concat([
          h(
            nowLabel(),
            r,
            "Entrada no estoque: " +
              d.qtd +
              " " +
              d.nome +
              (m ? "" : " \xB7 todo o material chegou, volta para Separa\xE7\xE3o"),
          ),
        ]),
        v = Object.assign({}, s, { itens: c, hist: l });
      (m || ((v.stage = 1), (v.fromCompras = !0)),
        this.patch(e, function () {
          return v;
        }),
        m
          ? this.showToast(
              "ok",
              "Entrada registrada: " +
                d.nome +
                ". Ainda " +
                (m === 1 ? "falta 1 item" : "faltam " + m + " itens") +
                " chegar.",
            )
          : this.showToast(
              "ok",
              "Todo o material da OS " +
                s.num +
                " chegou. Ela voltou para \u201CEm separa\xE7\xE3o\u201D para o Estoque separar os itens recebidos.",
            ));
    }
    openReturn(e, a) {
      if (e.stage !== 0) {
        var o = a == null || a >= e.stage ? e.stage - 1 : a;
        this.setState({ ret: { id: e.id, to: o, motivo: "", senha: "", err: "" } });
      }
    }
    setRet(e) {
      this.setState({ ret: Object.assign({}, this.state.ret, e) });
    }
    retRequest() {
      var e = this.state.ret,
        a = e && this.find(e.id),
        o = this.state.role,
        to = e ? Number(e.to) : NaN;
      if (!e || !a || !STAGES[a.stage] || !STAGES[to]) {
        this.setState({ ret: null });
        return;
      }
      if (!String(e.motivo || "").trim()) {
        this.setRet({ err: "Informe o motivo do retorno." });
        return;
      }
      var r = { to: to, motivo: e.motivo.trim(), by: o, quando: nowLabel() },
        s = this;
      (this.patch(a.id, function (d) {
        return Object.assign({}, d, {
          pending: r,
          hist: (Array.isArray(d.hist) ? d.hist : []).concat([
            h(
              r.quando,
              o,
              "Retorno solicitado: " + STAGES[d.stage].name + " \u2192 " + STAGES[to].name,
            ),
          ]),
        });
      }),
        this.setState({ ret: null }),
        s.showToast(
          "ok",
          "Retorno da OS " + a.num + " enviado para aprova\xE7\xE3o do Administrador.",
        ));
    }
    retAuthorize() {
      var e = this.state.ret,
        a = e && this.find(e.id),
        o = this.state.role,
        to = e ? Number(e.to) : NaN;
      if (!e || !a || !STAGES[a.stage] || !STAGES[to]) {
        this.setState({ ret: null });
        return;
      }
      if (!String(e.motivo || "").trim()) {
        this.setRet({ err: "Informe o motivo do retorno." });
        return;
      }
      if (e.senha !== SENHA_DEMO) {
        this.setRet({ err: "Senha do Administrador incorreta.", senha: "" });
        return;
      }
      (this.applyMove(
        a,
        to,
        o,
        "Retorno " +
          STAGES[a.stage].name +
          " \u2192 " +
          STAGES[to].name +
          " \xB7 autorizado com senha do Administrador \xB7 " +
          e.motivo.trim(),
        null,
        { keepEquipe: !0 },
      ),
        this.setState({ ret: null }),
        this.showToast(
          "ok",
          "OS " +
            a.num +
            " voltou para \u201C" +
            STAGES[to].name +
            "\u201D (autorizado pelo Administrador).",
        ));
    }
    retAdmin() {
      var e = this.state.ret,
        a = e && this.find(e.id),
        o = e ? String(e.motivo || "").trim() : "",
        to = e ? Number(e.to) : NaN;
      if (!e || !a || !STAGES[a.stage] || !STAGES[to]) {
        this.setState({ ret: null });
        return;
      }
      (this.applyMove(
        a,
        to,
        ADMIN,
        "Retorno pelo Administrador: " +
          STAGES[a.stage].name +
          " \u2192 " +
          STAGES[to].name +
          (o ? " \xB7 " + o : ""),
        null,
        { keepEquipe: !0 },
      ),
        this.setState({ ret: null }),
        this.showToast(
          "ok",
          "OS " + a.num + " voltou para \u201C" + STAGES[to].name + "\u201D.",
        ));
    }
    approve(e) {
      var a = this.find(e);
      if (!(!a || !a.pending)) {
        var o = a.pending;
        (this.applyMove(
          a,
          o.to,
          ADMIN,
          "Retorno aprovado: " +
            STAGES[a.stage].name +
            " \u2192 " +
            STAGES[o.to].name +
            " (solicitado por " +
            o.by +
            " \xB7 " +
            o.motivo +
            ")",
          null,
          { keepEquipe: !0 },
        ),
          this.showToast(
            "ok",
            "Retorno aprovado. OS " + a.num + " voltou para \u201C" + STAGES[o.to].name + "\u201D.",
          ));
      }
    }
    reject(e) {
      var a = this.find(e);
      if (!(!a || !a.pending)) {
        var o = a.pending;
        (this.patch(e, function (r) {
          return Object.assign({}, r, {
            pending: null,
            hist: r.hist.concat([
              h(nowLabel(), ADMIN, "Retorno recusado (solicitado por " + o.by + ")"),
            ]),
          });
        }),
          this.showToast(
            "ok",
            "Retorno da OS " +
              a.num +
              " recusado. O cart\xE3o segue em \u201C" +
              STAGES[a.stage].name +
              "\u201D.",
          ));
      }
    }
    /* próximo dia útil a partir de amanhã (pula sábado, domingo e feriados nacionais, inclusive Carnaval,
       Sexta-feira Santa e Corpus Christi), no formato AAAA-MM-DD do campo de data */
    proxDiaUtil() {
      var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
      var iso = function (d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); };
      var feriados = function (y) {
        var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
        var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
        var mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
        var pascoa = new Date(y, mes - 1, dia, 12);
        var mov = [-48, -47, -2, 60].map(function (n) { var x = new Date(pascoa); x.setDate(x.getDate() + n); return iso(x); });
        return ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map(function (md) { return y + "-" + md; }).concat(mov);
      };
      var d = new Date();
      d.setHours(12, 0, 0, 0);
      for (var n = 0; n < 15; n++) {
        d.setDate(d.getDate() + 1);
        var w = d.getDay();
        if (w === 0 || w === 6) continue;
        if (feriados(d.getFullYear()).indexOf(iso(d)) >= 0) continue;
        return iso(d);
      }
      return "";
    }
    openSched(e) {
      // OS irmã (instalação × conectar monitoramento) aguardando agendamento: pergunta se agenda junto
      var ir = e.irma && e.irma.id ? this.find(e.irma.id) : null;
      if (ir && ir.stage !== 3) ir = null;
      this.setState({
        sched: {
          irmaId: ir ? ir.id : null,
          junto: !!ir,
          id: e.id,
          date: this.proxDiaUtil(),
          periodo: "Manh\xE3",
          useHora: !1,
          hora: "",
          equipe: e.tecnico || "",
          auxiliar: e.auxiliar || "",
          err: "",
        },
      });
    }
    setSched(e) {
      this.setState({ sched: Object.assign({}, this.state.sched, e) });
    }
    confirmSched() {
      var e = this.state.sched,
        a = this.find(e.id);
      if (!e.date) {
        this.setSched({ err: "Escolha a data do agendamento." });
        return;
      }
      if (e.useHora && !e.hora) {
        this.setSched({ err: "Informe a hora do agendamento." });
        return;
      }
      var o = e.useHora ? e.hora : null,
        r = e.periodo;
      if (o) {
        var s = parseInt(o, 10);
        r = s < 12 ? "Manh\xE3" : s < 18 ? "Tarde" : "Noite";
      }
      var d = dm(e.date) + " \xB7 " + (o || r),
        c = e.equipe || null,
        m = c && e.auxiliar ? e.auxiliar : null;
      (this.applyMove(
        a,
        4,
        this.state.role,
        "Agendado para " +
          d +
          (c
            ? " \xB7 " + c + (m ? " + auxiliar " + m : "") + " (reservada)"
            : " \xB7 t\xE9cnico a definir"),
        { agDate: e.date, periodo: r, hora: o, tecnico: c, tecnicoId: tecId(c), auxiliar: m },
      ),
        this.setState({ sched: null }));
      var ir = e.junto && e.irmaId ? this.find(e.irmaId) : null;
      if (ir && ir.stage !== 3) ir = null;
      if (ir)
        this.applyMove(
          ir,
          4,
          this.state.role,
          "Agendado junto com a OS " + a.num + " para " + d + (c ? " · " + c + (m ? " + auxiliar " + m : "") + " (reservada)" : " · técnico a definir"),
          { agDate: e.date, periodo: r, hora: o, tecnico: c, tecnicoId: tecId(c), auxiliar: m },
        );
      this.showToast(
        "ok",
        "OS " +
          a.num +
          (ir ? " e OS " + ir.num + (ir.tipo === "monit" ? " (conectar monitoramento)" : " (instalação)") + " agendadas" : " agendada") +
          " para " +
          d +
          (c ? " com a " + c : "") +
          ".",
      );
    }
    openLev(e) {
      var lista = levsDaCard(e),
        quotes = lista.length
          ? lista.map(function (o) {
              return { id: o.id, titulo: o.titulo, rows: linhasDeItens(o.itens), obs: o.obs };
            })
          : [{ id: "os:" + e.id, titulo: "", rows: [{ qtd: "1", nome: "", obs: "" }], obs: "" }],
        q = quotes[0];
      this.setState({
        levM: { id: e.id, quotes: quotes, ativo: 0, titulo: q.titulo, rows: q.rows, obs: q.obs, err: "" },
        vdone: null,
      });
    }
    setLevM(p) {
      var cur = this.state.levM || {},
        m = Object.assign({}, cur, p),
        quotes = (m.quotes || []).slice();
      if (quotes[m.ativo || 0])
        quotes[m.ativo || 0] = Object.assign({}, quotes[m.ativo || 0], {
          titulo: m.titulo || "",
          rows: m.rows,
          obs: m.obs || "",
        });
      m.quotes = quotes;
      this.setState({ levM: m });
    }
    selectLev(i) {
      var m = this.state.levM;
      if (!m || !m.quotes || !m.quotes[i] || i === m.ativo) return;
      var quotes = m.quotes.slice();
      quotes[m.ativo] = Object.assign({}, quotes[m.ativo], { titulo: m.titulo || "", rows: m.rows, obs: m.obs || "" });
      var q = quotes[i];
      this.setState({
        levM: Object.assign({}, m, { quotes: quotes, ativo: i, titulo: q.titulo, rows: q.rows, obs: q.obs, err: "" }),
      });
    }
    addLev() {
      var m = this.state.levM;
      if (!m) return;
      if ((m.quotes || []).length >= 12) {
        this.setLevM({ err: "No m\xE1ximo 12 or\xE7amentos nesta visita." });
        return;
      }
      var quotes = (m.quotes || []).slice();
      if (quotes[m.ativo])
        quotes[m.ativo] = Object.assign({}, quotes[m.ativo], { titulo: m.titulo || "", rows: m.rows, obs: m.obs || "" });
      var nova = { id: novoOrcId(), titulo: "", rows: [{ qtd: "1", nome: "", obs: "" }], obs: "" };
      quotes.push(nova);
      this.setState({
        levM: Object.assign({}, m, {
          quotes: quotes,
          ativo: quotes.length - 1,
          titulo: "",
          rows: nova.rows,
          obs: "",
          err: "",
        }),
      });
    }
    removeLev() {
      var m = this.state.levM;
      if (!m || !m.quotes || m.quotes.length < 2) return;
      var quotes = m.quotes.filter(function (_q, i) {
          return i !== m.ativo;
        }),
        i = Math.min(m.ativo, quotes.length - 1),
        q = quotes[i];
      this.setState({
        levM: Object.assign({}, m, { quotes: quotes, ativo: i, titulo: q.titulo, rows: q.rows, obs: q.obs, err: "" }),
      });
    }
    confirmLev() {
      var e = this.state.levM,
        a = this.find(e.id),
        quotes = (e.quotes || []).slice(),
        lista = [],
        ruim = !1;
      if (quotes[e.ativo])
        quotes[e.ativo] = Object.assign({}, quotes[e.ativo], { titulo: e.titulo || "", rows: e.rows, obs: e.obs || "" });
      if (a.confPend || a.stage !== 5) {
        this.setLevM({ err: "O orçamento só pode ser alterado antes da conferência." });
        return;
      }
      quotes.forEach(function (q) {
        var rows = (q.rows || []).filter(function (c) {
          return c.nome && c.nome.trim();
        });
        if (!rows.length) return;
        if (
          rows.some(function (c) {
            return !(parseInt(c.qtd, 10) > 0);
          })
        )
          ruim = !0;
        lista.push({
          id: q.id,
          titulo: String(q.titulo || "").trim(),
          itens: rows.map(function (c) {
            var pid = parseInt(c.pid, 10);
            return {
              qtd: parseInt(c.qtd, 10) + "x",
              nome: c.nome.trim(),
              obs: (c.obs || "").trim(),
              codigo: c.codigo ? String(c.codigo).trim() : undefined,
              pid: pid > 0 ? pid : undefined,
            };
          }),
          obs: String(q.obs || "").trim(),
        });
      });
      if (ruim) {
        this.setLevM({ err: "Confira as quantidades." });
        return;
      }
      if (!lista.length) {
        this.setLevM({ err: "Inclua pelo menos um equipamento ou servi\xE7o." });
        return;
      }
      var r = { itens: lista[0].itens, obs: lista[0].obs, titulo: lista[0].titulo },
        n = lista.reduce(function (s, q) {
          return s + q.itens.length;
        }, 0),
        s = a.tecnico || this.state.role,
        d =
          lista.length > 1
            ? "T\xE9cnico registrou " + lista.length + " or\xE7amentos (" + n + (n === 1 ? " item" : " itens") + ")"
            : (a.lev ? "T\xE9cnico atualizou o or\xE7amento: " : "T\xE9cnico registrou or\xE7amento: ") +
              n +
              (n === 1 ? " item" : " itens");
      (this.patch(a.id, function (c) {
        return Object.assign({}, c, { lev: r, levs: lista, hist: c.hist.concat([h(nowLabel(), s, d)]) });
      }),
        this.setState({ levM: null }),
        this.showToast(
          "ok",
          lista.length > 1
            ? lista.length + " or\xE7amentos salvos na OS " + a.num + ". Ao concluir a visita, cada um vira um levantamento para o Comercial."
            : "Or\xE7amento salvo na OS " + a.num + ". Ao concluir a visita, ele vai para o Comercial.",
        ));
    }
    nextTk() {
      return ((this.tkSeq = (this.tkSeq || 30) + 1), "TK-" + ("0000" + this.tkSeq).slice(-4));
    }
    openVdone(e) {
      if (!levsDaCard(e).length) {
        this.showToast(
          "err",
          "Antes de concluir, o t\xE9cnico precisa incluir o or\xE7amento na OS " +
            e.num +
            " (bot\xE3o \u201CIncluir or\xE7amento\u201D no painel da OS).",
        );
        return;
      }
      this.setState({
        vdone: { id: e.id, tk: "TK-" + ("0000" + ((this.tkSeq || 30) + 1)).slice(-4) },
      });
    }
    confirmVdone() {
      var e = this.state.vdone,
        a = this.find(e.id),
        o = this.state.role,
        r = this;
      if (!e.busy) {
        var s = levsDaCard(a).reduce(function (n, q) {
          return n + q.itens.length;
        }, 0);
        (this.setState({ vdone: Object.assign({}, e, { busy: !0 }) }),
          (function () {
            var c = r.find(e.id);
            ((c = Object.assign({}, c, {
              hist: c.hist.concat([
                h(
                  nowLabel(),
                  o,
                  "Orçamento enviado ao CRM do Comercial · oportunidade criada com " +
                    s +
                    (s === 1 ? " item" : " itens"),
                ),
              ]),
            })),
              r.applyMove(c, 6, o, "Em execução → Executado (visita de orçamento concluída)"),
              r.setState({ vdone: null }),
              r.showToast(
                "ok",
                "Visita concluída. O orçamento foi para o CRM do Comercial como oportunidade.",
              ));
          })());
      }
    }
    nextNum() {
      var e = this.state.cards.reduce(function (a, o) {
        return Math.max(a, parseInt(o.num, 10) || 0);
      }, 0);
      return ("00000" + (e + 1)).slice(-5);
    }
    definirMoni(id, moni) {
      if (moni && moni.pendente) return;
      var quem = this.state.role || (EU && EU.nome) || "Assistência";
      var m =
        moni && moni.conta
          ? {
              empresa: moni.empresa,
              empresaNome: moni.empresaNome,
              codigo: moni.codigo,
              conta: String(moni.conta),
              particao: moni.particao || null,
              nome: moni.nome || "",
              endereco: moni.endereco || null,
              bairro: moni.bairro || null,
              cidade: moni.cidade || null,
              enderecoCompleto: moni.enderecoCompleto || "",
            }
          : null;
      this.patch(id, function (r) {
        var end = m
          ? m.enderecoCompleto || [m.endereco, m.bairro, m.cidade].filter(Boolean).join(" · ")
          : "";
        var cid = m && m.cidade ? String(m.cidade).replace(/\s*-\s*[A-Z]{2}$/, "") : "";
        return Object.assign({}, r, {
          moni: m,
          endereco: end || r.endereco || null,
          cidade: cid || r.cidade,
          hist: (r.hist || []).concat([
            h(
              nowLabel(),
              quem,
              m
                ? "Conta Moni vinculada: " + m.conta + " · " + m.nome + (m.empresaNome ? " (" + m.empresaNome + ")" : "")
                : "Conta Moni desvinculada",
            ),
          ]),
        });
      });
      this.showToast(
        "ok",
        m ? "Conta Moni " + m.conta + " vinculada à OS." : "Conta Moni removida da OS.",
      );
    }
    /* Anexo da nova OS: só imagem, reduzida e convertida para JPEG (é o que o app do técnico mostra).
       Arquivo que não é imagem, ou que o navegador não consegue abrir, volta null. */
    fileToAnexo(file, cb) {
      var nome = file.name || "print-" + Date.now() + ".png";
      if (!/^image\//.test(file.type || "")) {
        cb(null);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 1400,
            w = img.width,
            h = img.height;
          if (w > max || h > max) {
            var r = Math.min(max / w, max / h);
            w = Math.round(w * r);
            h = Math.round(h * r);
          }
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          var url = canvas.toDataURL("image/jpeg", 0.72);
          cb({ name: nome.replace(/\.\w+$/, ".jpg"), url: url, mime: "image/jpeg" });
        };
        img.onerror = function () {
          cb(null);
        };
        img.src = String(reader.result || "");
      };
      reader.onerror = function () {
        cb(null);
      };
      reader.readAsDataURL(file);
    }
    /* cb(anexos válidos, quantos arquivos foram recusados) */
    filesToAnexos(files, cb) {
      var o = files ? Array.prototype.slice.call(files) : [];
      if (!o.length) {
        cb([], 0);
        return;
      }
      var out = [],
        pending = o.length,
        self = this;
      o.forEach(function (n, idx) {
        self.fileToAnexo(n, function (a) {
          out[idx] = a;
          if (--pending === 0) {
            var ok = out.filter(Boolean);
            cb(ok, o.length - ok.length);
          }
        });
      });
    }
    readNewOsFiles(ev) {
      var self = this;
      this.filesToAnexos(ev && ev.target && ev.target.files, function (files, recusados) {
        if (ev && ev.target) ev.target.value = "";
        if (!self.state.newOs) return;
        var atual = self.state.newOs.files || [];
        self.setNewOs({
          files: atual.concat(files).slice(0, 12),
          err: recusados
            ? "S\xF3 imagens podem ser anexadas (\xE9 o que o t\xE9cnico v\xEA no app). " +
              recusados +
              (recusados === 1 ? " arquivo foi ignorado." : " arquivos foram ignorados.")
            : "",
        });
      });
    }
    /* Envia as imagens ao armazenamento e devolve os anexos já com o endereço guardado.
       A OS fica só com o endereço: o registro tem limite de tamanho e é baixado inteiro no quadro. */
    enviarAnexosOs(osId, arquivos) {
      var out = [];
      function bytesDe(dataUrl) {
        var bin = atob(String(dataUrl).split(",")[1] || ""),
          u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return u8;
      }
      function novoFotoId(i) {
        var a = new Uint8Array(8),
          hex = "";
        crypto.getRandomValues(a);
        for (var j = 0; j < a.length; j++) hex += ("0" + a[j].toString(16)).slice(-2);
        return "ax" + i + "-" + hex;
      }
      return arquivos
        .reduce(function (p, f, i) {
          return p.then(function () {
            if (String(f.url).indexOf("data:image/jpeg") !== 0)
              throw new Error("\u201C" + f.name + "\u201D n\xE3o \xE9 uma imagem v\xE1lida.");
            return fetch(
              "/api/fotos/" + encodeURIComponent(osId) + "/" + novoFotoId(i) + ".jpg",
              {
                method: "PUT",
                credentials: "same-origin",
                headers: { "content-type": "image/jpeg", "x-sgo": "1" },
                body: bytesDe(f.url),
              },
            ).then(function (r) {
              return r
                .json()
                .catch(function () {
                  return {};
                })
                .then(function (j) {
                  if (!r.ok || !j.url) throw new Error(j.erro || "erro " + r.status);
                  out.push({
                    name: String(f.name || "anexo.jpg").slice(0, 120),
                    url: j.url,
                    mime: "image/jpeg",
                  });
                });
            });
          });
        }, Promise.resolve())
        .then(function () {
          return out;
        });
    }
    pasteNewOsFiles(ev) {
      var items = ev && ev.clipboardData && ev.clipboardData.items;
      if (!items || !items.length) return;
      var files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "file" && /^image\//.test(items[i].type || "")) {
          var f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
      if (!files.length) return;
      ev.preventDefault();
      var self = this;
      this.filesToAnexos(files, function (novos) {
        if (!novos.length || !self.state.newOs) return;
        var atual = self.state.newOs.files || [];
        self.setNewOs({ files: atual.concat(novos).slice(0, 12), err: "" });
        self.showToast(
          "ok",
          novos.length === 1 ? "Print colado." : novos.length + " prints colados.",
        );
      });
    }
    removeNewOsFile(idx) {
      if (!this.state.newOs) return;
      var files = (this.state.newOs.files || []).slice();
      files.splice(idx, 1);
      this.setNewOs({ files: files });
    }
    openNewOs() {
      this.setState({
        newOs: {
          k: Date.now(),
          enviando: false,
          tipo: "pedido",
          orc: "",
          sub: "",
          cliente: "",
          cidade: "",
          desc: "",
          moni: null,
          files: [],
          err: "",
        },
      });
    }
    syncOmie(tipo) {
      var e = this;
      if (this.state.syncingOmie) return;
      this.setState({ syncingOmie: tipo });
      fetch("/api/cadastros/sync-omie", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-sgo": "1" },
        body: JSON.stringify({ tipo: tipo }),
      })
        .then(function (r) {
          return r.json().then(function (d) {
            if (!r.ok) throw new Error(d.erro || "Erro " + r.status);
            return d;
          });
        })
        .then(function (d) {
          var msg = "";
          if (tipo === "clientes" || tipo === "ambos")
            msg += (d.clientes ? d.clientes.total : 0) + " cliente(s)";
          if (tipo === "produtos" || tipo === "ambos")
            msg += (msg ? " · " : "") + (d.produtos ? d.produtos.total : 0) + " produto(s)";
          e.showToast(
            d.erros && d.erros.length ? "warn" : "ok",
            d.erros && d.erros.length ? "Sync parcial: " + msg : "Sincronizado: " + msg,
          );
        })
        .catch(function (err) {
          e.showToast("err", err.message || "Falha ao sincronizar");
        })
        .then(function () {
          e.setState({ syncingOmie: null });
        });
    }
    setNewOs(e) {
      this.setState({ newOs: Object.assign({}, this.state.newOs, e) });
    }
    confirmNewOs() {
      var e = this.state.newOs,
        a = this.state.role;
      if (e.enviando) return;
      if (e.tipo === "pedido" && !e.orc.trim()) {
        this.setNewOs({ err: "Informe o n\xBA do or\xE7amento aprovado." });
        return;
      }
      if ((e.tipo === "manut" || e.tipo === "monit") && !e.sub) {
        this.setNewOs({
          err:
            e.tipo === "monit"
              ? "Selecione conectar ou desconectar."
              : "Selecione o tipo de manuten\xE7\xE3o.",
        });
        return;
      }
      if (!e.cliente.trim()) {
        this.setNewOs({ err: "Informe o cliente." });
        return;
      }
      if ((e.tipo === "manut" || e.tipo === "monit" || e.tipo === "visita") && !e.desc.trim()) {
        this.setNewOs({
          err:
            e.tipo === "manut"
              ? "Descreva o problema no cliente. O t\xE9cnico v\xEA isso no app."
              : e.tipo === "monit"
                ? "Descreva o que o t\xE9cnico deve fazer no local."
                : "Descreva o que o cliente quer or\xE7ar.",
        });
        return;
      }
      var o = this.nextNum(),
        r = e.tipo !== "pedido",
        moni =
          e.moni && e.moni.conta && !e.moni.pendente
            ? {
                empresa: e.moni.empresa,
                empresaNome: e.moni.empresaNome,
                codigo: e.moni.codigo,
                conta: String(e.moni.conta),
                particao: e.moni.particao || null,
                nome: e.moni.nome || "",
                endereco: e.moni.endereco || null,
                bairro: e.moni.bairro || null,
                cidade: e.moni.cidade || null,
                enderecoCompleto: e.moni.enderecoCompleto || "",
              }
            : null,
        endMoni = moni
          ? moni.enderecoCompleto || [moni.endereco, moni.bairro, moni.cidade].filter(Boolean).join(" · ")
          : "",
        cidMoni = moni && moni.cidade ? String(moni.cidade).replace(/\s*-\s*[A-Z]{2}$/, "") : "",
        s = {
          id: SGO.novoId("os"),
          num: o,
          tipo: e.tipo,
          sub: e.tipo === "manut" || e.tipo === "monit" ? e.sub : null,
          orc: r ? null : e.orc.trim(),
          cliente: e.cliente.trim(),
          cidade: e.cidade.trim() || cidMoni || "\u2014",
          moni: moni,
          endereco: endMoni || null,
          obs: e.desc.trim(),
          servico:
            e.tipo === "manut"
              ? "Manuten\xE7\xE3o de " + e.sub
              : e.tipo === "monit"
                ? e.sub
                : e.tipo === "prev"
                ? "Manuten\xE7\xE3o preventiva"
                : e.tipo === "visita"
                  ? "Levantamento para or\xE7amento"
                  : e.desc.trim() || "Instala\xE7\xE3o conforme or\xE7amento",
          stage: r ? 3 : 0,
          agenda: "A agendar",
          tecnico: null,
          pending: null,
          itens: r ? [] : [it("1x", "Itens conforme or\xE7amento " + e.orc.trim(), "pendente")],
          hist: [
            h(
              nowLabel(),
              a,
              (r
                ? "OS aberta: " +
                    tipoLabel({ tipo: e.tipo, sub: e.sub }) +
                    " \xB7 direto para agendamento"
                : "OS aberta a partir do or\xE7amento " + e.orc.trim()) +
                (moni ? " · conta Moni " + moni.conta + " · " + moni.nome : "") +
                (e.files && e.files.length
                  ? " · " + e.files.length + (e.files.length === 1 ? " anexo" : " anexos")
                  : ""),
            ),
          ],
        };
      var self = this,
        arquivos = (e.files || [])
          .filter(function (f) {
            return f && f.url;
          })
          .slice(0, 12);
      function concluir(anexos) {
        // o número é definido só agora: o envio dos anexos leva um tempo e outra OS pode ter entrado
        s.num = self.nextNum();
        if (anexos.length) s.anexos = anexos;
        self.setState({ cards: self.state.cards.concat([s]), newOs: null });
        self.showToast(
          "ok",
          "OS " +
            s.num +
            " aberta" +
            (r
              ? " e enviada para \u201CAguardando agendamento\u201D."
              : " em \u201C" + STAGES[0].name + "\u201D."),
        );
      }
      if (!arquivos.length) {
        concluir([]);
        return;
      }
      function aindaAberto() {
        return !!(self.state.newOs && self.state.newOs.k === e.k);
      }
      this.setNewOs({ enviando: true, err: "" });
      this.enviarAnexosOs(s.id, arquivos).then(
        function (anexos) {
          if (aindaAberto()) concluir(anexos);
        },
        function (err) {
          if (!aindaAberto()) return;
          self.setNewOs({
            enviando: false,
            err:
              "N\xE3o foi poss\xEDvel enviar os anexos: " +
              ((err && err.message) || "falha de rede") +
              " A OS n\xE3o foi aberta. Tente de novo ou remova os anexos.",
          });
        },
      );
    }
    openReq(e) {
      this.setState({ req: { id: e.id, rows: [{ qtd: "1", nome: "" }], obs: "", err: "" } });
    }
    setReq(e) {
      this.setState({ req: Object.assign({}, this.state.req, e) });
    }
    confirmReq() {
      var e = this.state.req,
        a = this.find(e.id),
        o = this.state.role,
        r = e.rows.filter(function (m) {
          return m.nome.trim();
        });
      if (!r.length) {
        this.setReq({ err: "Informe pelo menos um produto." });
        return;
      }
      if (
        r.some(function (m) {
          return !(parseInt(m.qtd, 10) > 0);
        })
      ) {
        this.setReq({ err: "Confira as quantidades." });
        return;
      }
      var s = r.map(function (m) {
          return it(parseInt(m.qtd, 10) + "x", m.nome.trim(), "pendente");
        }),
        d = s
          .map(function (m) {
            return m.qtd + " " + m.nome;
          })
          .join(", "),
        c = a.tecnico || o;
      ((a = Object.assign({}, a, {
        itens: a.itens.concat(s),
        hist: a.hist.concat([
          h(
            nowLabel(),
            c,
            "T\xE9cnico solicitou material: " +
              d +
              (e.obs.trim() ? " \xB7 " + e.obs.trim() : "") +
              " \xB7 OS volta para Separa\xE7\xE3o",
          ),
        ]),
      })),
        this.applyMove(
          a,
          1,
          o,
          "Em execu\xE7\xE3o \u2192 Em separa\xE7\xE3o (solicita\xE7\xE3o do t\xE9cnico)",
          { fromTecnico: !0 },
          { keepEquipe: !0 },
        ),
        this.setState({ req: null, openId: null }),
        this.showToast(
          "ok",
          "Solicita\xE7\xE3o enviada. A OS " +
            a.num +
            " voltou para \u201CEm separa\xE7\xE3o\u201D.",
        ));
    }
    openAddx(e) {
      this.setState({ addx: { id: e.id, qtd: "1", nome: "", origem: "", err: "", lista: null, listaErr: "", avisoOk: "" } });
    }
    // estoque do técnico da OS (bolsa Assist + equipe), para mostrar o saldo e gravar de onde o item saiu
    carregarEstoqueTec(id) {
      var e = this;
      fetch("/api/estoque/bolsa-os?os=" + encodeURIComponent(id), { credentials: "same-origin", headers: { "x-sgo": "1" } })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error((d && d.erro) || "erro"); return d; }); })
        .then(function (d) {
          if (e.state.addx && e.state.addx.id === id) e.setAddx({ lista: d.itens || [], listaErr: "" });
        })
        .catch(function () {
          if (e.state.addx && e.state.addx.id === id) e.setAddx({ lista: [], listaErr: "N\xE3o foi poss\xEDvel ler o estoque do t\xE9cnico agora." });
        });
    }
    achaEstoqueTec(addx) {
      var l = (addx && addx.lista) || [];
      var k = function (s) {
        return String(s || "").replace(/\s*\([^)]*\)\s*$/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      };
      var n = k(addx && addx.nome);
      if (!n) return null;
      var hit = null;
      l.forEach(function (x) {
        if (!hit && (k(x.nome) === n || (x.codigo && k(x.codigo) === n))) hit = x;
      });
      return hit;
    }
    setAddx(e) {
      this.setState({ addx: Object.assign({}, this.state.addx, e) });
    }
    confirmAddx() {
      var e = this.state.addx,
        a = this.find(e.id),
        o = this.state.role,
        r = parseInt(e.qtd, 10);
      if (!e.nome.trim()) {
        this.setAddx({ err: "Informe o produto." });
        return;
      }
      if (!r || r < 1) {
        this.setAddx({ err: "Informe a quantidade." });
        return;
      }
      if (!e.origem) {
        this.setAddx({ err: "Selecione de qual estoque o item saiu." });
        return;
      }
      var achado = e.origem === "tecnico" ? this.achaEstoqueTec(e) : null;
      if (e.origem === "tecnico") {
        if (e.lista == null) {
          this.setAddx({ err: "Aguarde: lendo o estoque do t\xE9cnico…" });
          return;
        }
        // aviso (não bloqueia): sem saldo o item não sai do estoque e a OS fica com "material sem baixa"
        var falta = !achado ? "n\xE3o est\xE1 no estoque do t\xE9cnico" : achado.livre < r ? "o t\xE9cnico tem s\xF3 " + Math.max(0, achado.livre) + " dispon\xEDvel" : "";
        var chaveAviso = e.nome.trim() + "|" + r;
        if (falta && e.avisoOk !== chaveAviso) {
          this.setAddx({
            avisoOk: chaveAviso,
            err: "Aten\xE7\xE3o: " + e.nome.trim() + " " + falta + ". Se confirmar, o item entra na OS mas fica como “material sem baixa” at\xE9 lan\xE7arem a sa\xEDda para a bolsa do t\xE9cnico. Clique em Confirmar de novo para lan\xE7ar assim mesmo.",
          });
          return;
        }
      }
      var s = {
          qtd: r + "x",
          nome: achado ? achado.nome : e.nome.trim(),
          st: "extra",
          prev: "",
          origem: e.origem,
          equipe: a.tecnico,
        },
        d =
          e.origem === "tecnico"
            ? "estoque do t\xE9cnico (" + (a.tecnico || "equipe") + ")"
            : "estoque da empresa";
      // grava de onde saiu: a baixa não depende de achar o produto pelo nome depois
      if (achado) {
        s.fonte = achado.fonte;
        s.pid = achado.pid;
        s.local_id = achado.local_id;
      }
      (this.patch(a.id, function (c) {
        return Object.assign({}, c, {
          itens: (Array.isArray(c.itens) ? c.itens : []).concat([s]),
          hist: (Array.isArray(c.hist) ? c.hist : []).concat([
            h(
              nowLabel(),
              o,
              "Item adicional: " +
                s.qtd +
                " " +
                s.nome +
                " \xB7 baixa no " +
                d +
                " \xB7 incluir no or\xE7amento",
            ),
          ]),
        });
      }),
        this.setState({ addx: null }),
        this.showToast(
          "ok",
          s.qtd + " " + s.nome + " inclu\xEDdo no OS " + a.num + " (saiu do " + d + ").",
        ));
    }
    removerExtra(id, idx) {
      var a = this.find(id),
        o = this.state.role,
        i = Number(idx);
      if (!a || !Number.isInteger(i) || i < 0) return;
      if (a.confPend) {
        this.showToast("err", "Confer\xEAncia j\xE1 enviada ao t\xE9cnico. N\xE3o d\xE1 para alterar itens adicionais agora.");
        return;
      }
      if (!(a.stage === 5 || a.stage === 6) && !(this.state.conf && this.state.conf.id === id)) {
        this.showToast("err", "S\xF3 \xE9 poss\xEDvel remover item adicional durante a execu\xE7\xE3o ou na confer\xEAncia.");
        return;
      }
      var itens = Array.isArray(a.itens) ? a.itens : [],
        alvo = itens[i];
      if (!alvo || alvo.st !== "extra") {
        this.showToast("err", "Esse item n\xE3o \xE9 um adicional que possa ser removido.");
        return;
      }
      var d =
        alvo.origem === "tecnico"
          ? "estoque do t\xE9cnico (" + (a.tecnico || "equipe") + ")"
          : "estoque da empresa";
      (this.patch(id, function (c) {
        var lista = Array.isArray(c.itens) ? c.itens : [],
          rem = lista[i];
        if (!rem || rem.st !== "extra") return c;
        return Object.assign({}, c, {
          itens: lista.filter(function (_t, n) {
            return n !== i;
          }),
          hist: (Array.isArray(c.hist) ? c.hist : []).concat([
            h(
              nowLabel(),
              o,
              "Item adicional removido (n\xE3o utilizado): " +
                rem.qtd +
                " " +
                rem.nome +
                " \xB7 " +
                d,
            ),
          ]),
        });
      }),
        this.showToast("ok", (alvo.qtd || "") + " " + alvo.nome + " removido da OS " + a.num + "."));
    }
    openConf(e) {
      var a = {};
      (e.itens.forEach(function (o, r) {
        o.st === "campo" && (a[r] = String(qn(o)));
      }),
        this.setState({ conf: { id: e.id, used: a, chkEst: !1, err: "" } }));
    }
    confirmConf() {
      var e = this.state.conf,
        a = this.find(e.id),
        o = this.state.role,
        r = null;
      if (
        (a.itens.forEach(function (v, A) {
          if (v.st === "campo") {
            var O = parseInt(e.used[A], 10);
            (isNaN(O) || O < 0 || O > qn(v)) && (r = v.nome);
          }
        }),
        r)
      ) {
        this.setState({
          conf: Object.assign({}, e, {
            err:
              "Quantidade usada inv\xE1lida em \u201C" +
              r +
              "\u201D. Use de 0 at\xE9 o que saiu; o excedente entra como item adicional.",
          }),
        });
        return;
      }
      if (!e.chkEst) {
        this.setState({
          conf: Object.assign({}, e, {
            err: "Marque a confer\xEAncia do Estoque para enviar ao t\xE9cnico.",
          }),
        });
        return;
      }
      var s = [],
        d = a.itens.map(function (v, A) {
          if (v.st !== "campo") return v;
          var O = parseInt(e.used[A], 10),
            x = qn(v) - O;
          return (
            x > 0 && s.push(x + "x " + v.nome),
            Object.assign({}, v, { st: "aplicado", usado: O, dev: x })
          );
        }),
        c = d.filter(function (v) {
          return v.st === "extra";
        }),
        m =
          (s.length ? "devolver ao estoque da empresa: " + s.join(", ") : "nada a devolver") +
          (c.length
            ? " \xB7 " +
              c.length +
              (c.length === 1 ? " item adicional" : " itens adicionais") +
              " p/ incluir no or\xE7amento"
            : ""),
        l = {
          itens: d,
          resumo: m,
          devs: s.length,
          estoque: "Estoque \xB7 " + nowLabel(),
          quando: nowLabel(),
          contest: null,
        };
      (this.patch(a.id, function (v) {
        return Object.assign({}, v, {
          confPend: l,
          hist: v.hist.concat([
            h(
              nowLabel(),
              "Estoque",
              "Confer\xEAncia do Estoque: " +
                m +
                " \xB7 enviada ao app da " +
                (v.tecnico || "equipe") +
                " para aceite",
            ),
          ]),
        });
      }),
        this.setState({ conf: null }),
        this.showToast(
          "ok",
          "Confer\xEAncia do Estoque registrada. Aguardando o aceite da " +
            (a.tecnico || "equipe") +
            " no app para marcar a OS " +
            a.num +
            " como Executado.",
        ));
    }
    techAcceptConf(e) {
      var a = this.find(e),
        o = a.confPend,
        r = a.tecnico || "T\xE9cnico",
        s = { estoque: o.estoque, tecnico: r + " (app) \xB7 " + nowLabel() };
      ((a = Object.assign({}, a, {
        itens: o.itens,
        confBy: s,
        confPend: null,
        hist: a.hist.concat([
          h(
            nowLabel(),
            r,
            "T\xE9cnico aceitou a confer\xEAncia no app" +
              (o.devs ? " \xB7 devolu\xE7\xE3o ao estoque confirmada" : ""),
          ),
        ]),
      })),
        this.applyMove(a, 6, r, "Em execu\xE7\xE3o \u2192 Executado"),
        this.showToast(
          "ok",
          "A " + r + " aceitou a confer\xEAncia no app. OS " + a.num + " executada.",
        ));
    }
    techContestConf(e) {
      var a = this.find(e),
        o = a.tecnico || "T\xE9cnico",
        r = "Quantidade usada diferente do lan\xE7ado pelo Estoque";
      (this.patch(e, function (s) {
        return Object.assign({}, s, {
          confPend: null,
          confContest: r,
          hist: s.hist.concat([
            h(nowLabel(), o, "T\xE9cnico n\xE3o concordou com a confer\xEAncia no app: " + r),
          ]),
        });
      }),
        this.showToast(
          "err",
          "A " +
            o +
            " n\xE3o concordou com a confer\xEAncia da OS " +
            a.num +
            ". O Estoque precisa refazer.",
        ));
    }
    openExec(e) {
      this.setState({
        exec: {
          id: e.id,
          equipe: e.tecnico || "",
          pre: e.tecnico || "",
          auxiliar: e.auxiliar || "",
          err: "",
        },
      });
    }
    confirmExec() {
      var e = this.state.exec,
        a = this.find(e.id);
      if (!e.equipe) {
        this.setState({ exec: Object.assign({}, e, { err: "Selecione a equipe t\xE9cnica." }) });
        return;
      }
      var o = e.auxiliar || null,
        r = tecId(e.equipe),
        s = o ? " + auxiliar " + o : "",
        d = this.state.role,
        c = e.pre && e.pre !== e.equipe ? " (trocada de " + e.pre + ")" : "";
      if (!a.itens.length) {
        (this.applyMove(
          a,
          5,
          d,
          "Agendado \u2192 Em execu\xE7\xE3o \xB7 " +
            e.equipe +
            s +
            c +
            " (sem material: n\xE3o precisa de OK no app)",
          { tecnico: e.equipe, tecnicoId: r, auxiliar: o, ci: null, co: null },
        ),
          this.setState({ exec: null }),
          this.showToast(
            "ok",
            "OS " +
              a.num +
              " sem material: foi direto para \u201CEm execu\xE7\xE3o\u201D com a " +
              e.equipe +
              ". Aguardando check-in no local.",
          ));
        return;
      }
      var m = { equipe: e.equipe, tecnicoId: r, quando: nowLabel(), troca: c, div: null };
      (this.patch(a.id, function (l) {
        return Object.assign({}, l, {
          tecnico: e.equipe,
          tecnicoId: r,
          auxiliar: o,
          envio: m,
          hist: l.hist.concat([
            h(
              m.quando,
              d,
              "OS enviada ao app da " +
                e.equipe +
                s +
                c +
                " \xB7 aguardando o t\xE9cnico conferir e dar OK",
            ),
          ]),
        });
      }),
        this.setState({ exec: null }),
        this.showToast(
          "ok",
          "OS " +
            a.num +
            " enviada ao app da " +
            e.equipe +
            ". Ela entra em execu\xE7\xE3o quando o t\xE9cnico conferir e der OK.",
        ));
    }
    checkIn(e) {
      var a = this.find(e),
        o = Date.now();
      (this.patch(e, function (r) {
        return Object.assign({}, r, {
          ci: o,
          hist: r.hist.concat([
            h(nowLabel(), r.tecnico || "T\xE9cnico", "Check-in no local da OS"),
          ]),
        });
      }),
        this.showToast(
          "ok",
          "Check-in da " + (a.tecnico || "equipe") + " na OS " + a.num + " \xE0s " + hm(o) + ".",
        ));
    }
    checkOut(e) {
      var a = this.find(e),
        o = Date.now();
      (this.patch(e, function (r) {
        return Object.assign({}, r, {
          co: o,
          rel: r.rel || {
            texto:
              "Resolu\xE7\xE3o enviada pelo app (simula\xE7\xE3o): servi\xE7o executado e testado com o cliente.",
            fotos: ["foto_antes.jpg", "foto_depois.jpg"],
          },
          hist: r.hist.concat([
            h(nowLabel(), r.tecnico || "T\xE9cnico", "Resolu\xE7\xE3o e fotos enviadas pelo app"),
            h(
              nowLabel(),
              r.tecnico || "T\xE9cnico",
              "Check-out da OS \xB7 " + dur(r.ci, o, r.pausaMs) + " no local",
            ),
          ]),
        });
      }),
        this.showToast("ok", "Check-out na OS " + a.num + ": " + dur(a.ci, o, a.pausaMs) + " no local."));
    }
    techOk(e) {
      var a = this.find(e),
        o = a.envio,
        r = this.state.role,
        // item "extra" já saiu do estoque do próprio técnico: não conta como material da empresa
        s = a.itens.filter(function (c) {
          return !(c && c.st === "extra");
        }).length,
        d = [
          h(
            nowLabel(),
            o.equipe,
            "T\xE9cnico conferiu " +
              (s ? s + (s === 1 ? " item" : " itens") : "a OS") +
              " e deu OK no app",
          ),
        ];
      (s &&
        d.push(
          h(
            nowLabel(),
            o.equipe,
            "Sa\xEDda de material: " +
              s +
              (s === 1 ? " item" : " itens") +
              " do estoque \u2192 estoque da " +
              o.equipe,
          ),
        ),
        (a = Object.assign({}, a, { hist: a.hist.concat(d) })),
        this.applyMove(
          a,
          5,
          o.equipe,
          "Agendado \u2192 Em execu\xE7\xE3o \xB7 " + o.equipe + (o.troca || ""),
          {
            tecnico: o.equipe,
            envio: null,
            ci: null,
            co: null,
            itens: a.itens.map(function (c) {
              return c && c.st === "extra" ? c : it(c.qtd, c.nome, "campo");
            }),
          },
        ),
        this.showToast(
          "ok",
          "A " +
            o.equipe +
            " deu OK no app. OS " +
            a.num +
            " em execu\xE7\xE3o" +
            (s ? " e material baixado do estoque para a equipe." : "."),
        ));
    }
    techDiv(e) {
      var a = this.find(e),
        o = a.envio,
        r = a.itens.length
          ? "1x " + a.itens[a.itens.length - 1].nome + " n\xE3o veio na separa\xE7\xE3o"
          : "Endere\xE7o da OS diferente do informado pelo cliente";
      (this.patch(e, function (s) {
        return Object.assign({}, s, {
          envio: Object.assign({}, o, { div: r }),
          hist: s.hist.concat([
            h(nowLabel(), o.equipe, "T\xE9cnico reportou diverg\xEAncia no app: " + r),
          ]),
        });
      }),
        this.showToast(
          "err",
          "A " + o.equipe + " reportou diverg\xEAncia na OS " + a.num + ": " + r + ".",
        ));
    }
    resendApp(e) {
      var a = this.find(e),
        o = this.state.role;
      (this.patch(e, function (r) {
        return Object.assign({}, r, {
          envio: Object.assign({}, r.envio, { div: null, quando: nowLabel() }),
          hist: r.hist.concat([
            h(
              nowLabel(),
              o,
              "Diverg\xEAncia tratada \xB7 OS reenviada ao app da " + r.envio.equipe,
            ),
          ]),
        });
      }),
        this.showToast("ok", "OS " + a.num + " reenviada ao t\xE9cnico."));
    }
    cancelApp(e) {
      var a = this.find(e),
        o = this.state.role;
      (this.patch(e, function (r) {
        return Object.assign({}, r, {
          envio: null,
          hist: r.hist.concat([
            h(nowLabel(), o, "Envio ao app da " + r.envio.equipe + " cancelado"),
          ]),
        });
      }),
        this.showToast(
          "ok",
          "Envio da OS " + a.num + " cancelado. Ela segue em \u201CAgendado\u201D.",
        ));
    }
    decorate(e) {
      var a = this,
        o = this.state.role,
        r = this.isAdmin(),
        itens = Array.isArray(e.itens) ? e.itens : [],
        s = itens.length,
        d = itens.filter(function (S) {
          return S && (S.st === "separado" || S.st === "chegou");
        }).length,
        c = itens.filter(function (S) {
          return S && S.st === "comprar";
        }).length,
        m = itens.filter(function (S) {
          return S && S.st === "comprado";
        }),
        l = itens.filter(function (S) {
          return S && (S.st === "pendente" || S.st === "recebido");
        }).length,
        v = itens.filter(function (S) {
          return S && S.st === "recebido";
        }).length,
        A = isoOf(TODAY),
        O =
          e.stage === 2
            ? m.filter(function (S) {
                return S.prev && S.prev <= A;
              })
            : [],
        x = m.reduce(function (S, L) {
          return L.prev && L.prev > S ? L.prev : S;
        }, ""),
        n,
        M = "chip";
      e.tipo === "visita"
        ? ((n = "Sem material (or\xE7amento)"), (M = "chip"))
        : isDirect(e) && s === 0
          ? ((n = "Sem material"), (M = "chip"))
          : e.stage === 0
            ? (n = s + (s === 1 ? " item na OS" : " itens na OS"))
            : e.stage === 1
              ? ((n =
                  d +
                  "/" +
                  s +
                  " separados" +
                  (c ? " \xB7 " + c + " a comprar" : "") +
                  (l ? " \xB7 " + l + " a separar" : "")),
                (M = c || l ? "chip chip-warn" : "chip chip-ok"))
              : e.stage === 2
                ? ((n = c
                    ? c + " a comprar" + (m.length ? " \xB7 " + m.length + " aguardando" : "")
                    : m.length +
                      (m.length === 1 ? " item aguardando chegada" : " itens aguardando chegada")),
                  (M = "chip chip-warn"))
                : e.stage >= 5
                  ? ((n = e.stage === 5 ? "Material com a equipe" : "Material conferido"),
                    (M = e.stage === 5 ? "chip" : "chip chip-ok"))
                  : ((n = "Materiais completos"), (M = "chip chip-ok"));
      var stageInfo = STAGES[e.stage] || STAGES[0],
        z = stageInfo.mover,
        I = !!e.pending,
        q = e.stage === 4 && e.envio ? e.envio : null,
        proximo = e.stage < LAST ? e.stage + 1 : e.stage,
        y =
          !I &&
          !q &&
          !e.confPend &&
          !(e.stage === 5 && !e.co) &&
          e.stage < LAST &&
          e.stage !== 2 &&
          podeMoverOsCliente(e.stage, proximo, o),
        T,
        tst = testeInfo(e),
        podeT = !I && e.stage === 6 && a.podeTeste(e),
        levItens = e.lev && Array.isArray(e.lev.itens) ? e.lev.itens : [],
        orcsChip = levsDaCard(e),
        nOrcChip = orcsChip.reduce(function (s, q) {
          return s + q.itens.length;
        }, 0),
        pendingToName =
          I && e.pending && STAGES[e.pending.to] ? STAGES[e.pending.to].name : "";
      return (
        I
          ? (T = "Travado")
          : tst
            ? (T = "Em teste")
          : e.stage === LAST
            ? (T = "No faturamento")
            : q
              ? (T = q.div ? "Diverg\xEAncia no app" : "Com o t\xE9cnico (app)")
              : e.stage === 5 && !e.co
                ? (T = e.ci ? "Em atendimento" : "A caminho")
                : e.confPend
                  ? (T = "Aceite do t\xE9cnico")
                  : e.stage === 2 && !c
                    ? (T = "Aguardando material")
                    : z === o
                      ? (T = "Com voc\xEA")
                      : (T = "Com " + z),
        Object.assign({}, e, {
          itens: itens,
          agenda: agLabel(e),
          emTeste: !!tst,
          testeLabel: tst ? tst.label : "",
          testeMotivo: tst ? tst.motivo : "",
          testeMoni: tst ? tst.moniTxt : "",
          testeCor: tst ? tst.cor : "",
          testePct: tst ? Math.round(tst.frac * 100) : 0,
          testeNivel: tst ? tst.nivel : "",
          testeAte: tst ? tst.ate : "",
          testeDesde: tst ? tst.desde : "",
          testePor: tst ? tst.por : "",
          canTeste: podeT && !tst,
          canTesteEdit: podeT && !!tst,
          colocarTeste: function () {
            a.abrirTeste(e.id, "novo");
          },
          prorrogarTeste: function () {
            a.abrirTeste(e.id, "prorrogar");
          },
          tirarTeste: function () {
            a.tirarTeste(e.id);
          },
          hasExtras: itens.some(function (S) {
            return S && S.st === "extra";
          }),
          extrasLabel: (function () {
            var S = itens.filter(function (L) {
              return L && L.st === "extra";
            }).length;
            return (
              "+" + S + (S === 1 ? " adicional" : " adicionais") + " \xB7 incluir no or\xE7amento"
            );
          })(),
          tecLabel: e.tecnico ? (e.stage === 4 ? comAux(e) + " \xB7 reservada" : comAux(e)) : "",
          matLabel: n,
          matCls: M,
          hasPrev: e.stage === 2,
          prevLabel: O.length
            ? O.some(function (S) {
                return S.prev < A;
              })
              ? "Previs\xE3o vencida \xB7 confirmar chegada"
              : "Chega hoje \xB7 confirmar chegada"
            : x
              ? "Chega at\xE9 " + dm(x)
              : "Sem previs\xE3o",
          prevCls: O.length ? "chip chip-late" : "chip chip-warn",
          isLate: O.length > 0,
          fromCompras: e.stage === 1 && !!e.fromCompras,
          fromTecnico: e.stage === 1 && !!e.fromTecnico,
          fromTecnicoLabel: "Solicitado pelo t\xE9cnico" + (e.tecnico ? " \xB7 " + e.tecnico : ""),
          tipoLabel: tipoShort(e),
          hasLevChip: e.tipo === "visita" && (orcsChip.length > 0 || !!e.lev || e.stage === 5),
          levChip:
            e.tipo === "visita" && e.stage >= 6 && (orcsChip.length || e.lev) && !e.ticketCom
              ? orcsChip.length > 1
                ? orcsChip.length + " or\xE7amentos no CRM do Comercial"
                : "Orçamento no CRM do Comercial"
              : e.ticketCom
                ? "Or\xE7amento no Comercial \xB7 " + e.ticketCom
                : orcsChip.length > 1
                  ? orcsChip.length + " or\xE7amentos \xB7 " + nOrcChip + (nOrcChip === 1 ? " item" : " itens")
                  : orcsChip.length || e.lev
                    ? "Or\xE7amento: " +
                      (nOrcChip || levItens.length) +
                      ((nOrcChip || levItens.length) === 1 ? " item levantado" : " itens levantados")
                    : "Or\xE7amento ainda n\xE3o inclu\xEDdo",
          tipoCls: "tipo tipo-" + e.tipo,
          fromComprasLabel: "Voltou de compras \xB7 separar " + v + (v === 1 ? " item" : " itens"),
          prevMax: x,
          hasTec: !!e.tecnico && e.stage >= 4,
          hasEstPend: !!a.estPendTxt(e.id),
          estPendChip: "Material sem baixa no estoque do t\xE9cnico",
          hasSite: e.stage === 5 || (e.stage === 6 && !!e.co),
          siteChip: e.confPend
            ? "Confer\xEAncia: aguardando aceite do t\xE9cnico no app"
            : e.confContest && e.stage === 5
              ? "T\xE9cnico contestou a confer\xEAncia"
              : e.co
                ? "Check-out " + hm(e.co) + " \xB7 " + dur(e.ci, e.co, e.pausaMs) + " no local"
                : e.ci
                  ? "No local desde " + hm(e.ci)
                  : itens.length
                    ? "Com o material \xB7 aguardando check-in"
                    : "Aguardando check-in",
          siteCls:
            "chip " +
            (e.confPend
              ? "chip-info"
              : e.confContest && e.stage === 5
                ? "chip-late"
                : e.co
                  ? "chip-ok"
                  : e.ci
                    ? "chip-lock"
                    : "chip-info"),
          isPending: I,
          pendingTo: pendingToName,
          adminPending: I && r,
          drag: I || a.soConsulta() ? "false" : "true",
          cls:
            "card" +
            (e.stage === LAST ? " card-done" : "") +
            (tst ? " card-teste card-teste-" + tst.nivel : "") +
            (I
              ? " card-pending"
              : q
                ? q.div
                  ? " card-div"
                  : " card-app"
                : O.length
                  ? " card-late"
                  : ""),
          hasApp: !!q,
          appChip: q
            ? q.div
              ? "Diverg\xEAncia reportada pelo t\xE9cnico"
              : "No app da " + q.equipe + " \xB7 aguardando OK"
            : "",
          appChipCls: "chip " + (q && q.div ? "chip-late" : "chip-info"),
          canAdvance: y,
          advLabel:
            e.stage === 4
              ? "Enviar ao t\xE9cnico"
              : e.stage === 1
                ? c
                  ? "Enviar p/ compras"
                  : l
                    ? "Liberar"
                    : "Material separado"
                : e.stage === 3
                  ? "Agendar"
                  : e.stage === 4
                    ? "Enviar ao t\xE9cnico"
                    : e.stage === 5
                      ? e.tipo === "visita"
                        ? "Concluir visita"
                        : "Conferir e concluir"
                      : e.stage === 6
                        ? "Finalizar"
                        : "Avan\xE7ar",
          nextName:
            e.stage === 1 && !c && !l
              ? STAGES[3].name
              : e.stage < LAST
                ? STAGES[e.stage + 1].name
                : "",
          waitLabel: T,
          advance: function () {
            a.tryMove(e.id, e.stage + 1);
          },
          approve: function () {
            a.approve(e.id);
          },
          reject: function () {
            a.reject(e.id);
          },
          open: function () {
            a.setState({ openId: e.id, openAba: "detalhes" });
          },
          onDragStart: function (S) {
            if (a.soConsulta()) {
              S.preventDefault();
              a.avisoConsulta();
              return;
            }
            a.dragId = e.id;
            try {
              ((S.dataTransfer.effectAllowed = "move"), S.dataTransfer.setData("text/plain", e.id));
            } catch {}
          },
          onDragEnd: function () {
            ((a.dragId = null), a.state.over !== null && a.setState({ over: null }));
          },
        })
      );
    }
    definirEmpresaMensal(id, emp) {
      var nomes = { angela: "Angela", ancora: "Âncora", belfer: "Belfer" };
      if (!nomes[emp]) return;
      var quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        if (r.omieEmpresaMensal === emp) return r;
        return Object.assign({}, r, {
          omieEmpresaMensal: emp,
          hist: (r.hist || []).concat([h(nowLabel(), quem, "Empresa da mensalidade: " + nomes[emp])]),
        });
      });
    }
    definirSub(id, sub, cats) {
      if (!sub || !sub.id) return;
      var quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        var ja = {};
        (r.checks || []).forEach(function (ch) {
          if (ch.checklistId) ja[ch.checklistId] = 1;
        });
        var novos = (cats || [])
          .filter(function (c) {
            return c && c.id && !ja[c.id];
          })
          .map(function (cat) {
            var itens = (cat.itens || []).map(ckItemDaOs);
            return {
              id: "ck" + Math.random().toString(36).slice(2, 10),
              checklistId: cat.id,
              nome: cat.nome,
              status: "pendente",
              obs: "",
              itens: itens,
            };
          });
        var hist = (r.hist || []).concat([
          h(
            nowLabel(),
            quem,
            "Subproblema: " + (sub.problema ? sub.problema + " · " : "") + sub.nome,
          ),
        ]);
        novos.forEach(function (n) {
          hist.push(h(nowLabel(), quem, "Checklist vinculado: " + n.nome));
        });
        return Object.assign({}, r, {
          subproblema: { id: sub.id, nome: sub.nome, problema: sub.problema || "" },
          checks: (r.checks || []).concat(novos),
          hist: hist,
        });
      });
      this.showToast(
        "ok",
        novos.length ? "Subproblema definido e checklist vinculado." : "Subproblema definido.",
      );
    }
    obsDoCheck(id, ckId, obs) {
      var texto = String(obs || "").slice(0, 2000);
      this.patch(id, function (r) {
        var checks = (r.checks || []).map(function (ch) {
          if (ch.id !== ckId) return ch;
          var feito =
            (ch.itens || []).length > 0 &&
            (ch.itens || []).every(function (it) {
              return ckItemOk(it, r);
            }) &&
            texto.trim();
          return Object.assign({}, ch, { obs: texto, status: feito ? "feito" : "pendente" });
        });
        return Object.assign({}, r, { checks: checks });
      });
    }
    pausarOs(id, motivo) {
      var c = this.find(id),
        m = String(motivo || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 300);
      if (!c) return;
      if (c.stage !== 5 || c.co) {
        this.showToast("err", "Só dá para pausar uma OS em execução, antes do check-out.");
        return;
      }
      if (c.pausa) {
        this.showToast("err", "Esta OS já está pausada.");
        return;
      }
      if (m.length < 3) {
        this.showToast("err", "Informe o motivo da pausa.");
        return;
      }
      var quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        return Object.assign({}, r, {
          pausa: { em: Date.now(), motivo: m, por: quem },
          hist: (r.hist || []).concat([h(nowLabel(), quem, "OS pausada · " + m)]),
        });
      });
      this.showToast("ok", "OS " + c.num + " pausada.");
    }
    retomarOs(id) {
      var c = this.find(id);
      if (!c || !c.pausa) return;
      var quem = (EU && EU.nome) || "Assistência",
        mot = c.pausa.motivo ? " · " + c.pausa.motivo : "";
      this.patch(id, function (r) {
        var agora = Date.now();
        return Object.assign({}, r, {
          pausa: null,
          pausaMs: pausaTotalMs(r, agora),
          hist: (r.hist || []).concat([h(nowLabel(), quem, "OS retomada" + mot + " (parada " + pausaDurTxt(pausaTrechoMs(r, agora)) + ")")]),
        });
      });
      this.showToast("ok", "OS " + c.num + " retomada.");
    }
    excluirOs(id) {
      var e = this,
        c = this.find(id);
      if (!c) return;
      if (c.stage >= 7) {
        this.showToast("err", "OS finalizada não pode ser excluída.");
        return;
      }
      fetch("/api/os/" + encodeURIComponent(id), {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "x-sgo": "1" },
      })
        .then(function (r) {
          return r.json().then(function (d) {
            return { s: r.status, d: d };
          });
        })
        .then(function (r) {
          if (r.s !== 200) {
            e.showToast("err", (r.d && r.d.erro) || "Não foi possível excluir a OS.");
            return;
          }
          (e.setState(function (s) {
            return {
              cards: s.cards.filter(function (x) {
                return x.id !== id;
              }),
              openId: s.openId === id ? null : s.openId,
            };
          }),
            e.showToast("ok", "OS " + c.num + " excluída."));
        })
        .catch(function () {
          e.showToast("err", "Não foi possível excluir a OS.");
        });
    }
    anexarCheck(id, cat) {
      var c = this.find(id);
      if (!c || !cat) return;
      if (c.stage >= 7) {
        this.showToast("err", "OS finalizada.");
        return;
      }
      if (
        (c.checks || []).some(function (ch) {
          return ch.checklistId === cat.id;
        })
      ) {
        this.showToast("err", "Esse checklist já está na OS.");
        return;
      }
      var itens = (cat.itens || [])
        .map(ckItemDaOs)
        .filter(function (it) {
          return it.rotulo;
        });
      if (!itens.length) {
        this.showToast("err", "Checklist sem itens.");
        return;
      }
      var inst = {
          id: "ck" + Math.random().toString(36).slice(2, 10),
          checklistId: cat.id,
          nome: cat.nome,
          status: "pendente",
          obs: "",
          itens: itens,
        },
        quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        return Object.assign({}, r, {
          checks: (r.checks || []).concat([inst]),
          hist: (r.hist || []).concat([h(nowLabel(), quem, "Checklist vinculado: " + cat.nome)]),
        });
      });
      this.showToast("ok", "Checklist " + cat.nome + " vinculado.");
    }
    tirarCheck(id, ckId) {
      var c = this.find(id),
        ch = ((c && c.checks) || []).filter(function (x) {
          return x.id === ckId;
        })[0];
      if (!ch) return;
      if (ch.status === "feito") {
        this.showToast("err", "Não é possível remover um checklist já preenchido.");
        return;
      }
      var quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        return Object.assign({}, r, {
          checks: (r.checks || []).filter(function (x) {
            return x.id !== ckId;
          }),
          hist: (r.hist || []).concat([h(nowLabel(), quem, "Checklist removido: " + ch.nome)]),
        });
      });
    }
    marcarCheck(id, ckId, itemId, resultado, obs) {
      if (resultado !== "ok" && resultado !== "nok" && resultado !== "na") return;
      var quem = (EU && EU.nome) || "Assistência";
      this.patch(id, function (r) {
        var nome = "",
          virou = !1;
        var checks = (r.checks || []).map(function (ch) {
          if (ch.id !== ckId) return ch;
          nome = ch.nome || "";
          var itens = (ch.itens || []).map(function (it) {
            return it.id === itemId
              ? Object.assign({}, it, {
                  resultado: resultado,
                  obs: obs != null ? String(obs).slice(0, 500) : it.obs || "",
                })
              : it;
          });
          var feito =
            itens.length > 0 &&
            itens.every(function (it) {
              return ckItemOk(it, r);
            }) &&
            String(ch.obs || "").trim();
          virou = feito && ch.status !== "feito";
          return Object.assign({}, ch, {
            itens: itens,
            status: feito ? "feito" : "pendente",
            por: feito ? quem : null,
            em: feito ? Date.now() : null,
          });
        });
        var hist = r.hist || [];
        if (virou) hist = hist.concat([h(nowLabel(), quem, "Checklist preenchido: " + nome)]);
        return Object.assign({}, r, { checks: checks, hist: hist });
      });
    }
    /* Foto que o técnico esqueceu: o escritório inclui na resolução ou no item do checklist. */
    incluirFotos(id, destino, fileList) {
      var self = this;
      if (self.soConsulta && self.soConsulta()) return self.avisoConsulta();
      var files = fileList ? Array.prototype.slice.call(fileList, 0, 8) : [];
      if (!files.length || self._fotoBusy) return;
      var c = this.find(id);
      if (!c) return;
      var chave = destino && destino.tipo === "check" ? "check:" + destino.ckId + ":" + destino.itemId : "rel";
      self._fotoBusy = true;
      self.setState({ fotoBusy: chave });
      function fim() {
        self._fotoBusy = false;
        self.setState({ fotoBusy: "" });
      }
      self.filesToAnexos(files, function (ok, recusados) {
        if (!ok.length) {
          fim();
          self.showToast("err", recusados ? "Só imagens podem ser incluídas." : "Nenhuma foto para incluir.");
          return;
        }
        self
          .enviarAnexosOs(id, ok)
          .then(function (anexos) {
            var quem = (EU && EU.nome) || "Assistência";
            self.patch(id, function (r) {
              if (!destino || destino.tipo !== "check") {
                var rel = r.rel && typeof r.rel === "object" ? Object.assign({}, r.rel) : { texto: "" };
                var fotos = Array.isArray(rel.fotos) ? rel.fotos.slice() : [];
                anexos.forEach(function (a) {
                  if (fotos.indexOf(a.url) < 0) fotos.push(a.url);
                });
                rel.fotos = fotos.slice(0, 30);
                return Object.assign({}, r, {
                  rel: rel,
                  hist: (r.hist || []).concat([
                    h(nowLabel(), quem, "Foto incluída na resolução pelo escritório (" + anexos.length + ")"),
                  ]),
                });
              }
              var checks = (r.checks || []).map(function (ch) {
                if (ch.id !== destino.ckId) return ch;
                return Object.assign({}, ch, {
                  itens: (ch.itens || []).map(function (it) {
                    if (it.id !== destino.itemId) return it;
                    var fotos = Array.isArray(it.fotos) ? it.fotos.slice() : [];
                    anexos.forEach(function (a) {
                      var m = String(a.url).match(/\/([a-z0-9-]{8,40})\.jpg$/i);
                      if (m && fotos.indexOf(m[1]) < 0) fotos.push(m[1]);
                    });
                    return Object.assign({}, it, { fotos: fotos.slice(0, 30) });
                  }),
                });
              });
              return Object.assign({}, r, {
                checks: checks,
                hist: (r.hist || []).concat([
                  h(nowLabel(), quem, "Foto incluída no checklist pelo escritório (" + anexos.length + ")"),
                ]),
              });
            });
            self.showToast("ok", anexos.length === 1 ? "Foto incluída." : anexos.length + " fotos incluídas.");
          })
          .catch(function (err) {
            self.showToast("err", (err && err.message) || "Não foi possível enviar a foto.");
          })
          .then(fim);
      });
    }
    renderVals() {
      var e = this,
        a = this.state.role,
        o = this.isAdmin(),
        r = (this.state.q || "").trim().toLowerCase(),
        s = this.state.tipoF,
        sitF = this.state.sitF || (this.state.soMoni ? "moni" : "all"),
        d = this.state.cards.filter(function (t) {
          if (s !== "all" && t.tipo !== s) return !1;
          if (sitF === "pausada" && !t.pausa) return !1;
          if (sitF === "moni" && !(t.moni && t.moni.conta)) return !1;
          if (sitF === "atend" && !(t.stage === 5 && t.ci && !t.co && !t.pausa)) return !1;
          if (sitF === "app" && !(t.stage === 4 && t.envio && !t.envio.div)) return !1;
          return r
            ? (t.num + " " + t.cliente + " " + t.cidade + " " + t.servico + " " + (t.obs || "") + " " + tipoLabel(t))
                .toLowerCase()
                .indexOf(r) >= 0
            : !0;
        }),
        c = this.dragId ? this.find(this.dragId) : null,
        m = 0,
        l = STAGES.map(function (t, i) {
          var b = d
            .filter(function (g) {
              return g.stage === i && !(i === LAST && fechadaCli(g));
            })
            .map(function (g) {
              return e.decorate(g);
            });
          (podeMoverOsCliente(i, i < LAST ? i + 1 : i, a) || (o && t.mover)) &&
            (m += b.filter(function (g) {
              return !g.isPending;
            }).length);
          var p = e.state.over === i,
            w = p && c && i < c.stage;
          return {
            step: i + 1,
            name: t.name,
            hint: t.hint,
            moverLabel:
              i === 2
                ? "Compras compra \xB7 Estoque d\xE1 entrada"
                : i === 6
                  ? "Quem move: Assist\xEAncia ou Estoque (conferir)"
                  : t.mover
                    ? "Quem move: " + t.mover
                    : "Fim do fluxo \xB7 faturamento",
            count: b.length,
            cards: b,
            empty: b.length === 0,
            hasMore: !1,
            lanes:
              i === 2 && b.length
                ? [
                    (function () {
                      var g = b.filter(function (C) {
                        return (C.itens || []).some(function (k) {
                          return k && k.st === "comprar";
                        });
                      });
                      return {
                        hasTitle: !0,
                        title: "A comprar",
                        count: g.length,
                        cls: "lane lane-first",
                        cards: g,
                        emptyLane: g.length === 0,
                        emptyText: "Nada a comprar",
                      };
                    })(),
                    (function () {
                      var g = b.filter(function (C) {
                        return !(C.itens || []).some(function (k) {
                          return k && k.st === "comprar";
                        });
                      });
                      return {
                        hasTitle: !0,
                        title: "Comprado \xB7 aguardando chegada",
                        count: g.length,
                        cls: "lane",
                        cards: g,
                        emptyLane: g.length === 0,
                        emptyText: "Nenhuma OS aguardando material",
                      };
                    })(),
                  ]
                : [{ hasTitle: !1, cards: b, emptyLane: !1 }],
            _fin: i === LAST,
            cls:
              "col" +
              (podeMoverOsCliente(i, i < LAST ? i + 1 : i, a) ? " col-mine" : "") +
              (w ? " col-back" : p ? " col-over" : ""),
            onDragOver: function (g) {
              (g.preventDefault(), e.state.over !== i && e.setState({ over: i }));
            },
            onDrop: function (g) {
              g.preventDefault();
              var C = e.dragId;
              ((e.dragId = null), C ? e.tryMove(C, i) : e.setState({ over: null }));
            },
          };
        });
      (function () {
        var t = l[LAST],
          i = isoOf(mondayOf(TODAY)),
          b = t.cards.slice().sort(function (k, Me) {
            return (Me.finDate || "") < (k.finDate || "") ? -1 : 1;
          }),
          p = b.filter(function (k) {
            return (k.finDate || "") >= i;
          }),
          w = b.filter(function (k) {
            return (k.finDate || "") < i;
          }),
          g = e.state.showAllFin || !!r,
          C = g ? b : p;
        ((t.lanes = [
          {
            hasTitle: !0,
            title: "Esta semana",
            count: p.length,
            cls: "lane lane-first",
            cards: p,
            emptyLane: p.length === 0,
            emptyText: "Nenhuma OS finalizada nesta semana",
          },
        ]),
          g &&
            w.length &&
            t.lanes.push({
              hasTitle: !0,
              title: "Semanas anteriores",
              count: w.length,
              cls: "lane",
              cards: w,
              emptyLane: !1,
            }),
          (t.empty = !1),
          (t.hasMore = w.length > 0 && !r),
          (t.moreExpanded = e.state.showAllFin ? "true" : "false"),
          (t.moreLabel = e.state.showAllFin
            ? "Ver menos"
            : "Ver mais (" + w.length + (w.length === 1 ? " anterior)" : " anteriores)")),
          (t.toggleMore = function () {
            e.setState({ showAllFin: !e.state.showAllFin });
          }),
          t.cards.length ||
            ((t.lanes = [{ hasTitle: !1, cards: [], emptyLane: !1 }]),
            (t.empty = !0),
            (t.hasMore = !1)));
      })();
      /* Coluna 7.1 · OS em teste: sai da coluna Executado, ordenada pelo prazo mais próximo */
      (function () {
        var ex = l[6],
          todos = ex.cards,
          normais = todos.filter(function (k) {
            return !k.emTeste;
          }),
          teste = todos
            .filter(function (k) {
              return k.emTeste;
            })
            .sort(function (k, j) {
              return k.testeAte < j.testeAte ? -1 : k.testeAte > j.testeAte ? 1 : 0;
            }),
          venc = teste.filter(function (k) {
            return k.testeNivel === "venc";
          }).length,
          dropEx = ex.onDrop;
        ex.cards = normais;
        ex.count = normais.length;
        ex.empty = normais.length === 0;
        ex.lanes = [{ hasTitle: !1, cards: normais, emptyLane: !1 }];
        ex.onDrop = function (g) {
          g.preventDefault();
          var C = e.dragId,
            k = C && e.find(C);
          if (k && k.stage === 6 && k.teste) {
            e.dragId = null;
            e.setState({ over: null });
            e.tirarTeste(C);
            return;
          }
          dropEx(g);
        };
        var p = e.state.over === "teste";
        l.splice(7, 0, {
          step: "7.1",
          name: "OS em teste",
          hint:
            "Instalada no cliente em per\xEDodo de observa\xE7\xE3o. O prazo mais pr\xF3ximo do fim fica em cima." +
            (venc ? " " + venc + " com prazo vencido." : ""),
          moverLabel: "Ao fim do teste: Finalizar ou prorrogar",
          count: teste.length,
          cards: teste,
          empty: teste.length === 0,
          hasMore: !1,
          lanes: [{ hasTitle: !1, cards: teste, emptyLane: !1 }],
          _fin: !1,
          cls: "col col-teste" + (p ? " col-over" : ""),
          onDragOver: function (g) {
            (g.preventDefault(), e.state.over !== "teste" && e.setState({ over: "teste" }));
          },
          onDrop: function (g) {
            g.preventDefault();
            var C = e.dragId;
            e.dragId = null;
            e.setState({ over: null });
            if (!C) return;
            var k = e.find(C);
            if (k && k.stage === 6 && k.teste) return;
            e.abrirTeste(C, "novo");
          },
        });
      })();
      var papeisUi = EU_ADMIN ? ROLES : papeisDoUsuario(),
        v = papeisUi.map(function (t) {
          return {
            name: t,
            pressed: t === a ? "true" : "false",
            cls: "role-btn" + (t === a ? " role-on" : ""),
            pick: function () {
              e.setState({ role: t });
            },
          };
        }),
        A = this.state.cards.filter(function (t) {
          return !!t.pending;
        }),
        O = A.map(function (t) {
          return {
            num: t.num,
            cliente: t.cliente,
            fromName: STAGES[t.stage].name,
            toName: STAGES[t.pending.to].name,
            motivo: t.pending.motivo,
            by: t.pending.by,
            quando: t.pending.quando,
            approve: function () {
              e.approve(t.id);
            },
            reject: function () {
              e.reject(t.id);
            },
          };
        }),
        x;
      o
        ? (x =
            "Administrador: avan\xE7a, volta e aprova retornos de qualquer OS" +
            (A.length
              ? " \xB7 " + A.length + (A.length === 1 ? " retorno pendente" : " retornos pendentes")
              : ""))
        : (x = "Voc\xEA pode mover " + m + " OS agora");
      var n = this.find(this.state.openId),
        M = null;
      if (n) {
        var z = this.decorate(n),
          stageOpen = STAGES[n.stage] || STAGES[0],
          I = stageOpen.mover,
          q = n.pending;
        M = Object.assign({}, z, {
          stageName: stageOpen.name + (z.emTeste ? " \xB7 OS em teste" : ""),
          tipoFull: tipoLabel(n),
          canEditMoni: true,
          moni: n.moni && n.moni.conta ? n.moni : null,
          onMoni: function (v) {
            e.definirMoni(n.id, v);
          },
          obsVal:
            e.state.obsEdit && e.state.obsEdit.id === n.id ? e.state.obsEdit.text : n.obs || "",
          obsMudou: !!(
            e.state.obsEdit &&
            e.state.obsEdit.id === n.id &&
            e.state.obsEdit.text !== (n.obs || "")
          ),
          onObs: function (t) {
            e.setState({ obsEdit: { id: n.id, text: t.target.value } });
          },
          obsDesfazer: function () {
            e.setState({ obsEdit: null });
          },
          obsSalvar: function () {
            var t = (e.state.obsEdit ? e.state.obsEdit.text : "").trim(),
              i = e.state.role;
            if ((n.tipo === "manut" || n.tipo === "monit" || n.tipo === "visita") && !t) {
              e.showToast("err", "Informe o problema / o que fazer no cliente. O t\xE9cnico usa isso no app.");
              return;
            }
            (e.patch(n.id, function (b) {
              var servico =
                (b.tipo === "manut" && b.sub ? "Manuten\xE7\xE3o de " + b.sub : "")
                || (b.tipo === "monit" && b.sub ? b.sub : "")
                || (b.tipo === "prev" ? "Manuten\xE7\xE3o preventiva" : "")
                || (b.tipo === "visita" ? "Levantamento para or\xE7amento" : "")
                || (b.servico && b.servico !== (b.obs || "") ? b.servico : "")
                || "Servi\xE7o no cliente";
              return Object.assign({}, b, {
                obs: t,
                servico: servico,
                hist: b.hist.concat([h(nowLabel(), i, "Problema / o que fazer no cliente atualizado")]),
              });
            }),
              e.setState({ obsEdit: null }),
              e.showToast("ok", "Problema da OS " + n.num + " salvo. O t\xE9cnico v\xEA no app."));
          },
          hasRel: !!n.rel,
          addFotoRel:
            (n.rel || n.co) && !(e.soConsulta && e.soConsulta())
              ? function (files) {
                  e.incluirFotos(n.id, { tipo: "rel" }, files);
                }
              : null,
          fotoBusy: e.state.fotoBusy || "",
          relTexto: n.rel ? n.rel.texto : "",
          relFotos: n.rel && Array.isArray(n.rel.fotos)
            ? n.rel.fotos.filter(function (t) {
                return String(t).charAt(0) !== "/";
              })
            : [],
          relFotosImg: n.rel && Array.isArray(n.rel.fotos)
            ? n.rel.fotos
                .filter(function (t) {
                  return String(t).charAt(0) === "/";
                })
                .map(function (t, i) {
                  return { url: t, n: i + 1 };
                })
            : [],
          anexos: (Array.isArray(n.anexos) ? n.anexos : [])
            .map(function (a) {
              var url =
                (a && a.url) ||
                (a && a.data && String(a.mime || "").indexOf("image/") === 0
                  ? "data:" + a.mime + ";base64," + a.data
                  : "");
              if (!url) return null;
              return { name: (a && a.name) || "anexo", url: url };
            })
            .filter(Boolean),
          hasAnexos: !!(Array.isArray(n.anexos) && n.anexos.length),
          canPrint: n.stage >= 6,
          podeAbrirVinc: n.stage === LAST && e.podeVinc() && !(e.soConsulta && e.soConsulta()),
          abrirVinc: function () {
            e.abrirVinc(n.id);
          },
          vincOrigem: n.vinculo
            ? (function () {
                var v = n.vinculo,
                  fv = n.fech && n.fech.vinculo;
                return {
                  titulo: VINC_NOME[n.tipo] || "Retrabalho",
                  origem: "OS " + v.origemNum + (v.origemFin ? " \xB7 finalizada em " + v.origemFin.split("-").reverse().join("/") : "") + (v.diasDesde != null ? " \xB7 problema " + v.diasDesde + (v.diasDesde === 1 ? " dia" : " dias") + " depois" : ""),
                  tec: v.origemTec ? "Executada por " + v.origemTec : "",
                  problema: v.problema || "",
                  prazo: v.dentroPrazo === false ? "Aberta fora do prazo de " + (VINC_PRAZO_TXT[n.tipo] || "") : "Dentro do prazo de " + (VINC_PRAZO_TXT[n.tipo] || ""),
                  fora: v.dentroPrazo === false,
                  resultado: fv
                    ? fv.confirmado
                      ? "Confirmado no fechamento: " + (fv.causaTxt || "") + " \xB7 sem cobran\xE7a"
                      : "Garantia negada: " + (fv.causaTxt || "") + " \xB7 cobrado do cliente" + (fv.constatacao ? " \xB7 " + fv.constatacao : "")
                    : "",
                  abrirOrigem: function () {
                    if (e.find(v.origemId)) e.setState({ openId: v.origemId, openAba: "detalhes" });
                    else e.showToast("err", "A OS " + v.origemNum + " n\xE3o est\xE1 no quadro (veja no Hist\xF3rico de OS).");
                  },
                };
              })()
            : null,
          vincFilhos: e.state.cards
            .filter(function (k) {
              return k.vinculo && k.vinculo.origemId === n.id;
            })
            .map(function (k) {
              return {
                txt: "OS " + k.num + " \xB7 " + (VINC_NOME[k.tipo] || "") + (vincNegado(k) ? (k.tipo === "gar" ? " negada" : " negado") : "") + " \xB7 " + STAGES[k.stage].name,
                abrir: function () {
                  e.setState({ openId: k.id, openAba: "detalhes" });
                },
              };
            }),
          printRep: function () {
            e.setState({ rep: { id: n.id, mode: "print" } });
            if (!n.documento) {
              fetch("/api/geo/os?id=" + encodeURIComponent(n.id), {
                credentials: "same-origin",
                headers: { "x-sgo": "1" },
              })
                .then(function (r) {
                  return r.ok ? r.json() : null;
                })
                .then(function (j) {
                  if (!j || !j.documento) return;
                  n.documento = j.documento;
                  e.setState({ rep: { id: n.id, mode: "print" } });
                })
                .catch(function () {});
            }
          },
          exportRep: function () {
            e.setState({ rep: { id: n.id, mode: "pdf" } });
            if (!n.documento) {
              fetch("/api/geo/os?id=" + encodeURIComponent(n.id), {
                credentials: "same-origin",
                headers: { "x-sgo": "1" },
              })
                .then(function (r) {
                  return r.ok ? r.json() : null;
                })
                .then(function (j) {
                  if (!j || !j.documento) return;
                  n.documento = j.documento;
                  e.setState({ rep: { id: n.id, mode: "pdf" } });
                })
                .catch(function () {});
            }
          },
          hasSite: n.stage >= 5 && n.stage < LAST && (n.stage === 5 || !!n.co),
          ciTxt: n.ci ? hm(n.ci) : "\u2014",
          coTxt: n.co ? hm(n.co) : "\u2014",
          durTxt: n.ci ? (n.co ? dur(n.ci, n.co, n.pausaMs) : "em andamento") : "\u2014",
          siteText: n.confPend
            ? "Estoque conferiu (" +
              n.confPend.resumo +
              "). Aguardando o t\xE9cnico aceitar a confer\xEAncia no app para marcar Executado."
            : n.confContest && n.stage === 5
              ? "O t\xE9cnico n\xE3o concordou com a confer\xEAncia: " +
                n.confContest +
                ". Refa\xE7a a confer\xEAncia com ele."
              : n.co
                ? "Atendimento encerrado. A OS pode ser conclu\xEDda."
                : n.ci
                  ? "T\xE9cnico no local. Ao sair, ele faz o check-out no app."
                  : ((Array.isArray(n.itens) ? n.itens.length : 0)
                      ? "O t\xE9cnico j\xE1 pegou o material (pode estar levando para v\xE1rias OS), mas ainda n\xE3o chegou. "
                      : "OS sem material: foi direto para execu\xE7\xE3o. ") +
                    "O tempo de atendimento conta a partir do check-in no local.",
          hasConfPend: !!n.confPend,
          hasEstPend: !!e.estPendTxt(n.id),
          estPendTxt:
            "Material sem baixa no estoque do t\xE9cnico: " +
            e.estPendTxt(n.id) +
            ". Lance a sa\xEDda desse material para a bolsa do t\xE9cnico (ou ajuste o item na OS); a baixa entra sozinha na pr\xF3xima grava\xE7\xE3o da OS.",
          simAccept: function () {
            e.techAcceptConf(n.id);
          },
          simContest: function () {
            e.techContestConf(n.id);
          },
          canSimCi: n.stage === 5 && !n.ci,
          canSimCo: n.stage === 5 && !!n.ci && !n.co,
          simCi: function () {
            e.checkIn(n.id);
          },
          simCo: function () {
            e.checkOut(n.id);
          },
          hasApp: n.stage === 4 && !!n.envio,
          appTitle: n.envio
            ? n.envio.div
              ? "T\xE9cnico reportou diverg\xEAncia"
              : "Enviada ao app da " + n.envio.equipe + " \xB7 aguardando OK"
            : "",
          appText: n.envio
            ? n.envio.div
              ? "Resolva com o Estoque ou com o cliente e reenvie a OS ao t\xE9cnico, ou cancele o envio."
              : "Enviada em " +
                n.envio.quando +
                ". O t\xE9cnico abre a OS no app, confere " +
                ((Array.isArray(n.itens) ? n.itens.length : 0)
                  ? "os " + n.itens.length + " itens"
                  : "os dados") +
                " e d\xE1 OK. S\xF3 ent\xE3o ela entra em execu\xE7\xE3o e o material sai do estoque."
            : "",
          appCls: n.envio && n.envio.div ? "appbox appbox-div" : "appbox",
          hasDiv: !!(n.envio && n.envio.div),
          divText: n.envio ? n.envio.div : "",
          canSimOk: !!(n.envio && !n.envio.div),
          canSimDiv: !!(n.envio && !n.envio.div),
          canResend: !!(n.envio && n.envio.div) && (a === "Assist\xEAncia" || o),
          canCancelApp: !!n.envio && (a === "Assist\xEAncia" || o),
          simOk: function () {
            e.techOk(n.id);
          },
          simDiv: function () {
            e.techDiv(n.id);
          },
          resend: function () {
            e.resendApp(n.id);
          },
          cancelApp: function () {
            e.cancelApp(n.id);
          },
          ticketTxt:
            (n.ticket || "\u2014") +
            (n.ticketCom ? " \xB7 enviado ao Comercial: " + n.ticketCom : ""),
          canLev:
            !q &&
            n.tipo === "visita" &&
            n.stage === 5 &&
            !n.confPend &&
            (a === "Assist\xEAncia" || o),
          levBtn: levsDaCard(n).length ? "Editar or\xE7amentos" : "Incluir or\xE7amento",
          lev: function () {
            e.openLev(n);
          },
          hasLev: levsDaCard(n).length > 0 || !!n.lev,
          showMat: n.tipo !== "visita",
          levOrcs: (function () {
            var lista = levsDaCard(n);
            return lista.map(function (o, i) {
              return {
                titulo: o.titulo || (lista.length > 1 ? "Or\xE7amento " + (i + 1) : ""),
                showTitulo: lista.length > 1 || !!o.titulo,
                itens: o.itens.map(function (t) {
                  return { qtd: t.qtd, nome: t.nome, obs: t.obs, hasObs: !!t.obs };
                }),
                hasObs: !!o.obs,
                obs: o.obs || "",
              };
            });
          })(),
          levItens: n.lev && Array.isArray(n.lev.itens)
            ? n.lev.itens.map(function (t) {
                return { qtd: t.qtd, nome: t.nome, obs: t.obs, hasObs: !!t.obs };
              })
            : [],
          hasLevObs: !!(n.lev && n.lev.obs),
          levObs: n.lev ? n.lev.obs : "",
          levStatus: n.ticketCom
            ? "Enviado ao Comercial no ticket " + n.ticketCom + "."
            : n.stage >= 6
              ? "Enviado ao CRM do Comercial (oportunidade)."
              : "Vai para o CRM do Comercial quando a visita for conclu\xEDda.",
          orcTxt: n.orc || "\u2014",
          hasOrcLink: !!((n.orcamento && n.orcamento.id) || /^ORC-\d{4}-\d{5}$/i.test(n.orc || "")),
          orcLink:
            n.orcamento && n.orcamento.id
              ? "/orcamento/ver/" + encodeURIComponent(n.orcamento.id)
              : /^ORC-\d{4}-\d{5}$/i.test(n.orc || "")
                ? "/orcamento/ver/" + String(n.orc).toUpperCase()
                : "",
          autorizou: (n.autorizacao && n.autorizacao.por) || "",
          hasAutorizacao: !!(n.autorizacao && n.autorizacao.por),
          docAutorizacao: (n.autorizacao && n.autorizacao.doc && n.autorizacao.doc.url) || "",
          docNome: (n.autorizacao && n.autorizacao.doc && n.autorizacao.doc.nome) || "",
          canRequest:
            !q &&
            n.stage === 5 &&
            isDirect(n) &&
            n.tipo !== "visita" &&
            (a === "Assist\xEAncia" || o),
          request: function () {
            e.openReq(n);
          },
          mover: I || "Faturamento",
          prevista: z.prevMax ? dm(z.prevMax) : "\u2014",
          tecnicoTxt: n.tecnico
            ? n.tecnico +
              (n.auxiliar ? " \xB7 auxiliar: " + n.auxiliar : "") +
              (n.stage === 4 ? " (reservada no agendamento)" : "")
            : n.stage === 4
              ? "A definir na execu\xE7\xE3o"
              : "\u2014",
          pendingBy: q ? q.by + " em " + q.quando : "",
          pendingMotivo: q ? q.motivo : "",
          itens: (Array.isArray(n.itens) ? n.itens : []).map(function (t, i) {
            var b = !q && n.stage === 1 && (a === "Estoque" || o),
              p =
                !q &&
                n.stage === 2 &&
                (a === "Compras" || o) &&
                (t.st === "comprar" || t.st === "comprado"),
              w = t.st === "comprado" && t.prev && t.prev <= isoOf(TODAY),
              g =
                t.st === "extra"
                  ? origemLabel(t)
                  : t.st === "aplicado"
                    ? "Usado " + t.usado + (t.dev ? " \xB7 devolvido " + t.dev : "")
                    : ST_LABEL[t.st] +
                      (t.st === "comprado" && t.prev
                        ? w
                          ? t.prev < isoOf(TODAY)
                            ? " \xB7 atrasado (" + dm(t.prev) + ")"
                            : " \xB7 chega hoje"
                          : " \xB7 chega " + dm(t.prev)
                        : ""),
              C = b,
              k = !q && n.stage === 2 && t.st === "comprado" && (a === "Estoque" || o);
            return {
              qtd: t.qtd,
              nome: t.nome,
              label: g,
              cls: "st " + (w ? "st-late" : "st-" + t.st),
              canReceive: k,
              waitReceive: !q && n.stage === 2 && t.st === "comprado" && !k,
              receive: function () {
                e.receiveItem(n.id, i);
              },
              canRemoveExtra:
                !q &&
                t.st === "extra" &&
                n.stage === 5 &&
                (a === "Assist\xEAncia" || a === "Estoque" || o),
              removeExtra: function () {
                e.removerExtra(n.id, i);
              },
              editSep: b,
              sepOn: t.st === "separado" ? "true" : "false",
              buyOn: t.st === "comprar" ? "true" : "false",
              sepCls: "mini" + (t.st === "separado" ? " mini-sep" : ""),
              buyCls: "mini" + (t.st === "comprar" ? " mini-buy" : ""),
              setSep: function () {
                e.setItem(n.id, i, {
                  st: t.st === "separado" ? (t.prev ? "recebido" : "pendente") : "separado",
                });
              },
              setBuy: function () {
                e.setItem(n.id, i, { st: t.st === "comprar" ? "pendente" : "comprar" });
              },
              editBuy: p,
              prev: t.prev || "",
              prevId: "prev-" + n.id + "-" + i,
              isBought: t.st === "comprado",
              notBought: t.st !== "comprado",
              onPrev: function (Me) {
                e.setItem(n.id, i, { prev: Me.target.value });
              },
              markBought: function () {
                if (!t.prev) {
                  e.showToast(
                    "err",
                    "Informe a previs\xE3o de chegada de \u201C" +
                      t.nome +
                      "\u201D antes de marcar como comprado.",
                  );
                  return;
                }
                e.setItem(
                  n.id,
                  i,
                  { st: "comprado" },
                  "Compra registrada: " + t.qtd + " " + t.nome + " \xB7 chega em " + dm(t.prev),
                );
              },
              undoBought: function () {
                e.setItem(n.id, i, { st: "comprar" });
              },
            };
          }),
          hasMatHelp:
            !q &&
            ((n.stage === 1 && (a === "Estoque" || o)) ||
              (n.stage === 2 && (a === "Compras" || a === "Estoque" || o))),
          matHelp:
            n.stage === 1
              ? n.fromCompras
                ? "Esta OS voltou de Compras: o material chegou e j\xE1 tem entrada no estoque. Separe os itens \u201CRecebido\u201D e libere."
                : "Marque cada item: Separado (tem no estoque) ou A comprar. Se tudo for separado, a OS pula Compras e vai direto para Material separado."
              : a === "Estoque"
                ? "Quando o material chegar, clique em \u201CChegou \xB7 dar entrada no estoque\u201D em cada item. Ao dar entrada no \xFAltimo, a OS volta para a Separa\xE7\xE3o."
                : "Para cada item a comprar, informe a previs\xE3o de chegada e marque como comprado. O item fica aguardando chegada; na data prevista ele fica vermelho at\xE9 o Estoque confirmar a entrada.",
          hist: Array.isArray(n.hist) ? n.hist.slice().reverse() : [],
          canAddExtra:
            !q &&
            n.stage === 5 &&
            n.tipo !== "visita" &&
            (a === "Assist\xEAncia" || a === "Estoque" || o),
          addExtra: function () {
            e.openAddx(n);
          },
          canReturn: !q && n.stage > 0,
          returnLabel: o ? "Voltar etapa" : "Solicitar retorno de etapa",
          askReturn: function () {
            e.openReturn(n, n.stage - 1);
          },
          blocked: !q && n.stage < LAST && I !== a && !o,
          blockedMsg:
            "Esta OS est\xE1 com " +
            I +
            ". S\xF3 esse setor (ou o Administrador) pode mov\xEA-lo para \u201C" +
            (n.stage < LAST ? STAGES[n.stage + 1].name : "") +
            "\u201D.",
        });
      }
      var y = this.state.ret,
        T = null;
      if (y) {
        var S = this.find(y.id);
        if (!S) {
          Promise.resolve().then(function () {
            if (e.state.ret && e.state.ret.id === y.id) e.setState({ ret: null });
          });
        } else {
          for (var L = [], j = 0; j < S.stage; j++)
            L.push({ v: String(j), label: j + 1 + ". " + STAGES[j].name });
          T = {
            num: S.num,
            cliente: S.cliente,
            fromName: STAGES[S.stage].name,
            title: o ? "Voltar etapa" : "Solicitar retorno de etapa",
            to: String(y.to),
            options: L,
            motivo: y.motivo,
            senha: y.senha,
            motivoLabel: o ? "Motivo (opcional)" : "Motivo do retorno",
            isAdmin: o,
            notAdmin: !o,
            hasErr: !!y.err,
            err: y.err,
            onTo: function (t) {
              e.setRet({ to: parseInt(t.target.value, 10), err: "" });
            },
            onMotivo: function (t) {
              e.setRet({ motivo: t.target.value, err: "" });
            },
            onSenha: function (t) {
              e.setRet({ senha: t.target.value, err: "" });
            },
            request: function () {
              e.retRequest();
            },
            authorize: function () {
              e.retAuthorize();
            },
            adminGo: function () {
              e.retAdmin();
            },
          };
        }
      }
      var D = this.state.sched,
        ce = null;
      if (D) {
        var ue = this.find(D.id);
        if (!ue) {
          Promise.resolve().then(function () {
            if (e.state.sched && e.state.sched.id === D.id) e.setState({ sched: null });
          });
        } else ce = {
          id: D.id,
          num: ue.num,
          cliente: ue.cliente,
          cidade: ue.cidade,
          date: D.date,
          periodo: D.periodo,
          useHora: !!D.useHora,
          hora: D.hora,
          hasErr: !!D.err,
          err: D.err,
          temIrma: !!(D.irmaId && this.find(D.irmaId)),
          irmaTxt: (function (x) {
            return x ? "Agendar junto a OS " + x.num + (x.tipo === "monit" ? " (conectar o monitoramento deste orçamento)" : " (instalação deste orçamento)") + " no mesmo dia e equipe?" : "";
          })(D.irmaId ? this.find(D.irmaId) : null),
          junto: !!D.junto,
          onJunto: function (t) {
            e.setSched({ junto: t.target.checked });
          },
          onDate: function (t) {
            e.setSched({ date: t.target.value, err: "" });
          },
          onPer: function (t) {
            e.setSched({ periodo: t.target.value });
          },
          onUseHora: function (t) {
            e.setSched({ useHora: t.target.checked, err: "" });
          },
          onHora: function (t) {
            e.setSched({ hora: t.target.value, err: "" });
          },
          equipe: D.equipe || "",
          equipes: equipesLista(),
          semTecnicos: !equipesLista().length,
          auxiliar: D.auxiliar || "",
          auxiliares: auxiliaresLista(),
          temAux: !!D.equipe && auxiliaresLista().length > 0,
          onEq: function (t) {
            e.setSched({
              equipe: t.target.value,
              auxiliar: t.target.value ? e.state.sched.auxiliar : "",
            });
          },
          onAux: function (t) {
            e.setSched({ auxiliar: t.target.value });
          },
          confirm: function () {
            e.confirmSched();
          },
        };
      }
      var F = this.state.conf,
        de = null;
      if (F) {
        var G = this.find(F.id),
          Ie = [],
          ee = 0;
        if (!G) {
          Promise.resolve().then(function () {
            if (e.state.conf && e.state.conf.id === F.id) e.setState({ conf: null });
          });
        } else {
          (Array.isArray(G.itens) ? G.itens : []).forEach(function (t, i) {
            if (t && t.st === "campo") {
              var b = parseInt(F.used[i], 10),
                p = isNaN(b) ? null : qn(t) - b;
              (p > 0 && (ee += p),
                Ie.push({
                  nome: t.nome,
                  saiu: qn(t),
                  usado: F.used[i],
                  inputId: "cf-" + i,
                  devLabel:
                    p === null ? "\u2014" : p < 0 ? "excedeu" : p === 0 ? "0" : p + " p/ estoque",
                  devCls:
                    "st " +
                    (p === null
                      ? "st-pendente"
                      : p < 0
                        ? "st-late"
                        : p > 0
                          ? "st-chegou"
                          : "st-separado"),
                  onUsado: function (w) {
                    var g = Object.assign({}, e.state.conf.used);
                    ((g[i] = w.target.value),
                      e.setState({ conf: Object.assign({}, e.state.conf, { used: g, err: "" }) }));
                  },
                }));
            }
          });
          var Q = (Array.isArray(G.itens) ? G.itens : [])
            .map(function (t, idx) {
              return t && t.st === "extra"
                ? {
                    idx: idx,
                    qtd: t.qtd,
                    nome: t.nome,
                    origemLabel: origemLabel(t).replace("Adicional \xB7 ", ""),
                    remove: function () {
                      e.removerExtra(G.id, idx);
                    },
                  }
                : null;
            })
            .filter(Boolean);
          de = {
            num: G.num,
            cliente: G.cliente,
            equipe: G.tecnico || "Equipe",
            rows: Ie,
            extras: Q,
            hasExtras: Q.length > 0,
            noExtras: Q.length === 0,
            resumoDev: ee
              ? ee +
                (ee === 1 ? " unidade volta" : " unidades voltam") +
                " para o estoque da empresa."
              : "Nada volta para o estoque da empresa.",
            resumoExtra: Q.length
              ? Q.length +
                (Q.length === 1 ? " item adicional" : " itens adicionais") +
                " para incluir no or\xE7amento/faturamento."
              : "Sem itens adicionais.",
            chkEst: !!F.chkEst,
            chkTec: !!F.chkTec,
            hasErr: !!F.err,
            err: F.err,
            onEst: function (t) {
              e.setState({
                conf: Object.assign({}, e.state.conf, { chkEst: t.target.checked, err: "" }),
              });
            },
            onTec: function (t) {
              e.setState({
                conf: Object.assign({}, e.state.conf, { chkTec: t.target.checked, err: "" }),
              });
            },
            addExtra: function () {
              e.openAddx(G);
            },
            confirm: function () {
              e.confirmConf();
            },
          };
        }
      }
      var B = this.state.addx,
        le = null;
      if (B) {
        var De = this.find(B.id);
        if (!De) {
          Promise.resolve().then(function () {
            if (e.state.addx && e.state.addx.id === B.id) e.setState({ addx: null });
          });
        } else {
          var Be = [
            {
              v: "empresa",
              label: "Estoque da empresa (\xC2ncora)",
              info: "Retirado no almoxarifado para esta OS",
            },
            {
              v: "tecnico",
              label: "Estoque do t\xE9cnico \xB7 " + (De.tecnico || "equipe"),
              info: "J\xE1 estava no carro/estoque avulso do t\xE9cnico",
            },
          ];
        le = {
          num: De.num,
          qtd: B.qtd,
          nome: B.nome,
          hasErr: !!B.err,
          err: B.err,
          onQtd: function (t) {
            e.setAddx({ qtd: t.target.value, err: "" });
          },
          onNome: function (t) {
            e.setAddx({ nome: t.target.value, err: "" });
          },
          hasTecList: B.origem === "tecnico",
          tecOpts: (B.origem === "tecnico" && B.lista ? B.lista : []).map(function (x) {
            return { v: x.nome, label: x.nome + " \xB7 " + Math.max(0, x.livre) + " dispon\xEDvel" + (x.fonte === "bolsa" ? " (bolsa)" : " (equipe)") };
          }),
          tecInfo: (function () {
            if (B.origem !== "tecnico") return "";
            if (B.listaErr) return B.listaErr;
            if (B.lista == null) return "Lendo o estoque do t\xE9cnico…";
            if (!B.lista.length) return "O t\xE9cnico " + (De.tecnico || "") + " n\xE3o tem material no estoque dele (bolsa). O item vai ficar como “material sem baixa”.";
            if (!String(B.nome || "").trim()) return "Escolha o produto da lista do estoque do t\xE9cnico (" + B.lista.length + " itens) para a baixa sair certa.";
            var x = e.achaEstoqueTec(B);
            if (!x) return "Este nome n\xE3o est\xE1 no estoque do t\xE9cnico. Escolha um item da lista ou o item fica como “material sem baixa”.";
            return "No estoque do t\xE9cnico: " + Math.max(0, x.livre) + " dispon\xEDvel" + (x.fonte === "bolsa" ? " na bolsa" : " na equipe") + (x.livre < (parseInt(B.qtd, 10) || 1) ? " — menos do que a quantidade lan\xE7ada." : ".");
          })(),
          origens: Be.map(function (t) {
            var i = B.origem === t.v;
            return {
              label: t.label,
              info: t.info,
              checked: i ? "true" : "false",
              cls: "eq-opt" + (i ? " eq-on" : ""),
              pick: function () {
                e.setAddx({ origem: t.v, err: "" });
                if (t.v === "tecnico" && B.lista == null) e.carregarEstoqueTec(B.id);
              },
            };
          }),
          confirm: function () {
            e.confirmAddx();
          },
        };
        }
      }
      var P = this.state.exec,
        me = null;
      if (P) {
        var R = this.find(P.id);
        if (!R) {
          Promise.resolve().then(function () {
            if (e.state.exec && e.state.exec.id === P.id) e.setState({ exec: null });
          });
        } else {
          var nItensExec = Array.isArray(R.itens) ? R.itens.length : 0;
          me = {
          id: P.id,
          num: R.num,
          cliente: R.cliente,
          cidade: R.cidade,
          agenda: agLabel(R),
          hasPre: !!P.pre,
          pre: P.pre,
          nItens: nItensExec,
          saidaTxt:
            R.tipo === "visita"
              ? "A OS vai para o app do t\xE9cnico principal da equipe. Quando o t\xE9cnico der OK, ela entra em execu\xE7\xE3o. OS de or\xE7amento n\xE3o tem sa\xEDda de material."
              : nItensExec
                ? "A OS vai para o app do t\xE9cnico principal da equipe. O t\xE9cnico confere os " +
                  nItensExec +
                  (nItensExec === 1 ? " item" : " itens") +
                  " e d\xE1 OK; s\xF3 ent\xE3o ela entra em execu\xE7\xE3o e o material sai do estoque para a equipe."
                : "Esta OS n\xE3o tem material vinculado. Se o t\xE9cnico precisar de algum produto no local, ele solicita dentro da OS e ela volta para a Separa\xE7\xE3o.",
          hasErr: !!P.err,
          err: P.err,
          semTecnicos: !equipesLista().length,
          auxiliar: P.auxiliar || "",
          auxiliares: auxiliaresLista(),
          temAux: auxiliaresLista().length > 0,
          onAux: function (t) {
            e.setState({ exec: Object.assign({}, e.state.exec, { auxiliar: t.target.value }) });
          },
          equipes: equipesLista().map(function (t) {
            var i = P.equipe === t.nome;
            return {
              nome: t.nome,
              info: t.info,
              checked: i ? "true" : "false",
              cls: "eq-opt" + (i ? " eq-on" : ""),
              pick: function () {
                e.setState({ exec: Object.assign({}, e.state.exec, { equipe: t.nome, err: "" }) });
              },
            };
          }),
          confirm: function () {
            e.confirmExec();
          },
        };
        }
      }
      var V = this.state.eqFilter,
        calQ = String(this.state.calQ || "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase(),
        calSit = this.state.calSit || "all",
        He = this.state.cards
          .filter(function (t) {
            if (!t.agDate) return !1;
            if (V === "none" ? !!t.tecnico : V !== "all" && t.tecnico !== V) return !1;
            var st = t.stage >= 6 ? "done" : t.stage === 5 ? "exec" : "agendada";
            if (calSit !== "all" && st !== calSit) return !1;
            if (!calQ) return !0;
            var blob = [t.num, t.cliente, t.cidade, t.tecnico, t.servico, t.obs]
              .filter(Boolean)
              .join(" ")
              .toLowerCase();
            return blob.indexOf(calQ) >= 0;
          })
          .map(function (t) {
            var i = calBandOf(t),
              b = t.stage >= 6 ? "done" : t.stage === 5 ? "exec" : "agendado",
              p = t.hora || t.periodo || "",
              stLabel = b === "exec" ? "Em execu\xE7\xE3o" : b === "done" ? "Executada" : "Agendada",
              tag = "",
              tagCls = "";
            if (t.pausa) {
              tag = "Pausada";
              tagCls = "cal-tag-pausa";
            } else if (t.co) {
              tag = "Check-out " + hm(t.co) + (t.ci ? " \xB7 " + dur(t.ci, t.co, t.pausaMs) : "");
              tagCls = "cal-tag-out";
            } else if (t.ci) {
              tag = "No local \xB7 " + hm(t.ci);
              tagCls = "cal-tag-in";
            } else if (t.stage === 5) {
              tag = "Aguardando check-in";
              tagCls = "cal-tag-wait";
            }
            return {
              date: t.agDate,
              slot: i,
              sortKey: (t.hora || (i === "all" ? "00" : pad(PER_SLOT[t.periodo] || (i === "tarde" ? 13 : i === "noite" ? 19 : 8)) + ":00")) + " " + t.num,
              time: p,
              num: t.num,
              cliente: t.cliente,
              tec: t.tecnico || "",
              sub: tipoShort(t) + (t.cidade ? " \xB7 " + t.cidade : ""),
              st: stLabel,
              hasTag: !!tag,
              tag: tag,
              tagCls: tagCls,
              cls: "ev ev-" + b,
              mcls: "mev ev-" + b,
              aria: "OS " + t.num + ", " + stLabel + (tag ? ", " + tag : "") + ", " + t.cliente + ", " + dm(t.agDate) + " " + p,
              open: function () {
                e.setState({ openId: t.id, openAba: "detalhes", calDiaLista: null });
              },
            };
          })
          .sort(function (t, i) {
            return t.sortKey < i.sortKey ? -1 : 1;
          });
      function je(t) {
        return He.filter(function (i) {
          return i.date === t;
        });
      }
      var K = parseIso(this.state.cal),
        pe = isoOf(TODAY),
        N = this.state.calView === "week",
        U = {
          isWeek: N,
          isMonth: !N,
          weekCls: "seg-btn" + (N ? " seg-on" : ""),
          monthCls: "seg-btn" + (N ? "" : " seg-on"),
          weekOn: N ? "true" : "false",
          monthOn: N ? "false" : "true",
          toWeek: function () {
            e.setState({ calView: "week", calBandExpand: null });
          },
          toMonth: function () {
            e.setState({ calView: "month", calBandExpand: null });
          },
          today: function () {
            e.setState({ cal: pe, calBandExpand: null });
          },
          prevLabel: N ? "Semana anterior" : "M\xEAs anterior",
          nextLabel: N ? "Pr\xF3xima semana" : "Pr\xF3ximo m\xEAs",
          prev: function () {
            var t = parseIso(e.state.cal);
            (e.state.calView === "week"
              ? t.setDate(t.getDate() - 7)
              : (t = new Date(t.getFullYear(), t.getMonth() - 1, 1)),
              e.setState({ cal: isoOf(t), calBandExpand: null }));
          },
          next: function () {
            var t = parseIso(e.state.cal);
            (e.state.calView === "week"
              ? t.setDate(t.getDate() + 7)
              : (t = new Date(t.getFullYear(), t.getMonth() + 1, 1)),
              e.setState({ cal: isoOf(t), calBandExpand: null }));
          },
          dows: DOWS,
          eqFilters: [{ v: "all", label: "Todas" }]
            .concat(
              equipesLista().map(function (t) {
                return { v: t.nome, label: t.nome };
              }),
              [{ v: "none", label: "Sem t\xE9cnico definido" }],
            )
            .map(function (t) {
              return {
                label: t.label,
                on: V === t.v ? "true" : "false",
                cls: "seg-btn" + (V === t.v ? " seg-on" : ""),
                pick: function () {
                  e.setState({ eqFilter: t.v });
                },
              };
            }),
          eqSummary:
            V === "all"
              ? "Mostrando todas as equipes"
              : V === "none"
                ? "Agendados que ainda n\xE3o t\xEAm t\xE9cnico (o t\xE9cnico \xE9 definido ao executar)"
                : "Mostrando s\xF3 a " + V,
          q: this.state.calQ || "",
          onQ: function (t) {
            e.setState({ calQ: t.target.value });
          },
          clearQ: function () {
            e.setState({ calQ: "" });
          },
          sitFilters: [
            { v: "all", label: "Todas" },
            { v: "agendada", label: "Agendada" },
            { v: "exec", label: "Em execução" },
            { v: "done", label: "Executada" },
          ].map(function (t) {
            return {
              label: t.label,
              on: calSit === t.v ? "true" : "false",
              cls: "seg-btn" + (calSit === t.v ? " seg-on" : ""),
              pick: function () {
                e.setState({ calSit: t.v });
              },
            };
          }),
          filtroTxt:
            (calSit === "all" ? "" : calSit === "exec" ? "Em execução" : calSit === "done" ? "Executada" : "Agendada") +
            (calQ ? (calSit === "all" ? "" : " · ") + "busca “" + (e.state.calQ || "").trim() + "”" : ""),
        };
      if (N) {
        var Y = mondayOf(K),
          H = addDays(Y, 6);
        U.title =
          Y.getMonth() === H.getMonth()
            ? Y.getDate() +
              " \u2013 " +
              H.getDate() +
              " de " +
              MESES[H.getMonth()] +
              " de " +
              H.getFullYear()
            : Y.getDate() +
              " de " +
              MESES[Y.getMonth()] +
              " \u2013 " +
              H.getDate() +
              " de " +
              MESES[H.getMonth()] +
              " de " +
              H.getFullYear();
        for (var he = [], j = 0; j < 7; j++) {
          var ye = addDays(Y, j),
            ve = isoOf(ye),
            fe = ve === pe,
            Le = je(ve);
          he.push({
            iso: ve,
            dow: DOWS[j],
            num: ye.getDate(),
            today: fe,
            headCls: "cal-head" + (fe ? " cal-head-today" : ""),
            cellCls: "cal-cell" + (fe ? " cal-cell-today" : ""),
            allday: Le.filter(function (i) {
              return i.slot === "all";
            }),
            evs: Le,
          });
        }
        U.days = he;
        U.hours = CAL_BANDS.map(function (band) {
          return {
            label: band.label,
            hint: band.hint,
            cells: he.map(function (t) {
              var todos = t.evs.filter(function (i) {
                return i.slot === band.id;
              });
              var chaveExpand = t.iso + "|" + band.id;
              var expandido = e.state.calBandExpand === chaveExpand;
              return {
                cls: t.cellCls + (todos.some(function (x) { return /ev-exec/.test(x.cls); }) ? " cal-cell-busy" : "") + (expandido ? " cal-cell-open" : ""),
                evs: expandido ? todos : todos.slice(0, CAL_LIM),
                hasMore: todos.length > CAL_LIM,
                more: todos.length - CAL_LIM,
                moreLabel: expandido
                  ? "Recolher"
                  : "+" + (todos.length - CAL_LIM) + " nesta faixa",
                expanded: expandido ? "true" : "false",
                expand: (function (chave) {
                  return function () {
                    e.setState({
                      calBandExpand: e.state.calBandExpand === chave ? null : chave,
                    });
                  };
                })(chaveExpand),
                total: todos.length,
              };
            }),
          };
        });
      } else {
        var Ge = new Date(K.getFullYear(), K.getMonth(), 1),
          Ne = mondayOf(Ge);
        U.title =
          MESES[K.getMonth()].charAt(0).toUpperCase() +
          MESES[K.getMonth()].slice(1) +
          " de " +
          K.getFullYear();
        for (var Fe = [], ae = 0; ae < 6; ae++) {
          for (var Pe = [], ge = 0; ge < 7; ge++) {
            var Se = addDays(Ne, ae * 7 + ge),
              oe = isoOf(Se),
              be = je(oe),
              Qe = Se.getMonth() !== K.getMonth();
            Pe.push({
              num: Se.getDate(),
              full: dm(oe),
              cls: "mday" + (Qe ? " mday-out" : "") + (oe === pe ? " mday-today" : ""),
              evs: be.slice(0, 3),
              hasMore: be.length > 3,
              more: be.length - 3,
              expand: (function (t) {
                return function () {
                  e.setState({ calDiaLista: t });
                };
              })(oe),
              pick: (function (t) {
                return function () {
                  e.setState({ calView: "week", cal: t, calDiaLista: null });
                };
              })(oe),
            });
          }
          if (ae === 5 && addDays(Ne, 35).getMonth() !== K.getMonth()) break;
          Fe.push({ days: Pe });
        }
        U.weeks = Fe;
        if (e.state.calDiaLista) {
          var diaIso = e.state.calDiaLista,
            diaEvs = je(diaIso);
          U.diaLista = {
            iso: diaIso,
            titulo: dm(diaIso),
            count: diaEvs.length,
            evs: diaEvs,
            fechar: function () {
              e.setState({ calDiaLista: null });
            },
            irSemana: function () {
              e.setState({ calView: "week", cal: diaIso, calDiaLista: null });
            },
          };
        }
      }
      if (!U.diaLista) U.diaLista = null;
      var E = this.state.newOs,
        qe = null;
      if (E) {
        var ne = E.tipo === "manut",
          Oe = E.tipo === "visita",
          re = E.tipo === "monit";
        qe = {
          num: this.nextNum(),
          isPedido: E.tipo === "pedido",
          hasSub: ne || re,
          subLabel: re ? "Conectar ou desconectar" : "Tipo de manuten\xE7\xE3o",
          orc: E.orc,
          sub: E.sub,
          subs: re ? MON_SUB : SUBTIPOS,
          cliente: E.cliente,
          cidade: E.cidade,
          desc: E.desc,
          formKey: E.k,
          descLabel: E.tipo === "prev"
            ? "O que ser\xE1 feito na preventiva"
            : ne
            ? "Problema no cliente (obrigat\xF3rio)"
            : re
              ? "O que fazer no local (obrigat\xF3rio)"
            : Oe
              ? "O que o cliente quer or\xE7ar (obrigat\xF3rio)"
              : "Servi\xE7o",
          descPh: ne
            ? "Ex.: painel do alarme bipando sem parar desde ontem; cliente sem armamento remoto"
            : re
              ? "Ex.: conectar central Intelbras AMT 8000 na partição 01"
            : Oe
              ? "Ex.: trocar 8 c\xE2meras anal\xF3gicas por IP"
              : "Ex.: implanta\xE7\xE3o de portaria remota",
          descHint: ne || re || Oe
            ? "Isso aparece em destaque no app do t\xE9cnico. N\xE3o basta s\xF3 o tipo (ex.: Manuten\xE7\xE3o \xB7 Alarme)."
            : "",
          fluxo: E.tipo === "prev"
            ? "Preventiva fora do calend\xE1rio: vai direto para \u201CAguardando agendamento\u201D. As preventivas do m\xEAs s\xE3o abertas sozinhas no come\xE7o de cada m\xEAs (Assist\xEAncia \u203A Manuten\xE7\xE3o preventiva). No fechamento, a m\xE3o de obra fica coberta pelo contrato."
            : Oe
            ? "Fluxo do or\xE7amento: vai direto para \u201CAguardando agendamento\u201D. No local, o t\xE9cnico inclui o or\xE7amento na OS; ao concluir, vira oportunidade no CRM do Comercial."
            : re
              ? "Fluxo do monitoramento: vai direto para \u201CAguardando agendamento\u201D para o t\xE9cnico conectar ou desconectar a central no local."
              : ne
                ? "Fluxo da manuten\xE7\xE3o: vai direto para \u201CAguardando agendamento\u201D. Se o t\xE9cnico precisar de material no local, ele solicita na OS e ela volta para a Separa\xE7\xE3o."
                : "Fluxo do pedido: OS aberta \u2192 Separa\xE7\xE3o \u2192 (Compras, se faltar material) \u2192 Aguardando agendamento \u2192 Agendado \u2192 Execu\xE7\xE3o \u2192 Executado \u2192 Finalizado.",
          tipos: [
            {
              v: "pedido",
              label: "Pedido aprovado",
              info: "Instala\xE7\xE3o de or\xE7amento aprovado",
            },
            {
              v: "manut",
              label: "Manuten\xE7\xE3o",
              info: "CFTV, alarme, acesso, port\xE3o\u2026",
            },
            { v: "monit", label: "Monitoramento", info: "Conectar ou desconectar" },
            { v: "prev", label: "Preventiva", info: "Visita do contrato de manuten\xE7\xE3o preventiva" },
            { v: "visita", label: "Or\xE7amento", info: "Visita t\xE9cnica para levantar itens" },
          ].map(function (t) {
            var i = E.tipo === t.v;
            return {
              label: t.label,
              info: t.info,
              checked: i ? "true" : "false",
              cls: "eq-opt" + (i ? " eq-on" : ""),
              pick: function () {
                e.setNewOs({ tipo: t.v, sub: "", err: "" });
              },
            };
          }),
          hasErr: !!E.err,
          err: E.err,
          onOrc: function (t) {
            e.setNewOs({ orc: t.target.value, err: "" });
          },
          onSub: function (t) {
            e.setNewOs({ sub: t.target.value, err: "" });
          },
          onCli: function (t) {
            e.setNewOs({ cliente: t.target.value, err: "" });
          },
          onCid: function (t) {
            e.setNewOs({ cidade: t.target.value });
          },
          onDesc: function (t) {
            e.setNewOs({ desc: t.target.value });
          },
          moni: E.moni || null,
          onMoni: function (v) {
            e.setNewOs({ moni: v });
          },
          onFiles: function (t) {
            e.readNewOsFiles(t);
          },
          onPaste: function (t) {
            e.pasteNewOsFiles(t);
          },
          files: (E.files || []).map(function (f, idx) {
            return {
              name: f.name,
              url: f.url,
              hasUrl: !!f.url,
              remove: function () {
                e.removeNewOsFile(idx);
              },
            };
          }),
          hasFiles: !!(E.files && E.files.length),
          enviando: !!E.enviando,
          confirmLabel: E.enviando ? "Enviando anexos\u2026" : "Abrir OS",
          confirm: function () {
            e.confirmNewOs();
          },
        };
      }
      var _ = this.state.levM,
        xe = null;
      if (_) {
        var Ae = this.find(_.id);
        xe = {
          num: Ae.num,
          cliente: Ae.cliente,
          equipe: Ae.tecnico || "Equipe",
          obs: _.obs,
          hasErr: !!_.err,
          err: _.err,
          titulo: _.titulo || "",
          onTitulo: function (t) {
            e.setLevM({ titulo: t.target.value, err: "" });
          },
          quotes: (_.quotes || []).map(function (q, i) {
            var n = (q.rows || []).filter(function (r) {
              return r.nome && String(r.nome).trim();
            }).length;
            return {
              label: (q.titulo && String(q.titulo).trim()) || "Or\xE7amento " + (i + 1),
              detalhe: n ? n + (n === 1 ? " item" : " itens") : "vazio",
              on: i === _.ativo,
              select: function () {
                e.selectLev(i);
              },
            };
          }),
          addQuote: function () {
            e.addLev();
          },
          removeQuote: function () {
            e.removeLev();
          },
          canRemove: (_.quotes || []).length > 1,
          saveLabel: (_.quotes || []).length > 1 ? "Salvar or\xE7amentos" : "Salvar or\xE7amento",
          rows: _.rows.map(function (t, i) {
            function b(p) {
              var w = e.state.levM.rows.map(function (g, C) {
                return C === i ? Object.assign({}, g, p) : g;
              });
              e.setLevM({ rows: w, err: "" });
            }
            return {
              qtd: t.qtd,
              nome: t.nome,
              obs: t.obs,
              qId: "lv-q-" + i,
              nId: "lv-n-" + i,
              oId: "lv-o-" + i,
              onQtd: function (p) {
                b({ qtd: p.target.value });
              },
              onNome: function (p) {
                b({ nome: p.target.value });
              },
              onObs: function (p) {
                b({ obs: p.target.value });
              },
              remove: function () {
                var p = e.state.levM.rows.filter(function (w, g) {
                  return g !== i;
                });
                e.setLevM({ rows: p.length ? p : [{ qtd: "1", nome: "", obs: "" }] });
              },
            };
          }),
          addRow: function () {
            e.setLevM({ rows: e.state.levM.rows.concat([{ qtd: "1", nome: "", obs: "" }]) });
          },
          onObs: function (t) {
            e.setLevM({ obs: t.target.value });
          },
          confirm: function () {
            e.confirmLev();
          },
        };
      }
      var we = this.state.vdone,
        Te = null;
      if (we) {
        var W = this.find(we.id),
          quotesW = levsDaCard(W),
          Ve = quotesW.reduce(function (s, q) {
            return s + q.itens.length;
          }, 0);
        Te = {
          num: W.num,
          cliente: W.cliente,
          tk: we.tk,
          resumo:
            (quotesW.length > 1 ? quotesW.length + " or\xE7amentos \xB7 " : "") +
            Ve +
            (Ve === 1 ? " item levantado pelo t\xE9cnico" : " itens levantados pelo t\xE9cnico") +
            (W.tecnico ? " (" + W.tecnico + ")" : ""),
          edit: function () {
            e.openLev(W);
          },
          confirm: function () {
            e.confirmVdone();
          },
        };
      }
      var ie = this.state.rep,
        Ee = null;
      if (ie) {
        var f = this.find(ie.id),
          Ke = f.itens.map(function (t) {
            var i =
              t.st === "aplicado"
                ? "Usado " + t.usado + (t.dev ? " \xB7 devolvido " + t.dev : "")
                : t.st === "extra"
                  ? origemLabel(t)
                  : ST_LABEL[t.st] || t.st;
            return { qtd: t.qtd, nome: t.nome, sit: i };
          }),
          se = new Date();
        Ee = {
          num: f.num,
          tipo: tipoLabel(f),
          emitido:
            pad(se.getDate()) +
            "/" +
            pad(se.getMonth() + 1) +
            "/" +
            se.getFullYear() +
            " " +
            hm(se.getTime()),
          status: STAGES[f.stage].name,
          cliente: f.cliente,
          documento: (function () {
            var raw = String(f.documento || f.cpf || f.cnpj || "").trim();
            var d = raw.replace(/\D+/g, "");
            if (!raw) return "—";
            if (d.length === 14)
              return d.replace(
                /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
                "$1.$2.$3/$4-$5",
              );
            if (d.length === 11)
              return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
            return raw;
          })(),
          docLabel: (function () {
            var d = String(f.documento || f.cpf || f.cnpj || "").replace(
              /\D+/g,
              "",
            );
            if (d.length === 14) return "CNPJ";
            if (d.length === 11) return "CPF";
            return "CPF/CNPJ";
          })(),
          cidade: f.cidade,
          servico: f.servico,
          hasObs: !!f.obs,
          obs: f.obs || "",
          origem: [f.orc, f.ticket].filter(Boolean).join(" \xB7 ") || "\u2014",
          equipe: f.tecnico
            ? f.tecnico + (f.auxiliar ? " \xB7 auxiliar: " + f.auxiliar : "")
            : "\u2014",
          agenda: agLabel(f),
          ci: f.ci ? hm(f.ci) : "\u2014",
          co: f.co ? hm(f.co) : "\u2014",
          dur: f.ci && f.co ? dur(f.ci, f.co, f.pausaMs) : "\u2014",
          relTexto: f.rel ? f.rel.texto : "Sem resolu\xE7\xE3o registrada.",
          hasFotos: !!(f.rel && f.rel.fotos.length),
          fotos: f.rel ? f.rel.fotos.join(", ") : "",
          fotosImg: f.rel
            ? f.rel.fotos
                .filter(function (t) {
                  return String(t).charAt(0) === "/";
                })
                .map(function (t, i) {
                  return { url: t, n: i + 1 };
                })
            : [],
          hasMat: Ke.length > 0,
          mat: Ke,
          hasLev: !!f.lev,
          lev: f.lev
            ? f.lev.itens.map(function (t) {
                return { qtd: t.qtd, nome: t.nome, obs: t.obs || "\u2014" };
              })
            : [],
          confEst: f.confBy ? f.confBy.estoque : f.itens.length ? "\u2014" : "Sem material",
          confTec: f.confBy ? f.confBy.tecnico : f.itens.length ? "\u2014" : "Sem material",
          hist: f.hist.map(function (t) {
            return { quando: t.quando, quem: t.quem, acao: t.acao };
          }),
          barText:
            ie.mode === "pdf"
              ? "Para exportar, clique em \u201CGerar PDF\u201D e escolha \u201CSalvar como PDF\u201D na janela de impress\xE3o."
              : "Pr\xE9-visualiza\xE7\xE3o da OS para impress\xE3o.",
          printLabel: ie.mode === "pdf" ? "Gerar PDF" : "Imprimir",
          doPrint: function () {
            try {
              window.print();
            } catch {
              e.showToast(
                "err",
                "A impress\xE3o n\xE3o est\xE1 dispon\xEDvel nesta pr\xE9-visualiza\xE7\xE3o. No sistema real, este bot\xE3o gera o PDF da OS.",
              );
            }
          },
        };
      }
      var J = this.state.req,
        Ce = null;
      if (J) {
        var ke = this.find(J.id);
        Ce = {
          num: ke.num,
          cliente: ke.cliente,
          equipe: ke.tecnico || "Equipe",
          obs: J.obs,
          hasErr: !!J.err,
          err: J.err,
          rows: J.rows.map(function (t, i) {
            function b(p) {
              var w = e.state.req.rows.map(function (g, C) {
                return C === i ? Object.assign({}, g, p) : g;
              });
              e.setReq({ rows: w, err: "" });
            }
            return {
              qtd: t.qtd,
              nome: t.nome,
              qId: "rq-q-" + i,
              nId: "rq-n-" + i,
              onQtd: function (p) {
                b({ qtd: p.target.value });
              },
              onNome: function (p) {
                b({ nome: p.target.value });
              },
              remove: function () {
                var p = e.state.req.rows.filter(function (w, g) {
                  return g !== i;
                });
                e.setReq({ rows: p.length ? p : [{ qtd: "1", nome: "" }] });
              },
            };
          }),
          addRow: function () {
            e.setReq({ rows: e.state.req.rows.concat([{ qtd: "1", nome: "" }]) });
          },
          onObs: function (t) {
            e.setReq({ obs: t.target.value });
          },
          confirm: function () {
            e.confirmReq();
          },
        };
      }
      var Ue = [
          { v: "all", label: "Todas" },
          { v: "pedido", label: "Pedidos (instala\xE7\xE3o)" },
          { v: "manut", label: "Manuten\xE7\xE3o" },
          { v: "monit", label: "Monitoramento" },
          { v: "prev", label: "Preventiva" },
          { v: "ret", label: "Retrabalho" },
          { v: "gar", label: "Garantia" },
          { v: "visita", label: "Or\xE7amento" },
        ].map(function (t) {
          var i = e.state.tipoF === t.v;
          return {
            label: t.label,
            on: i ? "true" : "false",
            cls: "seg-btn" + (i ? " seg-on" : ""),
            pick: function () {
              e.setState({ tipoF: t.v });
            },
          };
        }),
        sitAtual = e.state.sitF || (e.state.soMoni ? "moni" : "all"),
        sitFilters = [
          { v: "all", label: "Todas" },
          { v: "pausada", label: "Pausadas" },
          { v: "moni", label: "Monitorados" },
          { v: "atend", label: "Em atendimento" },
          { v: "app", label: "No app" },
        ].map(function (t) {
          var i = sitAtual === t.v;
          return {
            label: t.label,
            on: i ? "true" : "false",
            cls: "seg-btn" + (i ? " seg-on" : ""),
            pick: function () {
              e.setState({ sitF: t.v, soMoni: t.v === "moni" });
            },
          };
        }),
        X = this.state.tab,
        Ye = this.state.cards.filter(function (t) {
          return t.stage === 4;
        }).length,
        ze = isoOf(TODAY),
        Z = [];
      this.state.cards.forEach(function (t) {
        t.stage === 2 &&
          Array.isArray(t.itens) &&
          t.itens.forEach(function (i) {
            i &&
              i.st === "comprado" &&
              i.prev &&
              i.prev <= ze &&
              Z.push({
                num: t.num,
                qtd: i.qtd,
                nome: i.nome,
                when:
                  i.prev < ze ? "previsto " + dm(i.prev) + " \xB7 atrasado" : "previsto para hoje",
                open: function () {
                  e.setState({ openId: t.id, openAba: "detalhes" });
                },
              });
          });
      });
      var $ = this.state.toast;
      return {
        hasLate: Z.length > 0,
        lateItems: Z,
        lateTitle:
          Z.length +
          (Z.length === 1
            ? " item com previs\xE3o de chegada vencida ou para hoje"
            : " itens com previs\xE3o de chegada vencida ou para hoje"),
        isKanban: X === "kanban",
        isAgenda: X === "agenda",
        cal: U,
        agendaCount: Ye,
        tabKanbanCls: "tab" + (X === "kanban" ? " tab-on" : ""),
        tabAgendaCls: "tab" + (X === "agenda" ? " tab-on" : ""),
        tabKanbanOn: X === "kanban" ? "true" : "false",
        tabAgendaOn: X === "agenda" ? "true" : "false",
        goKanban: function () {
          e.setState({ tab: "kanban" });
        },
        goAgenda: function () {
          e.setState({ tab: "agenda" });
        },
        roles: v,
        showRoles: EU_ADMIN || papeisUi.length > 1,
        showEu: !EU_ADMIN && papeisUi.length <= 1,
        euTxt: EU ? EU.nome + " \xB7 " + (EU.setor_nome || a) : "",
        roleHint: x,
        cols: l,
        showApprovals: o && O.length > 0,
        approvalsTitle:
          O.length +
          (O.length === 1
            ? " retorno aguardando sua aprova\xE7\xE3o"
            : " retornos aguardando sua aprova\xE7\xE3o"),
        approvals: O,
        onSearch: function (t) {
          e.setState({ q: t.target.value });
        },
        hasOpen: !!M,
        open: M || {},
        openAba: this.state.openAba || "detalhes",
        isAbaDetalhes: (this.state.openAba || "detalhes") === "detalhes",
        isAbaMoni: this.state.openAba === "moni",
        isAbaChecklist: this.state.openAba === "checklist",
        isAbaHistorico: this.state.openAba === "historico",
        openAbas: (function () {
          var ativa = e.state.openAba || "detalhes";
          var nCk = n && Array.isArray(n.checks) ? n.checks.length : 0;
          var temMoni = !!(n && n.moni && n.moni.conta);
          var nHist = n && Array.isArray(n.hist) ? n.hist.length : 0;
          return [
            { id: "detalhes", label: "Etapa", extra: "" },
            { id: "moni", label: "Moni", extra: temMoni ? "ok" : "" },
            { id: "checklist", label: "Checklist", extra: nCk ? String(nCk) : "" },
            { id: "historico", label: "Histórico", extra: nHist ? String(nHist) : "" },
          ].map(function (t) {
            return {
              id: t.id,
              label: t.label,
              extra: t.extra,
              hasExtra: !!t.extra,
              on: ativa === t.id,
              cls: "os-mod-tab" + (ativa === t.id ? " os-mod-tab-on" : ""),
              pick: function () {
                e.setState({ openAba: t.id });
              },
            };
          });
        })(),
        closeOpen: function () {
          e.setState({ openId: null, openAba: "detalhes" });
        },
        pausarCom: function (m) {
          e.pausarOs(n.id, m);
        },
        retomar: function () {
          e.retomarOs(n.id);
        },
        excluir: function () {
          e.excluirOs(n.id);
        },
        definirSub: function (sub, cats) {
          e.definirSub(n.id, sub, cats);
        },
        definirEmpresaMensal: function (emp) {
          e.definirEmpresaMensal(n.id, emp);
        },
        abrirOsId: function (id) {
          if (id && e.find(id)) e.setState({ openId: id, openAba: "detalhes" });
        },
        obsDoCheck: function (ck, obs) {
          e.obsDoCheck(n.id, ck, obs);
        },
        anexarCheck: function (cat) {
          e.anexarCheck(n.id, cat);
        },
        tirarCheck: function (ck) {
          e.tirarCheck(n.id, ck);
        },
        marcarCheck: function (ck, item, res, obs) {
          e.marcarCheck(n.id, ck, item, res, obs);
        },
        addFotoCheck:
          n && !(e.soConsulta && e.soConsulta())
            ? function (ck, item, files) {
                e.incluirFotos(n.id, { tipo: "check", ckId: ck, itemId: item }, files);
              }
            : null,
        fotoBusy: e.state.fotoBusy || "",
        hasVincM: !!this.state.vincM,
        vincM: (function () {
          var m = e.state.vincM,
            c = m && e.find(m.id);
          if (!m || !c) return {};
          var fim = fimDaOs(c),
            dias = fim ? diasEntre(fim, isoOf(TODAY)) : null,
            prazo = VINC_PRAZO[m.tipo],
            dentro = dias == null || dias <= prazo;
          return Object.assign({}, m, {
            num: c.num,
            cliente: c.cliente,
            servico: tipoLabel(c) + (c.servico && c.servico !== tipoLabel(c) ? " \xB7 " + c.servico : ""),
            fimTxt: fim
              ? "Finalizada em " + fim.split("-").reverse().join("/") + " \xB7 h\xE1 " + dias + (dias === 1 ? " dia" : " dias") + (c.fech && c.fech.pessoas && c.fech.pessoas.length ? " \xB7 executada por " + c.fech.pessoas.join(", ") : c.tecnico ? " \xB7 equipe " + c.tecnico : "")
              : "Data de finaliza\xE7\xE3o n\xE3o registrada",
            prazoTxt: dentro ? "Dentro do prazo de " + VINC_PRAZO_TXT[m.tipo] : "Fora do prazo de " + VINC_PRAZO_TXT[m.tipo],
            dentro: dentro,
            fora: !dentro,
            hasErr: !!m.err,
            tipos: ["ret", "gar"].map(function (t) {
              return {
                v: t,
                label: VINC_NOME[t],
                info: t === "ret" ? "Falha nossa na instala\xE7\xE3o ou no servi\xE7o \xB7 garantia de 6 meses" : "Defeito do equipamento \xB7 garantia de 1 ano",
                on: m.tipo === t,
                pick: function () {
                  e.setVincM({ tipo: t, foraOk: !1 });
                },
              };
            }),
            onProblema: function (g) {
              e.setVincM({ problema: g.target.value });
            },
            onFora: function (g) {
              e.setVincM({ foraOk: g.target.checked });
            },
            salvar: function () {
              e.salvarVinc();
            },
            fechar: function () {
              e.setState({ vincM: null });
            },
          });
        })(),
        hasTesteM: !!this.state.testeM,
        testeM: (function () {
          var m = e.state.testeM,
            c = m && e.find(m.id);
          if (!m || !c) return {};
          var pr = m.modo === "prorrogar";
          return Object.assign({}, m, {
            num: c.num,
            cliente: c.cliente,
            title: pr ? "Prorrogar teste" : "Colocar OS em teste",
            atual: pr && c.teste ? "Hoje o teste vai at\xE9 " + dm(c.teste.ate) + "." : "",
            hasErr: !!m.err,
            minAte: isoOf(addDays(TODAY, 1)),
            atalhos: [7, 15, 30].map(function (n) {
              return {
                label: n + " dias",
                on: String(n) === String(m.dias),
                pick: function () {
                  e.setTesteM({ dias: String(n) });
                },
              };
            }),
            ateLabel: m.ate ? "Termina em " + m.ate.split("-").reverse().join("/") : "",
            hasMoni: !!m.moni,
            moniV: m.moni
              ? {
                  codigo: String(m.moni.codigo || ""),
                  contas: m.moni.contas.map(function (k) {
                    return {
                      v: String(k.codigo),
                      label:
                        "Conta " + k.conta + (k.particao ? "-" + k.particao : "") + " \xB7 " + (k.nome || "") +
                        (k.empresaNome ? " \xB7 " + k.empresaNome : ""),
                    };
                  }),
                  carregando: !!m.moni.carregando,
                  erro: m.moni.erro || "",
                  vazio: !m.moni.carregando && !m.moni.erro && !m.moni.setores.length,
                  setores: m.moni.setores.map(function (x) {
                    var on = m.moni.sel.indexOf(x.setor) >= 0;
                    return {
                      id: "tst-set-" + x.setor,
                      label: "Setor " + x.setor + (x.descricao ? " \xB7 " + x.descricao : ""),
                      equip: x.equipamento || "",
                      on: on,
                      toggle: function () {
                        e.marcarSetorTeste(x.setor);
                      },
                    };
                  }),
                  resumo: m.moni.sel.length
                    ? m.moni.sel.length + (m.moni.sel.length === 1 ? " setor marcado" : " setores marcados")
                    : "Nenhum setor marcado \xB7 vale para a conta toda",
                  onConta: function (g) {
                    e.escolherContaTeste(g.target.value);
                  },
                }
              : {},
            onDias: function (g) {
              e.setTesteM({ dias: g.target.value });
            },
            onAte: function (g) {
              e.setTesteM({ ate: g.target.value });
            },
            onMotivo: function (g) {
              e.setState({ testeM: Object.assign({}, e.state.testeM, { motivo: g.target.value, err: "" }) });
            },
            salvar: function () {
              e.salvarTeste();
            },
            fechar: function () {
              e.setState({ testeM: null });
            },
          });
        })(),
        hasRet: !!T,
        ret: T || {},
        closeRet: function () {
          e.setState({ ret: null });
        },
        hasSched: !!ce,
        sched: ce || {},
        closeSched: function () {
          e.setState({ sched: null });
        },
        hasExec: !!me,
        exec: me || {},
        hasConf: !!de,
        conf: de || {},
        closeConf: function () {
          e.setState({ conf: null });
        },
        hasAddx: !!le,
        addx: le || {},
        hasNewOs: !!qe,
        newOs: qe || {},
        closeNewOs: function () {
          e.setState({ newOs: null });
        },
        canNewOs: a === "Assist\xEAncia" || o,
        openNewOs: function () {
          e.openNewOs();
        },
        syncingOmie: e.state.syncingOmie || null,
        syncCliLabel: e.state.syncingOmie === "clientes" ? "Sincronizando…" : "Sync clientes",
        syncProdLabel: e.state.syncingOmie === "produtos" ? "Sincronizando…" : "Sync produtos",
        onSyncCli: function () {
          e.syncOmie("clientes");
        },
        onSyncProd: function () {
          e.syncOmie("produtos");
        },
        hasReq: !!Ce,
        req: Ce || {},
        closeReq: function () {
          e.setState({ req: null });
        },
        hasRep: !!Ee,
        rep: Ee || {},
        closeRep: function () {
          e.setState({ rep: null });
        },
        hasLevM: !!xe,
        levM: xe || {},
        closeLevM: function () {
          e.setState({ levM: null });
        },
        hasVdone: !!Te,
        vdone: Te || {},
        closeVdone: function () {
          e.setState({ vdone: null });
        },
        tipoFilters: Ue,
        sitFilters: sitFilters,
        soMoni: sitAtual === "moni",
        toggleSoMoni: function () {
          e.setState({ sitF: sitAtual === "moni" ? "all" : "moni", soMoni: sitAtual !== "moni" });
        },
        closeAddx: function () {
          e.setState({ addx: null });
        },
        closeExec: function () {
          e.setState({ exec: null });
        },
        hasToast: !!$,
        toastMsg: $ ? $.msg : "",
        toastCls: "toast " + ($ && $.kind === "err" ? "toast-err" : "toast-ok"),
      };
    }
  }
  return {
    Component: Component,
    cfg: { colecao: "os", chave: "cards", local: ["role", "eqFilter", "tipoF", "sitF", "soMoni"] },
  };
}
