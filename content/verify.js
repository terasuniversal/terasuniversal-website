// GO D-1: the certificate verification pages in English and Bahasa Melayu (app/verify). One lookup is made on the server; both
// languages are rendered from it, so changing the language never looks the certificate up a second time.
export const verifyText = {
  en: {
    title: "Verify a TERAS certificate",
    lead: "Check that a certificate was issued by TERAS UNIVERSAL and is currently valid.",
    label: "Certificate number or verification code",
    hint: "Copy it exactly as printed, for example TU/AWA/2026/0001.",
    submit: "Verify certificate",
    another: "Verify another certificate",
    where: "Where to look",
    places: [["Certificate number", "Printed on the certificate."], ["QR code", "Scan it with a phone camera. It opens this page with the result."]],
    help: "Need help checking?",
    email: "Email", whatsapp: "WhatsApp", newTab: " (opens in a new tab)",
    states: { valid: "Valid certificate", revoked: "Certificate revoked", expired: "Certificate expired", other: (status) => `Certificate ${status}`, missing: "Certificate not found", failure: "Verification temporarily unavailable" },
    notes: {
      invalid: "This certificate is not currently valid. Contact TERAS if you need it checked further.",
      missing: "Check the number against the certificate and try again. If it still cannot be found, contact TERAS.",
      failure: "The check could not be completed right now. This does not mean the certificate is invalid. Try again later or contact TERAS.",
    },
  },
  ms: {
    title: "Semak sijil TERAS",
    lead: "Pastikan sijil dikeluarkan oleh TERAS UNIVERSAL dan masih sah.",
    label: "Nombor sijil atau kod pengesahan",
    hint: "Salin tepat seperti tercetak, contohnya TU/AWA/2026/0001.",
    submit: "Semak sijil",
    another: "Semak sijil lain",
    where: "Di mana hendak cari",
    places: [["Nombor sijil", "Tercetak pada sijil."], ["Kod QR", "Imbas dengan kamera telefon. Halaman ini akan dibuka bersama keputusannya."]],
    help: "Perlukan bantuan?",
    email: "E-mel", whatsapp: "WhatsApp", newTab: " (dibuka dalam tab baharu)",
    states: { valid: "Sijil sah", revoked: "Sijil telah dibatalkan", expired: "Sijil telah tamat tempoh", other: (status) => `Status sijil: ${status}`, missing: "Sijil tidak ditemui", failure: "Semakan tidak dapat dibuat buat sementara waktu" },
    notes: {
      invalid: "Sijil ini tidak sah pada masa ini. Hubungi TERAS jika anda perlukan semakan lanjut.",
      missing: "Bandingkan nombor itu dengan sijil dan cuba semula. Jika masih tidak ditemui, hubungi TERAS.",
      failure: "Semakan tidak dapat diselesaikan sekarang. Ini tidak bermaksud sijil itu tidak sah. Cuba sebentar lagi atau hubungi TERAS.",
    },
  },
};
