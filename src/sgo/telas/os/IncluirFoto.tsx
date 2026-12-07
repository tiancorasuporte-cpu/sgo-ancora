import { apiDc } from "@/sgo/lib/dc";

function novoId() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  let hex = "";
  for (let i = 0; i < a.length; i++) hex += ("0" + a[i].toString(16)).slice(-2);
  return "ax" + hex;
}

function jpegDe(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (!/^image\//.test(file.type || "")) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        const max = 1400;
        if (w > max || h > max) {
          const r = Math.min(max / w, max / h);
          w = Math.round(w * r);
          h = Math.round(h * r);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.72);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

/** Sobe as imagens e grava o endereço na OS. Usado nas telas que não editam o quadro (finalizadas e histórico). */
export async function gravarFotosOs(
  osId: string,
  destino: "rel" | "check",
  files: File[],
  alvo?: { checkId: string; itemId: string },
): Promise<void> {
  const urls: string[] = [];
  for (const f of files.slice(0, 8)) {
    const jpeg = await jpegDe(f);
    if (!jpeg) continue;
    if (jpeg.size > 3 * 1024 * 1024) throw new Error("Foto grande demais (máx. 3 MB).");
    const id = novoId();
    const r = await fetch("/api/fotos/" + encodeURIComponent(osId) + "/" + id + ".jpg", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": "image/jpeg", "x-sgo": "1" },
      body: jpeg,
    });
    const j = (await r.json().catch(() => ({}))) as { url?: string; erro?: string };
    if (!r.ok || !j.url) throw new Error(j.erro || "Não foi possível enviar a foto.");
    urls.push(j.url);
  }
  if (!urls.length) throw new Error("Só imagens podem ser incluídas.");
  const r = await apiDc("POST", "/api/os/fotos", {
    id: osId,
    destino,
    checkId: alvo?.checkId || "",
    itemId: alvo?.itemId || "",
    urls,
  });
  if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível gravar a foto."));
  window.dispatchEvent(new Event("sgo:sincronizar"));
}

export function IncluirFoto({
  busy,
  onFiles,
}: {
  busy?: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label className="os-foto-add">
      {busy ? "Enviando foto…" : "Incluir foto"}
      <input
        type="file"
        accept="image/*"
        multiple
        disabled={!!busy}
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length) onFiles(Array.prototype.slice.call(list));
          e.target.value = "";
        }}
      />
    </label>
  );
}
