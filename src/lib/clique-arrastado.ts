/**
 * Proteção global contra o "clique arrastado".
 *
 * Quando a pessoa aperta o mouse dentro de uma janela (ex.: selecionando o texto de um campo) e solta fora dela,
 * o navegador dispara um "click" no elemento em comum — normalmente o fundo escuro da janela — e a janela fechava,
 * perdendo o que foi digitado. Aqui, um clique cujo apertar e soltar aconteceram em elementos diferentes, com o
 * mouse arrastado (ou começando dentro de um campo de texto), é descartado antes de chegar a qualquer tela.
 * Vale para todas as janelas do sistema (React e telas antigas em JS), sem mexer em cada uma.
 */
const CAMPO = "input, textarea, select, [contenteditable=''], [contenteditable='true']";
const ARRASTE_PX = 5;

let instalado = false;

export function instalarProtecaoCliqueArrastado() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  let inicio: { alvo: EventTarget | null; x: number; y: number } | null = null;

  window.addEventListener(
    "mousedown",
    (e) => {
      inicio = { alvo: e.target, x: e.clientX, y: e.clientY };
    },
    true,
  );

  window.addEventListener(
    "click",
    (e) => {
      const ini = inicio;
      inicio = null;
      // Clique de teclado (Enter/Espaço) ou sintético: sem mousedown antes, segue normal.
      if (!ini || e.detail === 0) return;
      if (ini.alvo === e.target) return;
      const arrastou = Math.hypot(e.clientX - ini.x, e.clientY - ini.y) > ARRASTE_PX;
      const doCampo = ini.alvo instanceof Element && !!ini.alvo.closest(CAMPO);
      if (!arrastou && !doCampo) return;
      // Foi um arraste (seleção de texto), não um clique: ninguém recebe.
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
}
