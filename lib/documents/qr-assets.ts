/**
 * SF-UX02 B2 (D-B2-2): the only payment QR images an invoice may print. A settings version can point at a key here, never
 * at a path, so no upload or typed URL can put an unknown QR on an invoice. The issue-time snapshot stores key + path +
 * sha256; app.snapshot_invoice_issue (migration 20261208110000) holds the same values and scripts/sfux02-b2-contract.mts
 * keeps both, and the file on disk, equal. The file is never overwritten: a new QR is a new key with a new file.
 */
export const DOCUMENT_QR_ASSETS = {
  maybank_duitnow_v1: {
    bankCode: "maybank",
    path: "/documents/payment/teras-universal-duitnow-qr-code.png",
    sha256: "5c569f0e74f81d9df7babc93bb52c24242cb4f216e6182686dfdfc028cb54ac2",
  },
} as const;

export type DocumentQrAssetKey = keyof typeof DOCUMENT_QR_ASSETS;

export function isDocumentQrAssetKey(value: unknown): value is DocumentQrAssetKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DOCUMENT_QR_ASSETS, value);
}
