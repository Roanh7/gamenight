"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { askConfirm } from "@/lib/confirm";

export function SubmitButton({
  children,
  className = "btn btn-primary w-full",
  pendingText,
  confirm,
  name,
  value,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  pendingText?: string;
  confirm?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending || disabled}
      name={name}
      value={value}
      onClick={(e) => {
        if (!confirm) return;
        // Eerst ons eigen venster; bij "ja" het formulier alsnog versturen (met deze knop als afzender)
        e.preventDefault();
        const btn = e.currentTarget;
        void askConfirm(confirm).then((ok) => {
          if (ok) btn.form?.requestSubmit(btn);
        });
      }}
    >
      {pending ? (pendingText ?? "Even geduld…") : children}
    </button>
  );
}
