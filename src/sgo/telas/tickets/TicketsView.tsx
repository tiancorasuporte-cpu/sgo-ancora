/**
 * Tickets — marcação da tela (gerada a partir do template original do SGO, sem alterações de layout).
 * Os valores vêm de `renderVals()` da lógica da tela (ver logica.js).
 */
/* eslint-disable */
// @ts-nocheck
import { Fragment, useEffect, useState } from "react";

import { E, a, arr, chave, css, fn, s, t } from "@/sgo/lib/dc";

import { CampoLocal } from "./CampoLocal";
import { ContaMoniResumo, ContaMoniTicket } from "./ContaMoniTicket";
import { VincResumo, VincTicket } from "./VincTicket";
import { EnderecoResumo, EnderecoTicket } from "./EnderecoTicket";
import { ContasPortal } from "./ContasPortal";

function podeVerContas(eu: { admin?: boolean; setor?: string | null; setores?: string[] } | null) {
  if (!eu) return false;
  if (eu.admin) return true;
  const setores = Array.isArray(eu.setores) ? eu.setores.map(String) : [];
  return setores.includes("ti") || eu.setor === "ti";
}

export function TicketsView({ v }: { v: any }) {
  const [podeContas, setPodeContas] = useState(false);
  const [abaContas, setAbaContas] = useState(false);
  useEffect(() => {
    fetch("/api/eu", { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((eu) => setPodeContas(podeVerContas(eu)))
      .catch(() => setPodeContas(false));
  }, []);
  const verContas = podeContas && abaContas;
  const aba = (cls: unknown, on: boolean) => String(cls || "").replace(" tk-subtab-on", "") + (on ? " tk-subtab-on" : "");
  return (
    <div className="tela-tickets">
      <div className={"z0"}>
        <header className={"z1"}>
          <div className={"z2"}>
            <div className={"z3"}>
              {"Controle interno · todos os setores da Âncora"}
            </div>
            <div className={"z4"}>
              <div className={"z5"}>
                <svg aria-hidden={"true"} width={"16"} height={"16"} viewBox={"0 0 24 24"} fill={"none"} stroke={"#5A5A5A"} strokeWidth={"2"} strokeLinecap={"round"} className={"z6"}>
                  <circle cx={"11"} cy={"11"} r={"7"} />
                  <path d={"M20 20l-3.5-3.5"} />
                </svg>
                <label htmlFor={"tk-busca"} className={"z7"}>
                  {"Buscar ticket"}
                </label>
                <input id={"tk-busca"} className={"search"} type={"search"} placeholder={"Buscar nº, cliente, código ou assunto"} onChange={fn(v["onSearch"])} />
              </div>
            </div>
          </div>
        </header>
        <div className={"z9"}>
          <div className={"za"}>
            <div className={"z4"}>
              <label htmlFor={"tk-user"} className={"zb"}>
                {t(v["userLbl"])}
              </label>
              {E(v["userEscolhe"]) ? (
                <>
                  <select id={"tk-user"} className={"user-sel"} value={s(v["userId"])} onChange={fn(v["onUser"])}>
                    {arr(v["users"]).map((_u1: any, _i1: number) => (
                      <Fragment key={chave(_u1, _i1)}>
                          <option value={a(_u1?.["id"])}>
                            {t(_u1?.["label"])}
                          </option>
                      </Fragment>
                    ))}
                  </select>
                </>
              ) : null}
              {E(v["userNaoEscolhe"]) ? (
                <>
                  <span style={css("font-weight:700;color:#FFD200")}>
                    {t(v["userFixo"])}
                  </span>
                </>
              ) : null}
            </div>
            <div className={"zc"}>
              {t(v["userHint"])}
            </div>
          </div>
        </div>
        <nav aria-label={"Telas"} className={"zd"}>
          <div className={"ze"}>
            <span className={"tab tab-on"} aria-current={"page"}>
              <svg aria-hidden={"true"} width={"16"} height={"16"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2"} strokeLinejoin={"round"}>
                <path d={"M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"} />
              </svg>
              {" Tickets"}
            </span>
            <a className={"tab"} href={"/assistencia/os"} target={"_top"}>
              <svg aria-hidden={"true"} width={"16"} height={"16"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2"} strokeLinecap={"round"}>
                <rect x={"3"} y={"4"} width={"5"} height={"16"} rx={"1"} />
                <rect x={"10"} y={"4"} width={"5"} height={"11"} rx={"1"} />
                <rect x={"17"} y={"4"} width={"4"} height={"7"} rx={"1"} />
              </svg>
              {" Kanban da Assistência (OS)"}
            </a>
          </div>
        </nav>
        <main className={"zf"}>
          {verContas ? null : <div className={"zg"}>
            {arr(v["kpis"]).map((_k2: any, _i2: number) => (
              <Fragment key={chave(_k2, _i2)}>
                  <div className={"kpi"}>
                    <span className={"flabel"}>
                      {t(_k2?.["label"])}
                    </span>
                    <span className={"zh"}>
                      {t(_k2?.["value"])}
                    </span>
                  </div>
              </Fragment>
            ))}
          </div>}
          <div className={"tk-subnav"} role={"tablist"} aria-label={"Tickets"}>
            <button type={"button"} className={a(aba(v["abaTicketsCls"], !verContas && !!v["abaTickets"]))} aria-selected={a(!verContas && v["abaTickets"] ? "true" : "false")} onClick={(e) => { setAbaContas(false); fn(v["onAbaTickets"])?.(e); }}>
              {"Tickets"}
            </button>
            <button type={"button"} className={a(aba(v["abaRecCls"], !verContas && !!v["abaRec"]))} aria-selected={a(!verContas && v["abaRec"] ? "true" : "false")} onClick={(e) => { setAbaContas(false); fn(v["onAbaRec"])?.(e); }}>
              {"Recorrentes"}
            </button>
            {podeContas ? (
              <button type={"button"} className={a(aba("tk-subtab", verContas))} aria-selected={verContas ? "true" : "false"} onClick={() => setAbaContas(true)}>
                {"Contas do portal"}
              </button>
            ) : null}
          </div>
          {verContas ? <ContasPortal /> : <><div className={"zi"}>
            <div className={"zj"}>
              <button type={"button"} className={"btn-ghost tk-filt-btn"} onClick={fn(v["openFiltros"])}>
                <svg aria-hidden={"true"} width={"16"} height={"16"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2"} strokeLinecap={"round"}>
                  <path d={"M4 6h16M7 12h10M10 18h4"} />
                </svg>
                {" Filtros"}
                {E(v["filtrosAtivos"]) ? (
                  <span className={"tk-filt-badge"}>
                    {t(v["filtrosAtivos"])}
                  </span>
                ) : null}
              </button>
              <span className={"zo"}>
                {t(v["listTitle"])}
              </span>
              <div className={"tk-ordem"} role={"group"} aria-label={"Ordem da lista"}>
                {arr(v["ordemOpts"]).map((_oo: any, _io: number) => (
                  <Fragment key={chave(_oo, _io)}>
                    <button type={"button"} className={a(_oo?.["cls"])} aria-pressed={a(_oo?.["on"])} onClick={fn(_oo?.["pick"])}>
                      {t(_oo?.["label"])}
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>
            <div style={css("display:flex;gap:8px;flex-wrap:wrap;align-items:center")}>
              <button className={"btn-ghost"} disabled={E(v["syncingOmie"])} onClick={fn(v["onSyncCli"])}>
                {t(v["syncCliLabel"] || "Sync clientes")}
              </button>
              <LinkPortal />
              <button className={"btn-adv"} onClick={fn(v["openNew"])}>
                <svg aria-hidden={"true"} width={"16"} height={"16"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2.6"} strokeLinecap={"round"}>
                  <path d={"M12 5v14M5 12h14"} />
                </svg>
                {" Novo ticket"}
              </button>
            </div>
          </div>
          <div className={"zm"}>
            <section aria-label={"Lista de tickets"} className={"zn"}>
              {arr(v["list"]).map((_t6: any, _i6: number) => (
                <Fragment key={chave(_t6, _i6)}>
                    <button className={a((_t6?.["cls"] || "") + " tk-row")} onClick={fn(_t6?.["pick"])} aria-label={a(("Ticket " + s(_t6?.["num"]) + ": " + s(_t6?.["catNome"]) + ", " + s(_t6?.["cliente"])))}>
                      <span className={"tk-row-top"}>
                        <span className={"tk-row-id"}>
                          {t(_t6?.["num"])}
                        </span>
                        <span className={a(_t6?.["statusCls"])}>
                          {t(_t6?.["statusNome"])}
                        </span>
                        <span className={a((_t6?.["prioCls"] || "") + " tk-row-prio")}>
                          {t(_t6?.["prio"])}
                        </span>
                        <span className={"tk-row-age"}>
                          {t(_t6?.["idade"])}
                        </span>
                      </span>
                      <span className={"tk-row-main"}>
                        <span className={"tk-row-cat"}>
                          {t(_t6?.["catNome"])}
                        </span>
                        <span className={"tk-row-cli"}>
                          {t(_t6?.["cliente"])}
                        </span>
                      </span>
                    </button>
                </Fragment>
              ))}
              {E(v["listEmpty"]) ? (
                <>
                  <div className={"zv"}>
                    {t(v["abaRec"] ? "Nenhum ticket recorrente nesta fila." : "Nenhum ticket nesta fila.")}
                  </div>
                </>
              ) : null}
              {E(v["hasMore"]) ? (
                <>
                  <button type={"button"} className={"btn-ghost tk-more"} onClick={fn(v["onMore"])}>
                    {t(("Mostrar mais (" + s(v["moreLeft"]) + ")"))}
                  </button>
                </>
              ) : null}
            </section>
            <section aria-label={"Detalhe do ticket"} className={"zw"}>
              {E(v["hasSel"]) ? (
                <>
                  <div className={"zx"}>
                    <div className={"zp"}>
                      <span className={"zy"}>
                        {t(v["sel"]?.["num"])}
                      </span>
                      <span className={a(v["sel"]?.["statusCls"])}>
                        {t(v["sel"]?.["statusNome"])}
                      </span>
                      <span className={a(v["sel"]?.["prioCls"])}>
                        {t(("Prioridade " + s(v["sel"]?.["prio"])))}
                      </span>
                      {E(v["sel"]?.["portal"]) ? (
                        <span className={"badge tk-portal-chip"}>
                          {"Portal"}
                        </span>
                      ) : null}
                      {E(v["sel"]?.["hasRec"]) ? (
                        <span className={"badge tk-rec-chip"}>
                          {t(v["sel"]?.["recChip"])}
                        </span>
                      ) : null}
                    </div>
                    {E(v["sel"]?.["recAtiva"]) ? (
                      <div className={"tk-rec-bar"}>
                        <span className={"tk-rec-bar-txt"}>
                          {"Esta série abre tickets automaticamente."}
                        </span>
                        <button type={"button"} className={"btn-ghost tk-rec-off"} onClick={fn(v["sel"]?.["desativarRec"])}>
                          {"Desativar recorrência"}
                        </button>
                      </div>
                    ) : null}
                    <div className={"zz"}>
                      {t(v["sel"]?.["catNome"])}
                    </div>
                    <div className={"z10"}>
                      {t(v["sel"]?.["cliente"])}
                    </div>
                    {E(v["sel"]?.["portal"]) ? (
                      <div className={"tk-portal-note"}>
                        {"Aberto pelo portal do cliente"}
                        {s(v["sel"]?.["portalDoc"]) ? " · " + s(v["sel"]?.["portalDoc"]) : ""}
                      </div>
                    ) : null}
                    <ContaMoniResumo moni={v["sel"]?.["moni"]} />
                    <EnderecoResumo end={s(v["sel"]?.["endCli"])} tel={s(v["sel"]?.["telCli"])} />
                    <VincResumo vinc={v["sel"]?.["vinc"]} />
                  </div>
                  <div className={"z11"}>
                    <div className={"z12"}>
                      <div className={"z13"}>
                        <span className={"flabel"}>
                          {"Aberto por"}
                        </span>
                        <span className={"z14"}>
                          {t(v["sel"]?.["abertoPor"])}
                        </span>
                      </div>
                      <div className={"z13"}>
                        <span className={"flabel"}>
                          {"Aberto em"}
                        </span>
                        <span className={"z14"}>
                          {t(v["sel"]?.["criado"])}
                        </span>
                      </div>
                      <div className={"z13"}>
                        <span className={"flabel"}>
                          {"Contato"}
                        </span>
                        <span className={"z14"}>
                          {t(v["sel"]?.["contato"])}
                        </span>
                      </div>
                      <div className={"z13"}>
                        <span className={"flabel"}>
                          {"Responsável"}
                        </span>
                        <span className={"z14"}>
                          {t(v["sel"]?.["resp"])}
                        </span>
                      </div>
                    </div>
                    <div className={"z15"}>
                      <span className={"flabel"}>
                        {"Setores envolvidos"}
                      </span>
                      <div className={"z16"}>
                        {arr(v["sel"]?.["setorChips"]).map((_sc8: any, _i8: number) => (
                          <Fragment key={chave(_sc8, _i8)}>
                              <span className={a((s(_sc8?.["cls"]) + " z17"))}>
                                {t(_sc8?.["nome"])}
                              </span>
                          </Fragment>
                        ))}
                      </div>
                    </div>
                    <div className={"z18"}>
                      <span className={"flabel"}>
                        {"Descrição"}
                      </span>
                      <div className={"z19"}>
                        {t(v["sel"]?.["desc"])}
                      </div>
                    </div>
                    {E(v["sel"]?.["hasLev"]) ? (
                      <>
                        <div className={"z15"}>
                          <div className={"z1a"}>
                            <span className={"flabel"}>
                              {"Itens levantados pelo técnico"}
                            </span>
                            <span className={"z1b"}>
                              {t(v["sel"]?.["levOrigem"])}
                            </span>
                          </div>
                          <div className={"z1c"}>
                            <div className={"z1d"}>
                              <span >
                                {"Qtd."}
                              </span>
                              <span >
                                {"Equipamento / serviço"}
                              </span>
                              <span >
                                {"Local / obs."}
                              </span>
                            </div>
                            {arr(v["sel"]?.["levItens"]).map((_lv9: any, _i9: number) => (
                              <Fragment key={chave(_lv9, _i9)}>
                                  <div className={"z1e"}>
                                    <span className={"z1f"}>
                                      {t(_lv9?.["qtd"])}
                                    </span>
                                    <span >
                                      {t(_lv9?.["nome"])}
                                    </span>
                                    <span className={"z1g"}>
                                      {t(_lv9?.["obs"])}
                                    </span>
                                  </div>
                              </Fragment>
                            ))}
                            {E(v["sel"]?.["hasLevObs"]) ? (
                              <>
                                <div className={"z1h"}>
                                  {t(("Observações do técnico: " + s(v["sel"]?.["levObs"])))}
                                </div>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </>
                    ) : null}
                    {E(v["sel"]?.["hasOs"]) ? (
                      <>
                        <div className={"z1i"}>
                          <div className={"z1j"}>
                            <span className={"z1k"}>
                              {t(("OS " + s(v["sel"]?.["os"]) + " aberta a partir deste ticket"))}
                            </span>
                            <span className={"zt"}>
                              {t((s(v["sel"]?.["osTipo"]) + " · acompanhe no Kanban da Assistência"))}
                            </span>
                          </div>
                          <a className={"btn-dark"} href={"/assistencia/os"} target={"_top"}>
                            {"Ver no Kanban"}
                          </a>
                        </div>
                      </>
                    ) : null}
                    <div className={"z1l"}>
                      <h3 className={"z1m"}>
                        {"Histórico"}
                      </h3>
                      {arr(v["sel"]?.["timeline"]).map((_ev10: any, _i10: number) => (
                        <Fragment key={chave(_ev10, _i10)}>
                            <div className={"z1n"}>
                              <span className={a(_ev10?.["dotCls"])} aria-hidden={"true"}>
                                <svg width={"14"} height={"14"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2.4"} strokeLinecap={"round"} strokeLinejoin={"round"}>
                                  <circle cx={"12"} cy={"12"} r={"3"} />
                                </svg>
                              </span>
                              <div className={"z1o"}>
                                <div className={"z1p"}>
                                  <span className={"z1q"}>
                                    {t(_ev10?.["titulo"])}
                                  </span>
                                  <span className={"z1r"}>
                                    {t((s(_ev10?.["quando"]) + " · " + s(_ev10?.["quem"])))}
                                  </span>
                                </div>
                                {E(_ev10?.["hasTexto"]) ? (
                                  <>
                                    <div className={"z1s"}>
                                      {t(_ev10?.["texto"])}
                                    </div>
                                  </>
                                ) : null}
                                {E(_ev10?.["hasAnexos"]) ? (
                                  <>
                                    <div className={"z1t"}>
                                      {arr(_ev10?.["anexos"]).map((_ax11: any, _i11: number) => (
                                        <Fragment key={chave(_ax11, _i11)}>
                                            {E(_ax11?.["hasUrl"]) ? (
                                              <>
                                                <button type={"button"} className={"tk-anexo-btn"} onClick={fn(_ax11?.["open"])} title={a(_ax11?.["name"])}>
                                                  <img className={"thumb"} src={a(_ax11?.["url"])} alt={a(_ax11?.["name"])} />
                                                </button>
                                              </>
                                            ) : null}
                                            {E(_ax11?.["noUrl"]) ? (
                                              <>
                                                <button type={"button"} className={"file-chip"} onClick={fn(_ax11?.["open"])}>
                                                  <svg aria-hidden={"true"} width={"14"} height={"14"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2"} strokeLinejoin={"round"}>
                                                    <rect x={"3"} y={"3"} width={"18"} height={"18"} rx={"2"} />
                                                    <circle cx={"9"} cy={"9"} r={"2"} />
                                                    <path d={"M21 15l-5-5L5 21"} />
                                                  </svg>
                                                  {t((" " + s(_ax11?.["name"])))}
                                                </button>
                                              </>
                                            ) : null}
                                        </Fragment>
                                      ))}
                                    </div>
                                  </>
                                ) : null}
                              </div>
                            </div>
                        </Fragment>
                      ))}
                    </div>
                    <div className={"z1u"}>
                      <div role={"group"} aria-label={"Ações do ticket"} className={"z1t"}>
                        {arr(v["sel"]?.["actions"]).map((_ac12: any, _i12: number) => (
                          <Fragment key={chave(_ac12, _i12)}>
                              <button className={a(_ac12?.["cls"])} aria-pressed={a(_ac12?.["on"])} onClick={fn(_ac12?.["pick"])}>
                                {t(_ac12?.["label"])}
                              </button>
                          </Fragment>
                        ))}
                      </div>
                      {E(v["sel"]?.["hasNote"]) ? (
                        <>
                          <div className={"z1v"}>
                            {t(v["sel"]?.["note"])}
                          </div>
                        </>
                      ) : null}
                      {E(v["form"]?.["show"]) ? (
                        <>
                          <div className={"z1w"}>
                            {E(v["form"]?.["isFwd"]) ? (
                              <>
                                <div className={"z15"}>
                                  <span className={"flabel"}>
                                    {"Encaminhar para"}
                                  </span>
                                  <div className={"z16"}>
                                    {arr(v["form"]?.["fwdOpts"]).map((_fo13: any, _i13: number) => (
                                      <Fragment key={chave(_fo13, _i13)}>
                                          <button className={a(_fo13?.["cls"])} aria-pressed={a(_fo13?.["on"])} onClick={fn(_fo13?.["pick"])}>
                                            {t(_fo13?.["nome"])}
                                          </button>
                                      </Fragment>
                                    ))}
                                  </div>
                                  {E(v["form"]?.["canRemoveMine"]) ? (
                                    <>
                                      <label className={"chk"} htmlFor={"fwd-rm"}>
                                        <input id={"fwd-rm"} type={"checkbox"} checked={E(v["form"]?.["removeMine"])} onChange={fn(v["form"]?.["onRemoveMine"])} />
                                        {t(("Retirar meu setor (" + s(v["form"]?.["mySetor"]) + ") do ticket"))}
                                      </label>
                                    </>
                                  ) : null}
                                </div>
                              </>
                            ) : null}
                            {E(v["form"]?.["isOs"]) ? (
                              <>
                                <div className={"z1x"}>
                                  <div className={"zi"} style={css("margin:0 0 4px")}>
                                    <span className={"flabel"} style={css("margin:0")}>
                                      {"Abrir ordem de serviço"}
                                    </span>
                                    <button type={"button"} className={"btn-ghost"} onClick={fn(v["form"]?.["cancel"])}>
                                      {"Cancelar"}
                                    </button>
                                  </div>
                                  {v["form"]?.["osVinc"] ? (
                                    <div className={"tk-vinc-res"}>
                                      <b>{"Vai abrir como " + s(v["form"]?.["osVinc"])}</b>
                                      <span>{"A OS nasce vinculada à original e vai para “Aguardando agendamento”. No fechamento a Assistência confirma se foi mesmo retrabalho/garantia ou se cobra do cliente."}</span>
                                    </div>
                                  ) : null}
                                  {!v["form"]?.["osVinc"] ? (
                                    <span className={"flabel"}>{"Tipo de OS"}</span>
                                  ) : null}
                                  <div role={"radiogroup"} aria-label={"Tipo de OS"} className={"z1y"}>
                                    {arr(v["form"]?.["osVinc"] ? [] : v["form"]?.["osTipos"]).map((_ot14: any, _i14: number) => (
                                      <Fragment key={chave(_ot14, _i14)}>
                                          <button className={a(_ot14?.["cls"])} role={"radio"} aria-checked={a(_ot14?.["on"])} onClick={fn(_ot14?.["pick"])}>
                                            <span className={"eq-dot"} aria-hidden={"true"}>
                                            </span>
                                            <span className={"z1z"}>
                                              <span className={"z1q"}>
                                                {t(_ot14?.["label"])}
                                              </span>
                                              <span className={"z20"}>
                                                {t(_ot14?.["info"])}
                                              </span>
                                            </span>
                                          </button>
                                      </Fragment>
                                    ))}
                                  </div>
                                  {E(v["form"]?.["osHasSub"]) ? (
                                    <>
                                      <div className={"z18"}>
                                        <label className={"flabel"} htmlFor={"os-sub"}>
                                          {t(v["form"]?.["osSubLabel"])}
                                        </label>
                                        <select id={"os-sub"} className={"field"} value={s(v["form"]?.["osSub"])} onChange={fn(v["form"]?.["onOsSub"])}>
                                          <option value={""}>
                                            {"Selecione"}
                                          </option>
                                          {arr(v["form"]?.["subs"]).map((_sb15: any, _i15: number) => (
                                            <Fragment key={chave(_sb15, _i15)}>
                                                <option value={a(_sb15)}>
                                                  {t(_sb15)}
                                                </option>
                                            </Fragment>
                                          ))}
                                        </select>
                                      </div>
                                    </>
                                  ) : null}
                                  {E(v["form"]?.["osIsPedido"]) ? (
                                    <>
                                      <div className={"z18"}>
                                        <label className={"flabel"} htmlFor={"os-orc"}>
                                          {"Nº do orçamento aprovado"}
                                        </label>
                                        <input id={"os-orc"} className={"field"} type={"text"} placeholder={"Ex.: ORC-2026-00150"} value={s(v["form"]?.["osOrc"])} onChange={fn(v["form"]?.["onOsOrc"])} />
                                      </div>
                                    </>
                                  ) : null}
                                </div>
                              </>
                            ) : null}
                            <div className={"z18"}>
                              <label className={"flabel"} htmlFor={"tk-texto"}>
                                {t(v["form"]?.["textLabel"])}
                              </label>
                              <CampoLocal id={"tk-texto"} className={"field z21"} rows={4} placeholder={a(v["form"]?.["textPh"])} value={s(v["form"]?.["text"])} resetKey={s(v["form"]?.["formKey"])} onChange={fn(v["form"]?.["onText"])} onPaste={fn(v["form"]?.["onPaste"])} />
                              <span className={"z2f"}>
                                {"Dica: Ctrl+V cola print da área de transferência."}
                              </span>
                            </div>
                            {E(v["form"]?.["allowFiles"]) ? (
                              <>
                                <div className={"z15"}>
                                  <label className={"flabel"} htmlFor={"tk-files"}>
                                    {"Prints / anexos"}
                                  </label>
                                  <div className={"tk-paste-zone"} tabIndex={0} onPaste={fn(v["form"]?.["onPaste"])}>
                                    <input id={"tk-files"} type={"file"} accept={"image/*,.pdf"} multiple={true} onChange={fn(v["form"]?.["onFiles"])} className={"z22"} />
                                    <span className={"z2f"}>
                                      {"Escolha arquivos acima ou clique nesta área e use Ctrl+V para colar print"}
                                    </span>
                                  </div>
                                  {E(v["form"]?.["hasFiles"]) ? (
                                    <>
                                      <div className={"z1t"}>
                                        {arr(v["form"]?.["files"]).map((_ff16: any, _i16: number) => (
                                          <Fragment key={chave(_ff16, _i16)}>
                                              <div className={"tk-anexo-item"}>
                                                {E(_ff16?.["hasUrl"]) ? (
                                                  <img className={"thumb"} src={a(_ff16?.["url"])} alt={a(_ff16?.["name"])} />
                                                ) : (
                                                  <span className={"file-chip"}>
                                                    {t(_ff16?.["name"])}
                                                  </span>
                                                )}
                                                <button
                                                  type={"button"}
                                                  className={"tk-anexo-rm"}
                                                  aria-label={"Remover anexo"}
                                                  onClick={(ev) => {
                                                    ev.preventDefault();
                                                    ev.stopPropagation();
                                                    const rm = _ff16?.["remove"];
                                                    if (typeof rm === "function") rm();
                                                  }}
                                                >
                                                  {"×"}
                                                </button>
                                              </div>
                                          </Fragment>
                                        ))}
                                      </div>
                                    </>
                                  ) : null}
                                </div>
                              </>
                            ) : null}
                            {E(v["form"]?.["hasErr"]) ? (
                              <>
                                <div role={"alert"} className={"z23"}>
                                  {t(v["form"]?.["err"])}
                                </div>
                              </>
                            ) : null}
                            <div className={"z24"}>
                              <button className={"btn-ghost"} onClick={fn(v["form"]?.["cancel"])}>
                                {"Cancelar"}
                              </button>
                              <button className={"btn-adv"} onClick={fn(v["form"]?.["submit"])}>
                                {t(v["form"]?.["submitLabel"])}
                              </button>
                            </div>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>
                </>
              ) : null}
              {E(v["noSel"]) ? (
                <>
                  <div className={"z25"}>
                    {"Selecione um ticket na lista para ver os detalhes."}
                  </div>
                </>
              ) : null}
            </section>
          </div></>}
        </main>
        {E(v["hasNew"]) ? (
          <>
            <div className={"z26"}>
              <div role={"dialog"} aria-modal={"true"} aria-label={a(v["nt"]?.["titulo"] || "Novo ticket")} className={"z27"}>
                <div className={"z28"}>
                  <div className={"z1j"}>
                    <span className={"z29"}>
                      {t((s(v["nt"]?.["num"]) + " · aberto por " + s(v["nt"]?.["por"])))}
                    </span>
                    <span className={"z2a"}>
                      {t(v["nt"]?.["titulo"] || "Novo ticket")}
                    </span>
                  </div>
                  <button className={"x-btn z2b"} onClick={fn(v["closeNew"])} aria-label={"Cancelar"}>
                    <svg aria-hidden={"true"} width={"20"} height={"20"} viewBox={"0 0 24 24"} fill={"none"} stroke={"currentColor"} strokeWidth={"2"} strokeLinecap={"round"}>
                      <path d={"M6 6l12 12M18 6L6 18"} />
                    </svg>
                  </button>
                </div>
                <div className={"z2c"}>
                  <div className={"z2d"}>
                    <div className={"z18"}>
                      <label className={"flabel"} htmlFor={"nt-cat"}>
                        {"Assunto"}
                      </label>
                      <select id={"nt-cat"} className={"field"} value={s(v["nt"]?.["cat"])} onChange={fn(v["nt"]?.["onCat"])}>
                        <option value={""}>
                          {"Selecione"}
                        </option>
                        {arr(v["nt"]?.["cats"]).map((_ct17: any, _i17: number) => (
                          <Fragment key={chave(_ct17, _i17)}>
                              <option value={a(_ct17?.["id"])}>
                                {t(_ct17?.["nome"])}
                              </option>
                          </Fragment>
                        ))}
                      </select>
                    </div>
                    <div className={"z18"}>
                      <label className={"flabel"} htmlFor={"nt-prio"}>
                        {"Prioridade"}
                      </label>
                      <select id={"nt-prio"} className={"field"} value={s(v["nt"]?.["prio"])} onChange={fn(v["nt"]?.["onPrio"])}>
                        <option value={"Baixa"}>
                          {"Baixa"}
                        </option>
                        <option value={"Normal"}>
                          {"Normal"}
                        </option>
                        <option value={"Alta"}>
                          {"Alta"}
                        </option>
                        <option value={"Urgente"}>
                          {"Urgente"}
                        </option>
                      </select>
                    </div>
                  </div>
                  <div className={"z18"}>
                    <label className={"flabel"} htmlFor={"nt-cli"}>
                      {"Cliente"}
                    </label>
                    <input id={"nt-cli"} className={"field"} type={"text"} placeholder={"Digite nome ou CNPJ/CPF (Omie)"} autoComplete={"off"} value={s(v["nt"]?.["cli"])} onChange={fn(v["nt"]?.["onCli"])} />
                  </div>
                  <ContaMoniTicket cli={s(v["nt"]?.["cli"])} moni={v["nt"]?.["moni"]} onMoni={v["nt"]?.["onMoni"]} />
                  <EnderecoTicket mostrar={!!v["nt"]?.["mostraEnd"]} end={s(v["nt"]?.["end"])} tel={s(v["nt"]?.["tel"])} onDados={v["nt"]?.["onDados"]} />
                  <VincTicket cli={s(v["nt"]?.["cli"])} vinc={v["nt"]?.["vinc"]} onVinc={v["nt"]?.["onVinc"]} pode={!!v["nt"]?.["podeVinc"]} />
                  <div className={"z18"}>
                    <label className={"flabel"} htmlFor={"nt-contato"}>
                      {"Contato (quem falou com a Âncora)"}
                    </label>
                    <input id={"nt-contato"} className={"field"} type={"text"} placeholder={"Ex.: o próprio cliente, por telefone"} value={s(v["nt"]?.["contato"])} onChange={fn(v["nt"]?.["onContato"])} />
                  </div>
                  <div className={"z18"}>
                    <label className={"flabel"} htmlFor={"nt-desc"}>
                      {"Descrição"}
                    </label>
                    <CampoLocal id={"nt-desc"} className={"field z21"} rows={3} placeholder={"O que foi relatado? (Ctrl+V cola print)"} value={s(v["nt"]?.["desc"])} resetKey={s(v["nt"]?.["formKey"])} onChange={fn(v["nt"]?.["onDesc"])} onPaste={fn(v["nt"]?.["onPaste"])} />
                  </div>
                  <div className={"z15"}>
                    <span className={"flabel"}>
                      {"Setores responsáveis (um ou mais)"}
                    </span>
                    <div className={"z16"}>
                      {arr(v["nt"]?.["setorOpts"]).map((_so18: any, _i18: number) => (
                        <Fragment key={chave(_so18, _i18)}>
                            <button className={a(_so18?.["cls"])} aria-pressed={a(_so18?.["on"])} onClick={fn(_so18?.["pick"])}>
                              {t(_so18?.["nome"])}
                            </button>
                        </Fragment>
                      ))}
                    </div>
                    <span className={"z2f"}>
                      {"O assunto já sugere os setores; ajuste se precisar envolver mais alguém."}
                    </span>
                  </div>
                  {!E(v["nt"]?.["isEdit"]) ? (
                    <div className={"tk-rec-box"}>
                      <button
                        type={"button"}
                        className={a("tk-rec-toggle" + (v["nt"]?.["recorrente"] ? " tk-rec-on" : ""))}
                        aria-pressed={a(v["nt"]?.["recorrente"] ? "true" : "false")}
                        onClick={fn(v["nt"]?.["onRecorrente"])}
                      >
                        <span className={"tk-rec-mark"} aria-hidden={"true"}>
                          {t(v["nt"]?.["recorrente"] ? "✓" : "")}
                        </span>
                        <span>{"Recorrente"}</span>
                      </button>
                      {E(v["nt"]?.["recorrente"]) ? (
                        <div className={"tk-rec-fields"}>
                          <div className={"z18"}>
                            <label className={"flabel"} htmlFor={"nt-rec-freq"}>
                              {"Frequência"}
                            </label>
                            <select id={"nt-rec-freq"} className={"field"} value={s(v["nt"]?.["recFreq"])} onChange={fn(v["nt"]?.["onRecFreq"])}>
                              <option value={"diaria"}>{"1× por dia"}</option>
                              <option value={"semanal"}>{"1× por semana"}</option>
                              <option value={"mensal"}>{"1× por mês"}</option>
                            </select>
                          </div>
                          <div className={"z18"}>
                            <label className={"flabel"} htmlFor={"nt-rec-inicio"}>
                              {"Início"}
                            </label>
                            <input id={"nt-rec-inicio"} className={"field"} type={"date"} value={s(v["nt"]?.["recInicio"])} onChange={fn(v["nt"]?.["onRecInicio"])} />
                          </div>
                          <div className={"z18"}>
                            <label className={"flabel"} htmlFor={"nt-rec-fim"}>
                              {"Término"}
                            </label>
                            <select id={"nt-rec-fim"} className={"field"} value={v["nt"]?.["recSemFim"] ? "1" : "0"} onChange={fn(v["nt"]?.["onRecSemFim"])}>
                              <option value={"1"}>{"Sem fim (desativar depois)"}</option>
                              <option value={"0"}>{"Após N vezes"}</option>
                            </select>
                          </div>
                          {!E(v["nt"]?.["recSemFim"]) ? (
                            <div className={"z18"}>
                              <label className={"flabel"} htmlFor={"nt-rec-qtd"}>
                                {"Quantidade"}
                              </label>
                              <input id={"nt-rec-qtd"} className={"field"} type={"number"} min={1} max={1000} value={s(v["nt"]?.["recQtd"])} onChange={fn(v["nt"]?.["onRecQtd"])} />
                            </div>
                          ) : null}
                          <span className={"z2f"}>
                            {"Todo dia/semana/mês o sistema abre um ticket igual a este automaticamente."}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className={"z15"}>
                    <label className={"flabel"} htmlFor={"nt-files"}>
                      {"Prints / anexos (opcional)"}
                    </label>
                    <div className={"tk-paste-zone"} tabIndex={0} onPaste={fn(v["nt"]?.["onPaste"])}>
                      <input id={"nt-files"} type={"file"} accept={"image/*,.pdf"} multiple={true} onChange={fn(v["nt"]?.["onFiles"])} className={"z22"} />
                      <span className={"z2f"}>
                        {"Escolha arquivos acima ou clique nesta área e use Ctrl+V para colar print"}
                      </span>
                    </div>
                    {E(v["nt"]?.["hasFiles"]) ? (
                      <>
                        <div className={"z1t"}>
                          {arr(v["nt"]?.["files"]).map((_nf: any, _inf: number) => (
                            <Fragment key={chave(_nf, _inf)}>
                              <div className={"tk-anexo-item"}>
                                {E(_nf?.["hasUrl"]) ? (
                                  <img className={"thumb"} src={a(_nf?.["url"])} alt={a(_nf?.["name"])} />
                                ) : (
                                  <span className={"file-chip"}>
                                    {t(_nf?.["name"])}
                                  </span>
                                )}
                                <button
                                  type={"button"}
                                  className={"tk-anexo-rm"}
                                  aria-label={"Remover anexo"}
                                  onClick={(ev) => {
                                    ev.preventDefault();
                                    ev.stopPropagation();
                                    const rm = _nf?.["remove"];
                                    if (typeof rm === "function") rm();
                                  }}
                                >
                                  {"×"}
                                </button>
                              </div>
                            </Fragment>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </div>
                  {E(v["nt"]?.["hasErr"]) ? (
                    <>
                      <div role={"alert"} className={"z23"}>
                        {t(v["nt"]?.["err"])}
                      </div>
                    </>
                  ) : null}
                  <div className={"z2g"}>
                    <button className={"btn-ghost z2h"} onClick={fn(v["closeNew"])}>
                      {"Cancelar"}
                    </button>
                    <button className={"btn-adv"} onClick={fn(v["nt"]?.["confirm"])} disabled={!!v["nt"]?.["recEnviando"]}>
                      {t(v["nt"]?.["confirmLabel"] || (v["nt"]?.["isEdit"] ? "Salvar alterações" : "Abrir ticket"))}
                    </button>
                  </div>
                </div>
              </div>
              {E(v["nt"]?.["hasDup"]) ? (
                <div className={"tk-dup-fundo"}>
                  <div role={"alertdialog"} aria-modal={"true"} aria-labelledby={"tk-dup-tit"} aria-describedby={"tk-dup-txt"} className={"tk-dup"}>
                    <h2 id={"tk-dup-tit"} className={"tk-dup-tit"}>
                      {"Já existe ticket aberto para este cliente"}
                    </h2>
                    <p id={"tk-dup-txt"} className={"tk-dup-txt"}>
                      {t("O cliente " + s(v["nt"]?.["dupCli"]).trim() + " já tem " + (arr(v["nt"]?.["dupList"]).length === 1 ? "um ticket em aberto" : arr(v["nt"]?.["dupList"]).length + " tickets em aberto") + ":")}
                    </p>
                    <ul className={"tk-dup-lista"}>
                      {arr(v["nt"]?.["dupList"]).map((_d: any, _id: number) => (
                        <li key={chave(_d, _id)}>
                          <strong>{t(_d?.["num"])}</strong>
                          {t(" · " + s(_d?.["status"]) + (s(_d?.["cat"]) ? " · " + s(_d?.["cat"]) : ""))}
                          {s(_d?.["desc"]) ? <span className={"tk-dup-desc"}>{t(_d?.["desc"])}</span> : null}
                        </li>
                      ))}
                    </ul>
                    <p className={"tk-dup-perg"}>
                      {"Mesmo assim, deseja criar um novo ticket?"}
                    </p>
                    <div className={"tk-dup-acoes"}>
                      <button type={"button"} className={"btn-ghost"} onClick={fn(v["nt"]?.["dupNao"])} autoFocus={true}>
                        {"Não"}
                      </button>
                      <button type={"button"} className={"btn-adv"} onClick={fn(v["nt"]?.["dupSim"])}>
                        {"Sim, criar ticket"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
        {E(v["hasToast"]) ? (
          <>
            <div className={a(v["toastCls"])} role={"status"} aria-live={"polite"}>
              <span >
                {t(v["toastMsg"])}
              </span>
              {E(v["toastKanban"]) ? (
                <>
                  <a href={"/assistencia/os"} target={"_top"}>
                    {"Abrir Kanban"}
                  </a>
                </>
              ) : null}
            </div>
          </>
        ) : null}
        {E(v["filtrosOpen"]) ? (
          <>
            <div className={"tk-filt-shade"} onClick={fn(v["closeFiltros"])} aria-hidden={"true"} />
            <aside className={"tk-filt-panel"} role={"dialog"} aria-modal={"true"} aria-label={"Filtros"}>
              <div className={"tk-filt-head"}>
                <strong>{"Filtros"}</strong>
                <button type={"button"} className={"x-btn"} onClick={fn(v["closeFiltros"])} aria-label={"Fechar filtros"}>
                  {"×"}
                </button>
              </div>
              <div className={"tk-filt-tabs"}>
                <span className={"tk-filt-tab on"}>{"Todos"}</span>
              </div>
              <div className={"tk-filt-body"}>
                <div className={"tk-filt-info"}>
                  {"Por padrão aparecem os não resolvidos dos últimos 7 dias. Ajuste abaixo se precisar."}
                </div>
                <div className={"tk-filt-search"}>
                  <input className={"field"} type={"search"} placeholder={"Pesquisar nº, cliente, código…"} onChange={fn(v["onSearch"])} />
                </div>

                <div className={"tk-filt-card"}>
                  <div className={"tk-filt-card-h tk-ordem-h"}>
                    <span>{"Por ordem"}</span>
                  </div>
                  <div className={"tk-filt-card-b"}>
                    {arr(v["ordemOpts"]).map((_oo2: any, _io2: number) => (
                      <Fragment key={chave(_oo2, _io2)}>
                        <button type={"button"} className={a(_oo2?.["clsFilt"])} aria-pressed={a(_oo2?.["on"])} onClick={fn(_oo2?.["pick"])}>
                          <span className={"tk-filt-box"} aria-hidden={"true"} />
                          {t(_oo2?.["label"])}
                        </button>
                      </Fragment>
                    ))}
                  </div>
                </div>

                <div className={"tk-filt-card"}>
                  <button type={"button"} className={"tk-filt-card-h"} onClick={fn(v["onToggleFila"])}>
                    <span>{"Por fila"}</span>
                    <span>{E(v["secFila"]) ? "▾" : "▸"}</span>
                  </button>
                  {E(v["secFila"]) ? (
                    <div className={"tk-filt-card-b"}>
                      {arr(v["queues"]).map((_qq3: any, _i3: number) => (
                        <Fragment key={chave(_qq3, _i3)}>
                          <button type={"button"} className={a(_qq3?.["cls"])} aria-pressed={a(_qq3?.["on"])} onClick={fn(_qq3?.["pick"])}>
                            <span className={"tk-filt-box"} aria-hidden={"true"} />
                            {t(_qq3?.["label"])}
                            <span className={"seg-count"}>{t(_qq3?.["count"])}</span>
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className={"tk-filt-card"}>
                  <button type={"button"} className={"tk-filt-card-h"} onClick={fn(v["onToggleSituacao"])}>
                    <span>{"Por situação"}</span>
                    <span>{E(v["secSituacao"]) ? "▾" : "▸"}</span>
                  </button>
                  {E(v["secSituacao"]) ? (
                    <div className={"tk-filt-card-b"}>
                      {arr(v["statusF"]).map((_sf4: any, _i4: number) => (
                        <Fragment key={chave(_sf4, _i4)}>
                          <button type={"button"} className={a(_sf4?.["cls"])} aria-pressed={a(_sf4?.["on"])} onClick={fn(_sf4?.["pick"])}>
                            <span className={"tk-filt-box"} aria-hidden={"true"} />
                            {t(_sf4?.["label"])}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className={"tk-filt-card"}>
                  <button type={"button"} className={"tk-filt-card-h"} onClick={fn(v["onTogglePeriodo"])}>
                    <span>{"Por período"}</span>
                    <span>{E(v["secPeriodo"]) ? "▾" : "▸"}</span>
                  </button>
                  {E(v["secPeriodo"]) ? (
                    <div className={"tk-filt-card-b"}>
                      {arr(v["periodoF"]).map((_pf: any, _ip: number) => (
                        <Fragment key={chave(_pf, _ip)}>
                          <button type={"button"} className={a(_pf?.["cls"])} aria-pressed={a(_pf?.["on"])} onClick={fn(_pf?.["pick"])}>
                            <span className={"tk-filt-box"} aria-hidden={"true"} />
                            {t(_pf?.["label"])}
                          </button>
                        </Fragment>
                      ))}
                      <div className={"tk-filt-dates"}>
                        <label className={"flabel"} htmlFor={"tk-de"}>{"De"}</label>
                        <input id={"tk-de"} className={"field"} type={"date"} value={s(v["dataDe"])} onChange={fn(v["onDataDe"])} />
                        <label className={"flabel"} htmlFor={"tk-ate"}>{"Até"}</label>
                        <input id={"tk-ate"} className={"field"} type={"date"} value={s(v["dataAte"])} onChange={fn(v["onDataAte"])} />
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className={"tk-filt-card"}>
                  <button type={"button"} className={"tk-filt-card-h"} onClick={fn(v["onToggleSetor"])}>
                    <span>{"Por setor"}</span>
                    <span>{E(v["secSetor"]) ? "▾" : "▸"}</span>
                  </button>
                  {E(v["secSetor"]) ? (
                    <div className={"tk-filt-card-b"}>
                      <button type={"button"} className={a(v["setorAllCls"])} aria-pressed={a(v["setorAllOn"])} onClick={fn(v["onSetorAll"])}>
                        <span className={"tk-filt-box"} aria-hidden={"true"} />
                        {"Todos os setores"}
                      </button>
                      {arr(v["setores"]).map((_st5: any, _i5: number) => (
                        <Fragment key={chave(_st5, _i5)}>
                          <button type={"button"} className={a(_st5?.["cls"])} aria-pressed={a(_st5?.["on"])} onClick={fn(_st5?.["pick"])}>
                            <span className={"tk-filt-box"} aria-hidden={"true"} />
                            {t(_st5?.["nome"])}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className={"tk-filt-foot"}>
                <button type={"button"} className={"btn-ghost"} onClick={fn(v["limparFiltros"])}>
                  {"Limpar"}
                </button>
                <button type={"button"} className={"btn-adv"} onClick={fn(v["closeFiltros"])}>
                  {"Aplicar"}
                </button>
              </div>
            </aside>
          </>
        ) : null}
        {E(v["hasLightbox"]) ? (
          <>
            <div className={"tk-lightbox"} role={"dialog"} aria-modal={"true"} aria-label={"Anexo"} onClick={fn(v["closeLightbox"])}>
              <button type={"button"} className={"x-btn tk-lightbox-x"} onClick={fn(v["closeLightbox"])} aria-label={"Fechar"}>
                {"×"}
              </button>
              <img className={"tk-lightbox-img"} src={a(v["lightbox"]?.["url"])} alt={a(v["lightbox"]?.["name"])} onClick={(e) => e.stopPropagation()} />
              <div className={"tk-lightbox-cap"}>
                {t(v["lightbox"]?.["name"])}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function LinkPortal() {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost tk-portal-link"
      onClick={() => {
        const url = location.origin + "/chamado";
        const pronto = () => {
          setOk(true);
          setTimeout(() => setOk(false), 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(pronto).catch(() => window.prompt("Link do portal de chamados de TI", url));
        } else {
          window.prompt("Link do portal de chamados de TI", url);
        }
      }}
    >
      {ok ? "Link copiado" : "Link do portal TI"}
    </button>
  );
}
