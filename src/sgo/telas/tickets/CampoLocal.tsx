/**
 * Textarea controlado localmente: o pai (logica dc) recria o objeto `v` a cada
 * tecla e isso fazia o cursor pular para o fim. Enquanto o campo tem foco,
 * o texto fica só neste estado; o valor externo só entra quando não está editando.
 */
import { useEffect, useRef, useState, type ClipboardEvent, type ChangeEvent } from "react";

type Props = {
  id?: string;
  className?: string;
  rows?: number | string;
  placeholder?: string;
  value?: string;
  /** Muda quando abre/fecha o formulário — reinicia o texto local. */
  resetKey?: string | number;
  onChange?: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
};

export function CampoLocal({ id, className, rows, placeholder, value = "", resetKey, onChange, onPaste }: Props) {
  const [local, setLocal] = useState(value);
  const focado = useRef(false);
  const ultimoExt = useRef(value);

  useEffect(() => {
    setLocal(value);
    ultimoExt.current = value;
    focado.current = false;
  }, [resetKey]);

  useEffect(() => {
    if (focado.current) return;
    if (value !== ultimoExt.current) {
      ultimoExt.current = value;
      setLocal(value);
    }
  }, [value]);

  return (
    <textarea
      id={id}
      className={className}
      rows={typeof rows === "string" ? Number(rows) || 3 : rows}
      placeholder={placeholder}
      value={local}
      onFocus={() => {
        focado.current = true;
      }}
      onBlur={() => {
        focado.current = false;
        if (local !== value) setLocal(value);
      }}
      onChange={(e) => {
        setLocal(e.target.value);
        onChange?.(e);
      }}
      onPaste={onPaste}
    />
  );
}
