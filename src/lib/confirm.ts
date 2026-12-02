"use client";

/**
 * Eigen bevestigingsvenster in Neon Arcade-stijl, in plaats van de grijze iPhone-pop-up (window.confirm).
 * Gebruik: `if (!(await askConfirm("Potje afronden?"))) return;`
 * Valt terug op window.confirm als het venster (nog) niet op de pagina staat.
 */
export type ConfirmRequest = {
  message: string;
  detail?: string;
  okText?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
};

let listener: ((r: ConfirmRequest) => void) | null = null;

export function askConfirm(message: string, opts: { detail?: string; okText?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!listener) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => listener!({ message, ...opts, resolve }));
}

export function onConfirmRequest(fn: (r: ConfirmRequest) => void) {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Zin met "weggooien", "verwijderen", "afgelasten" of "afmelden" = rode knop */
export const isDanger = (msg: string) => /weggooien|verwijder|afgelast|afmeld|wissen/i.test(msg);
