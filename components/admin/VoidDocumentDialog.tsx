"use client";

import { useActionState, useEffect, useRef, useState } from "react";

// SF-UX02 Phase C (D-C-8): voiding a quotation or an invoice is irreversible, so it lives in its own warning dialog,
// away from Accept/Send/Issue, with a mandatory reason and the document number typed back. The checks here are UX only:
// the Server Actions re-check the reason (and, for quotations, the number) and the database enforces the reason and the
// transition. The typed number guards against a slip, not against a deliberate caller.
export type VoidDialogState = { message?: string; errors?: Record<string, string>; done?: boolean };

export const VOID_REASON_MIN = 10;
export const VOID_REASON_MAX = 500;

export function VoidDocumentDialog({
  label,
  title,
  effects,
  documentNumber,
  confirmLabel,
  action,
}: {
  label: string;
  title: string;
  effects: string[];
  documentNumber: string;
  confirmLabel: string;
  action: (prev: VoidDialogState, formData: FormData) => Promise<VoidDialogState>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState(action, {} as VoidDialogState);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const reasonLength = reason.trim().length;
  const reasonOk = reasonLength >= VOID_REASON_MIN && reasonLength <= VOID_REASON_MAX;
  const numberOk = typed.trim().toUpperCase() === documentNumber.trim().toUpperCase();
  const titleId = `void-${documentNumber.replace(/[^A-Za-z0-9]/g, "")}-title`;

  useEffect(() => {
    if (state.done) dialogRef.current?.close();
  }, [state]);

  return (
    <>
      <button type="button" className="ta-btn ta-btn-danger ta-btn-sm" onClick={() => dialogRef.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        style={{ maxWidth: 520, width: "calc(100% - 32px)", border: "2px solid var(--ta-danger, #d64545)", borderRadius: 12, padding: 0, boxShadow: "0 24px 80px rgba(0,0,0,.28)" }}
      >
        <form action={formAction} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 id={titleId} style={{ margin: 0, color: "var(--ta-danger, #d64545)", fontSize: 19 }}>{title}</h2>
          <div className="ta-alert ta-alert-error" role="note">
            <strong>This cannot be undone.</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {effects.map((effect) => <li key={effect}>{effect}</li>)}
            </ul>
          </div>
          {state.message && <div className="ta-alert ta-alert-error" role="alert">{state.message}</div>}
          <label style={{ display: "grid", gap: 6, fontSize: 13 }}>
            <span>Reason<span className="ta-req" aria-hidden="true"> *</span></span>
            <textarea
              name="reason"
              rows={3}
              maxLength={VOID_REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-describedby={`${titleId}-count`}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
            <small id={`${titleId}-count`} style={{ color: reasonOk || reasonLength === 0 ? "var(--ta-muted)" : "var(--ta-danger)" }}>
              {reasonLength}/{VOID_REASON_MAX} characters (at least {VOID_REASON_MIN})
            </small>
            {state.errors?.reason && <small role="alert" style={{ color: "var(--ta-danger)" }}>{state.errors.reason}</small>}
          </label>
          <label style={{ display: "grid", gap: 6, fontSize: 13 }}>
            <span>Type <strong>{documentNumber}</strong> to confirm</span>
            <input name="confirm_number" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
            {state.errors?.confirm_number && <small role="alert" style={{ color: "var(--ta-danger)" }}>{state.errors.confirm_number}</small>}
          </label>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="ta-btn ta-btn-outline ta-btn-sm" onClick={() => dialogRef.current?.close()} disabled={pending}>Keep document</button>
            <button type="submit" className="ta-btn ta-btn-danger ta-btn-sm" disabled={pending || !reasonOk || !numberOk}>
              {pending ? "Voiding…" : confirmLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
