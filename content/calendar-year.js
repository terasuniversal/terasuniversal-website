// GO D-1: the year calendar in English and Bahasa Melayu. Official course names are not translated.
const wa = (text) => (title, dates) => `https://wa.me/60195193834?text=${encodeURIComponent(text(title, dates))}`;
export const calendarYear = {
  en: {
    locale: "en-GB", prefix: "", title: (year) => `${year} training calendar`,
    lead: "Public training dates at TERAS in Jitra, Kedah. Choose a session to ask about it.",
    sample: "Sample dates for design review. These are not real TERAS sessions or holidays.",
    filter: "Show sessions for", all: "All tracks", tracks: { erector: "Erector", inspector: "Inspector", supervisor: "Supervisor" },
    legend: { erector: "Scaffold Erector, 10 days", inspector: "Scaffolding Inspector, 2 days", supervisor: "Scaffolding Supervisor, 2 days" },
    holiday: "Kedah public holiday", weekend: "Friday and Saturday", days: "days", ask: "Ask about this session", newTab: "opens WhatsApp in a new tab", started: "Started",
    print: "Print calendar", grid: "Sessions by month", count: (n) => `${n} ${n === 1 ? "session" : "sessions"} shown`,
    note: "TERAS confirms the venue, time and fee when you enquire.",
    whatsapp: wa((title, dates) => `Hi TERAS, I would like to ask about ${title}, ${dates}.`),
  },
  ms: {
    locale: "ms-MY", prefix: "/ms", title: (year) => `Kalendar latihan ${year}`,
    lead: "Tarikh latihan awam TERAS di Jitra, Kedah. Pilih sesi untuk bertanya tentangnya.",
    sample: "Tarikh contoh untuk semakan reka bentuk. Ini bukan sesi atau cuti sebenar TERAS.",
    filter: "Tunjukkan sesi untuk", all: "Semua laluan", tracks: { erector: "Pemasang", inspector: "Pemeriksa", supervisor: "Penyelia" },
    legend: { erector: "Pemasang Perancah, 10 hari", inspector: "Pemeriksa Perancah, 2 hari", supervisor: "Penyelia Perancah, 2 hari" },
    holiday: "Cuti umum Kedah", weekend: "Jumaat dan Sabtu", days: "hari", ask: "Tanya sesi ini", newTab: "membuka WhatsApp dalam tab baharu", started: "Telah bermula",
    print: "Cetak kalendar", grid: "Sesi mengikut bulan", count: (n) => `${n} sesi dipaparkan`,
    note: "Tempat, masa dan yuran disahkan oleh TERAS apabila anda bertanya.",
    whatsapp: wa((title, dates) => `Hi TERAS, saya ingin bertanya tentang ${title}, ${dates}.`),
  },
};
