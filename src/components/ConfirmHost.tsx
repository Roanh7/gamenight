"use client";

import { useEffect, useRef, useState } from "react";
import { isDanger, onConfirmRequest, type ConfirmRequest } from "@/lib/confirm";
import { playClick } from "@/lib/sfx";

/** Het bevestigingsvenster zelf. Staat één keer in de layout. Escape of tik buiten = annuleren. */
export function ConfirmHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => onConfirmRequest((r) => setReq(r)), []);

  useEffect(() => {
    if (!req) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req]);

  function close(ok: boolean) {
    if (!req) return;
    if (ok) playClick();
    req.resolve(ok);
    setReq(null);
  }

  if (!req) return null;
  const danger = req.danger ?? isDanger(req.message);
  return (
    <div className="confirm-overlay" role="presentation" onClick={() => close(false)}>
      <div
        className="confirm-box"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="pixel text-[10px] glow-cyan">{danger ? "⚠ WEET JE HET ZEKER?" : "▶ BEVESTIGEN"}</p>
        <p id="confirm-title" className="mt-2.5 text-lg font-extrabold leading-snug">
          {req.message}
        </p>
        {req.detail && <p className="mt-1.5 text-sm font-medium text-muted">{req.detail}</p>}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => close(false)}>
            Annuleren
          </button>
          <button type="button" ref={okRef} className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={() => close(true)}>
            {req.okText ?? (danger ? "Ja, doe maar" : "Ja!")}
          </button>
        </div>
      </div>
    </div>
  );
}
