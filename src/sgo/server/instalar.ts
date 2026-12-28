/**
 * SGO Âncora — instalação automática no primeiro acesso.
 *
 * Se o banco ainda não tem o schema `sgo`, roda os scripts de `sgo/banco/`
 * (estrutura, cadastros-base, compatibilidade e usuário superadmin). Também cria as
 * tabelas do sistema base (`ensureSchema`) e copia os arquivos iniciais do SGO
 * (telas, central de ajuda, logo, softphone) para a pasta de arquivos, se estiver vazia.
 */
import "@tanstack/react-start/server-only";
import { cp, mkdir, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { sgoSql } from "./d1";

let pronto: Promise<void> | null = null;

export function garantirInstalacao() {
  if (!pronto) {
    pronto = instalar().catch((e: Error) => {
      pronto = null;
      const onde = `${process.env["PGHOST"] || "?"}:${process.env["PGPORT"] || "5432"}`;
      const msg =
        `Não consegui usar o PostgreSQL em ${onde} (${e.message}). ` +
        "Confira se o PostgreSQL está instalado e rodando (Serviços do Windows › postgresql) " +
        "e se a porta e a senha do arquivo .env estão certas.";
      console.error("[sgo] " + msg);
      throw new Error(msg);
    });
  }
  return pronto;
}

async function instalar() {
  const sql = sgoSql();
  const [r] = await sql`select to_regclass('sgo.usuarios') is not null as ok`;
  if (!r?.["ok"]) {
    console.info("[sgo] criando o banco do SGO (schema sgo)…");
    const pasta = resolve(process.cwd(), "sgo/banco");
    const arquivos = (await readdir(pasta)).filter((f) => /^\d{2}-.*\.sql$/.test(f)).sort();
    for (const f of arquivos) await sql.unsafe(await readFile(join(pasta, f), "utf8"));
    console.info("[sgo] banco do SGO criado. Entre com superadmin / trocar123.");
  }
  const { ensureSchema } = await import("@/db/schema");
  await ensureSchema();
  await garantirExtrasUsuarios(sql);
  await garantirPrecificacao(sql);
  await garantirLevantamentosVarios(sql);
  await garantirMoniVinculos(sql);
  const { garantirPreventivas } = await import("./preventivas");
  await garantirPreventivas(sql);
  const { garantirRateio } = await import("./contrato-rateio");
  await garantirRateio(sql);
  const { garantirTicketRecorrencias } = await import("./ticket-recorrencias");
  await garantirTicketRecorrencias(sql);
  await garantirTicketEmTeste(sql);
  const { garantirPostosServico } = await import("./postos-servico");
  await garantirPostosServico(sql);
  const { garantirOrcamentoPostos } = await import("./orcamento-postos");
  await garantirOrcamentoPostos(sql);
  const { garantirRastreamento } = await import("./rastreamento");
  await garantirRastreamento(sql);
  const { garantirTicketBot, iniciarTicketBot } = await import("./ticket-bot");
  await garantirTicketBot(sql);
  iniciarTicketBot();
  await copiarArquivosIniciais();
  await atualizarAjuda();
}

/**
 * Central de ajuda (Como usar + manuais em PDF): a pasta de arquivos do servidor só é preenchida na
 * instalação. Quando a versão da ajuda que vem no código (ajuda/versao.txt) for diferente da que está
 * no servidor, copia de novo a pasta ajuda (passo a passo, prints, manuais e a lista de manuais).
 */
async function atualizarAjuda() {
  const destino = resolve(process.cwd(), process.env["SGO_ARQUIVOS_DIR"] || "data/arquivos", "ajuda");
  const origem = resolve(process.cwd(), "sgo/arquivos-iniciais/ajuda");
  try {
    const nova = (await readFile(join(origem, "versao.txt"), "utf8")).trim();
    let atual = "";
    try {
      atual = (await readFile(join(destino, "versao.txt"), "utf8")).trim();
    } catch {
      atual = "";
    }
    if (!nova || nova === atual) return;
    await mkdir(destino, { recursive: true });
    await cp(origem, destino, { recursive: true, force: true });
    console.info("[sgo] central de ajuda atualizada para a versão", nova);
  } catch (e) {
    console.error("[sgo] não foi possível atualizar a central de ajuda:", e);
  }
}

/**
 * Contas monitoradas (Moni) × contratos Omie. Tudo fica no banco do SGO; o Moni só é lido.
 * - public.moni_contas ganha cancelado, data de cadastro, cortesia e documento;
 * - sgo.moni_conta_dono: dono da conta (cadastro de clientes do SGO);
 * - sgo.moni_conta_vinculos: contrato (ou isenção) de cada conta, com início e fim.
 *   Só um vínculo aberto (fim nulo) por conta.
 */
async function garantirMoniVinculos(sql: ReturnType<typeof sgoSql>) {
  const [t] = await sql`select to_regclass('public.moni_contas') is not null as m, to_regclass('public.omie_contratos') is not null as o`;
  if (!t?.["m"] || !t?.["o"]) return;
  await sql.unsafe("alter table public.moni_contas add column if not exists cancelado boolean not null default false");
  await sql.unsafe("alter table public.moni_contas add column if not exists data_cadastro date");
  await sql.unsafe("alter table public.moni_contas add column if not exists cortesia boolean not null default false");
  await sql.unsafe("alter table public.moni_contas add column if not exists documento varchar(20)");
  await sql.unsafe("alter table public.moni_contas add column if not exists visto_em timestamptz");
  await sql.unsafe("alter table public.moni_contas add column if not exists particao varchar(4)");
  await sql.unsafe("alter table public.omie_contratos add column if not exists dados_adic_nf text");
  await sql.unsafe("alter table public.omie_contratos add column if not exists obs_lida_em timestamptz");
  await sql.unsafe("alter table public.moni_contas add column if not exists cidade varchar(80)");
  // Conta que sumiu do Moni (excluída lá) e contrato que sumiu da Omie: marcados no sincronismo, nunca apagados.
  await sql.unsafe("alter table public.moni_contas add column if not exists excluido_em timestamptz");
  await sql.unsafe("alter table public.omie_contratos add column if not exists excluido_em timestamptz");
  // Alertas de Contas Moni resolvidos: valem enquanto a situação (assinatura) for a mesma e até "revisar em".
  await sql.unsafe(`
    create table if not exists sgo.moni_alerta_resolucao (
      id bigint generated by default as identity primary key,
      empresa smallint not null,
      conta integer not null,
      assinatura text not null,
      alertas text,
      motivo text not null,
      obs text,
      revisar_em date,
      resolvido_por text not null,
      resolvido_em timestamptz not null default now(),
      ativo boolean not null default true,
      reaberto_por text,
      reaberto_em timestamptz
    );
    create index if not exists moni_alerta_resolucao_conta on sgo.moni_alerta_resolucao (empresa, conta) where ativo;
  `);
  await sql.unsafe(`
    create table if not exists sgo.moni_conta_dono (
      empresa smallint not null,
      conta integer not null,
      parceiro_id bigint not null,
      por text not null,
      em timestamptz not null default now(),
      primary key (empresa, conta)
    )
  `);
  await sql.unsafe(`
    create table if not exists sgo.moni_conta_vinculos (
      id bigint generated by default as identity primary key,
      empresa smallint not null,
      conta integer not null,
      omie_contrato_id integer references public.omie_contratos(id) on delete set null,
      isencao text,
      pagador_diferente boolean not null default false,
      obs text,
      inicio date not null default current_date,
      fim date,
      criado_por text not null,
      criado_em timestamptz not null default now(),
      encerrado_por text,
      encerrado_em timestamptz
    )
  `);
  // Menu: "Contas monitoradas" abre a tela do SGO (em branco por enquanto).
  await sql.unsafe("update sgo.menu_itens set url = '/monitoramento/contas' where id = 'mon-contas' and (url is null or url in ('', '/contratos'))");
  // Monitoramento › Painel de informações (antes "Recados / Informações") e o Display do painel
  // (permissão separada: abre o display em tela cheia, sem editar).
  await sql.unsafe(`
    update sgo.menu_itens set titulo = 'Painel de informações', destino = 'novo', url = '/monitoramento/painel'
    where id = 'mon-recados' and (url is null or url = '' or titulo = 'Recados / Informações')
  `);
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      values ('mon-display', 'Monitoramento', 'Display do painel', 62, 'novo', '/monitoramento/display', 1, null)
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'mon-recados'
    on conflict do nothing
  `);
  // Monitoramento › Dashboards (TV): telas de setor para deixar numa TV (abre /tv em outra aba).
  // Quem já abre o Display do painel ganha o acesso.
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      values ('mon-dash', 'Monitoramento', 'Dashboards (TV)', 70, 'sgo_atual', '/tv', 1, null)
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'mon-display'
    on conflict do nothing
  `);
  // Painel de informações, Display do painel e Dashboards (TV) saem de Monitoramento e viram subitens do Painel
  // (o Painel abre e mostra os três, nesta ordem). A 2ª condição só acerta quem já tinha recebido a versão com dois itens.
  await sql.unsafe(`
    update sgo.menu_itens set grupo = null, pai = 'painel', ordem = case id when 'mon-recados' then 11 when 'mon-display' then 12 else 13 end
    where id in ('mon-recados', 'mon-display', 'mon-dash')
      and (pai is null or (id = 'mon-display' and ordem = 11) or (id = 'mon-dash' and ordem = 12))
  `);
  // Monitoramento › Rastreamento (rastreadores da Full Track × contratos Omie × contas Moni). Quem via Contas monitoradas ganha o acesso.
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      select 'mon-rast', 'Monitoramento', 'Rastreamento', coalesce((select ordem from sgo.menu_itens where id = 'mon-contas'), 66) + 1, 'novo', '/monitoramento/rastreamento', 1, null
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'mon-contas'
    on conflict do nothing
  `);
  // Faturamento › Contratos / Monitoramento (logo abaixo de Operações). Quem tinha Contas monitoradas ganha o acesso.
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      values ('fat-contratos', 'Faturamento / Contratos', 'Contas Moni', 76, 'novo', '/faturamento/contratos', 1, null)
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'mon-contas'
    on conflict do nothing
  `);
  // Faturamento / Contratos: o grupo muda de nome, "Contratos / Monitoramento" vira "Contas Moni" e entra
  // "Todos os contratos" (todos os contratos da Omie, com valor, observação e rateio). Quem via Contas Moni ganha o acesso.
  await sql.unsafe(`
    update sgo.menu_itens set grupo = 'Faturamento / Contratos' where grupo = 'Faturamento';
    update sgo.menu_itens set titulo = 'Contas Moni' where id = 'fat-contratos' and titulo = 'Contratos / Monitoramento';
  `);
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      select 'fat-todos', 'Faturamento / Contratos', 'Todos os contratos', coalesce((select ordem from sgo.menu_itens where id = 'fat-contratos'), 76) + 1, 'novo', '/faturamento/todos-contratos', 1, null
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'fat-contratos'
    on conflict do nothing
  `);
  // Atualizações automáticas (Moni a cada 15 min; contratos Omie à meia-noite): última execução de cada uma.
  await sql.unsafe(`
    create table if not exists sgo.moni_agenda (
      chave text primary key,
      ultimo_em timestamptz,
      ultimo_ok boolean,
      ultimo_erro text,
      origem text,
      resumo jsonb,
      reservado_em timestamptz
    )
  `);
  await sql.unsafe(`
    create table if not exists sgo.moni_empresas (
      codigo smallint primary key,
      nome text not null,
      visto_em timestamptz not null default now()
    )
  `);
  await sql.unsafe(
    "create unique index if not exists moni_conta_vinculos_aberto_uidx on sgo.moni_conta_vinculos (empresa, conta) where fim is null",
  );
  await sql.unsafe("create index if not exists moni_conta_vinculos_ctr_idx on sgo.moni_conta_vinculos (omie_contrato_id)");
  // Traz os vínculos que já existiam na tela antiga de Contratos (1º por conta).
  await sql.unsafe(`
    insert into sgo.moni_conta_vinculos (empresa, conta, omie_contrato_id, inicio, criado_por, obs)
    select distinct on (v.moni_empresa, v.moni_conta_codigo::int)
      v.moni_empresa, v.moni_conta_codigo::int, v.omie_contrato_id, v.created_at::date, 'importado', 'Vínculo da tela antiga de Contratos'
    from public.omie_contrato_moni_contas v
    where v.moni_conta_codigo ~ '^[0-9]+$'
      and not exists (select 1 from sgo.moni_conta_vinculos x where x.empresa = v.moni_empresa and x.conta = v.moni_conta_codigo::int)
    order by v.moni_empresa, v.moni_conta_codigo::int, v.created_at
  `);
}

/**
 * Precificação por markup: markup próprio, sugestão de preço pendente e histórico de preços.
 * O preço de venda é do SGO; a Omie só preenche produto novo. Limpa "[object Object]" das características.
 * Um comando por unsafe() (o driver pode executar só o 1º statement).
 */
/** Status "teste" para ticket com o setor TI envolvido. */
async function garantirTicketEmTeste(sql: ReturnType<typeof sgoSql>) {
  await sql.unsafe(`
    do $$
    declare r record;
    begin
      if exists (
        select 1 from pg_constraint
        where conrelid = 'sgo.tickets'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) ilike '%aberto%'
          and pg_get_constraintdef(oid) not ilike '%''teste''%'
      ) then
        for r in
          select conname from pg_constraint
          where conrelid = 'sgo.tickets'::regclass
            and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%aberto%'
            and pg_get_constraintdef(oid) not ilike '%''teste''%'
        loop
          execute format('alter table sgo.tickets drop constraint %I', r.conname);
        end loop;
        alter table sgo.tickets add constraint tickets_status_check
          check (status in ('aberto','andamento','encaminhado','teste','resolvido','os'));
      end if;
    end $$;
  `);
}

/** Vários levantamentos na mesma visita: cada pedido distinto do cliente vira um L.T. */
async function garantirLevantamentosVarios(sql: ReturnType<typeof sgoSql>) {
  await sql.unsafe("alter table sgo.levantamentos add column if not exists titulo text");
  await sql.unsafe("alter table sgo.levantamentos add column if not exists chave text");
  await sql.unsafe("alter table sgo.levantamentos drop constraint if exists levantamentos_os_id_key");
  await sql.unsafe("drop index if exists sgo.levantamentos_os_id_key");
  await sql.unsafe("create index if not exists levantamentos_os_idx on sgo.levantamentos (os_id)");
  await sql.unsafe(
    "create unique index if not exists levantamentos_chave_key on sgo.levantamentos (chave) where chave is not null",
  );
}

async function garantirPrecificacao(sql: ReturnType<typeof sgoSql>) {
  await sql.unsafe("alter table sgo.produtos add column if not exists markup double precision");
  await sql.unsafe("alter table sgo.produtos add column if not exists preco_pendente double precision");
  await sql.unsafe("alter table sgo.produtos add column if not exists foto_em bigint");
  await sql.unsafe(`
    create table if not exists sgo.produtos_precos_hist (
      id bigint generated by default as identity primary key,
      produto_id bigint not null,
      preco_antigo double precision,
      preco_novo double precision,
      custo_ref double precision,
      markup double precision,
      motivo text not null,
      ref text,
      quando bigint not null,
      por text not null
    )
  `);
  await sql.unsafe(
    "create index if not exists idx_prod_precos_hist on sgo.produtos_precos_hist (produto_id, quando)",
  );
  await sql.unsafe(
    "update sgo.produtos set caracteristicas = null where caracteristicas = '[object Object]'",
  );
  await garantirFamilias(sql);
}

/**
 * Famílias de produto: cadastro próprio (Cadastros › Produtos › Famílias).
 * O produto guarda o nome da família (produtos.familia), que precisa existir aqui.
 * Toda instalação/subida registra as famílias que já estão nos produtos (sem duplicar).
 */
async function garantirFamilias(sql: ReturnType<typeof sgoSql>) {
  await sql.unsafe(`
    create table if not exists sgo.produto_familias (
      id bigint generated by default as identity primary key,
      nome text not null,
      situacao text not null default 'Ativo',
      criado_em bigint not null,
      atualizado_em bigint not null,
      atualizado_por text
    )
  `);
  await sql.unsafe(
    "create unique index if not exists uq_produto_familias_nome on sgo.produto_familias (lower(nome))",
  );
  await sql.unsafe(`
    insert into sgo.produto_familias (nome, situacao, criado_em, atualizado_em, atualizado_por)
    select distinct on (lower(trim(familia))) trim(familia), 'Ativo',
      (extract(epoch from now()) * 1000)::bigint, (extract(epoch from now()) * 1000)::bigint, 'sistema'
    from sgo.produtos
    where nullif(trim(familia), '') is not null
    order by lower(trim(familia)), trim(familia)
    on conflict ((lower(nome))) do nothing
  `);
}

/** Colunas/tabelas de Usuários: comprador, frota, multi-setor, ver/usar e transições OS. */
async function garantirExtrasUsuarios(sql: ReturnType<typeof sgoSql>) {
  await sql.unsafe(`
    do $$ begin
      if not exists (
        select 1 from information_schema.columns
        where table_schema = 'sgo' and table_name = 'usuarios' and column_name = 'comprador'
      ) then
        alter table sgo.usuarios add column comprador bigint not null default 0;
      end if;
      if not exists (
        select 1 from information_schema.columns
        where table_schema = 'sgo' and table_name = 'usuario_permissoes' and column_name = 'nivel'
      ) then
        alter table sgo.usuario_permissoes add column nivel text not null default 'usar';
        update sgo.usuario_permissoes set nivel = 'usar' where nivel is null or nivel = '';
      end if;
    end $$;
  `);
  // Compras: "Autoriza solicitação de compra" no usuário e status pendente/recusado na solicitação
  await sql.unsafe(`alter table sgo.usuarios add column if not exists autoriza_sc bigint not null default 0;`);
  // Análise financeira (lucro do orçamento e da OS): quem pode ver (Usuários)
  await sql.unsafe(`alter table sgo.usuarios add column if not exists ver_financeiro bigint not null default 0;`);
  // Análise financeira da OS finalizada e Relatório financeiro de OS (Usuários › Quadro de OS)
  await sql.unsafe(`alter table sgo.usuarios add column if not exists ver_fin_os bigint not null default 0;`);
  // Vê os totais em R$ (cards) de Todos os contratos / Contas Moni.
  await sql.unsafe(`alter table sgo.usuarios add column if not exists ver_val_ctr bigint not null default 0;`);
  // Bonificação de OS (passo 8): quem pode pedir e aprovar (precisa de 2 pessoas autorizadas)
  await sql.unsafe(`alter table sgo.usuarios add column if not exists bonifica_os bigint not null default 0;`);
  // OS de retrabalho / garantia: quem pode abrir (Usuários)
  await sql.unsafe(`alter table sgo.usuarios add column if not exists abre_retrab bigint not null default 0;`);
  // Só olha as travas da tabela sgo.compras_solicitacoes (existe outra de mesmo nome em public).
  // Roda quantas vezes for preciso sem erro; se algo falhar, só avisa no log e o sistema segue.
  try {
    await sql.unsafe(`
      do $$
      declare c record;
      begin
        if to_regclass('sgo.compras_solicitacoes') is null then return; end if;
        for c in
          select conname from pg_constraint
          where conrelid = 'sgo.compras_solicitacoes'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%status%' and pg_get_constraintdef(oid) not like '%pendente%'
        loop
          execute format('alter table sgo.compras_solicitacoes drop constraint %I', c.conname);
        end loop;
        if not exists (
          select 1 from pg_constraint
          where conrelid = 'sgo.compras_solicitacoes'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%pendente%'
        ) then
          alter table sgo.compras_solicitacoes add constraint compras_solicitacoes_status_sc
            check (status in ('pendente','aberto','cotacao','comprado','recebido','cancelado','recusado'));
        end if;
      end $$;
    `);
  } catch (e) {
    console.error("[sgo] status das solicitações de compra:", e instanceof Error ? e.message : e);
  }
  await sql.unsafe(`
    create table if not exists sgo.usuario_veiculos (
      usuario_id bigint not null references sgo.usuarios(id) on delete cascade,
      vehicle_id bigint not null,
      primary key (usuario_id, vehicle_id)
    );
  `);
  await sql.unsafe(`
    create table if not exists sgo.usuario_setores (
      usuario_id bigint not null references sgo.usuarios(id) on delete cascade,
      setor_id text not null references sgo.setores(id),
      primary key (usuario_id, setor_id)
    );
  `);
  // Separado do CREATE: o driver postgres.js pode executar só o 1º statement em unsafe().
  await sql.unsafe(`
    insert into sgo.usuario_setores (usuario_id, setor_id)
      select u.id, u.setor_id from sgo.usuarios u
      where u.setor_id is not null and u.setor_id <> ''
        and not exists (
          select 1 from sgo.usuario_setores x
          where x.usuario_id = u.id and x.setor_id = u.setor_id
        );
  `);
  await sql.unsafe(`
    create table if not exists sgo.usuario_os_transicoes (
      usuario_id bigint not null references sgo.usuarios(id) on delete cascade,
      de smallint not null check (de between 0 and 7),
      para smallint not null check (para between 0 and 7),
      primary key (usuario_id, de, para)
    );
  `);
  // Módulos já existentes no React: tira "Em breve" do menu/cadastro de usuários.
  await sql.unsafe(`
    update sgo.menu_itens
    set destino = 'novo',
        url = case id
          when 'cob-venc' then coalesce(nullif(url, ''), '/vencimentos')
          when 'cob-notif' then coalesce(nullif(url, ''), '/notificacoes')
          when 'cob-alertas' then coalesce(nullif(url, ''), '/settings')
          when 'mon-contas' then coalesce(nullif(url, ''), '/monitoramento/contas')
          when 'op-facilities' then coalesce(nullif(url, ''), '/facilities')
          when 'op-terceiros' then coalesce(nullif(url, ''), '/terceiros')
          when 'op-uniformes' then coalesce(nullif(url, ''), '/uniformes')
          when 'op-frota' then coalesce(nullif(url, ''), '/frota')
          else url
        end
    where id in (
      'cob-venc','cob-notif','cob-alertas','mon-contas',
      'op-facilities','op-terceiros','op-uniformes','op-frota'
    )
      and (destino is distinct from 'novo' or url is null or url = '')
  `);
}

async function copiarArquivosIniciais() {
  const destino = resolve(process.cwd(), process.env["SGO_ARQUIVOS_DIR"] || "data/arquivos");
  const origem = resolve(process.cwd(), "sgo/arquivos-iniciais");
  let vazio = true;
  try {
    vazio = (await readdir(destino)).length === 0;
  } catch {
    vazio = true;
  }
  if (!vazio) return;
  try {
    await mkdir(destino, { recursive: true });
    await cp(origem, destino, { recursive: true });
    console.info("[sgo] arquivos iniciais copiados para", destino);
  } catch (e) {
    console.error("[sgo] não foi possível copiar os arquivos iniciais:", e);
  }
}
