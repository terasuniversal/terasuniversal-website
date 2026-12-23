// Kandungan Bahasa Melayu (Malaysia) untuk laman utama Website 2027 di /ms (W27 P2-f, LOCAL; teks menunggu kelulusan Owner).
// Every sentence is a translation of the approved English homepage (app/page.js, components/w27/content.js, media.js and
// credentials.js): no new claim, number, date or fee. Rules used here:
//   - official names stay as registered: TERAS UNIVERSAL Sdn. Bhd., JKKP (DOSH), HRD Corp, SSM, and the course names printed on
//     TERAS certificates ("Basic Scaffolder (Level 1)", "Safety Passport" and so on);
//   - the JKKP recognition keeps its exact scope (tube scaffolding: erectors, inspectors and supervisors);
//   - values that are unknown in English ("To be confirmed", "By scope") stay unknown ("Akan disahkan", "Mengikut skop").
// The structure is checked against the English source by scripts/w27-ms-contract.mts.

// Official company slogan. It is shown as registered (English) next to the Malay headline, never replaced by it.
export const OFFICIAL_SLOGAN = "Building Competence. Creating Opportunities.";

export const metadata = {
  title: "TERAS UNIVERSAL SDN. BHD. | Latihan Keselamatan Industri & Kompetensi Teknikal Malaysia",
  description: "TERAS UNIVERSAL SDN. BHD. menyediakan latihan amali keselamatan industri, pembangunan kompetensi teknikal, perundingan dan penyelesaian tenaga kerja untuk organisasi yang kritikal dari segi keselamatan di Malaysia.",
  socialTitle: "TERAS UNIVERSAL | Latihan Keselamatan Industri & Kompetensi Teknikal",
  keywords: ["latihan keselamatan industri Malaysia", "latihan keselamatan Kedah", "latihan perancah", "kursus perancah", "latihan bekerja di tempat tinggi", "pembangunan kompetensi", "latihan korporat Malaysia", "TERAS UNIVERSAL"],
};

// [label penuh (menu), href, label pendek (bar desktop)]
export const nav = [
  ["Program latihan", "/ms/training", "Latihan"],
  ["Penyelesaian korporat", "/corporate-training", "Korporat"],
  ["Kalendar latihan", "/calendar", "Kalendar"],
  ["Industri", "/industries", "Industri"],
  ["Kemudahan", "/about#about-facilities-title", "Kemudahan"],
  ["Tentang TERAS", "/about", "Tentang"],
  ["Hubungi kami", "/contact", "Hubungi"],
];

export const header = {
  lang: "ms",
  home: "/ms",
  nav,
  language: "Bahasa",
  newTab: " (dibuka dalam tab baharu)",
  verify: "Semak sijil",
  homeAlt: "TERAS UNIVERSAL, laman utama",
  mainNav: "Navigasi utama",
  menuNav: "Navigasi utama (menu)",
  proposal: "Minta cadangan korporat",
  whatsapp: "WhatsApp kami",
  whatsappAria: "WhatsApp TERAS (dibuka dalam tab baharu)",
  menu: "Menu",
  close: "Tutup",
  menuAria: { "aria-label": "Menu laman" },
  findCourse: "Cari kursus dan tarikh",
};

export const sticky = {
  label: "Tindakan pantas",
  findCourse: "Cari kursus",
  proposal: "Minta cadangan",
  whatsappAria: "WhatsApp TERAS (dibuka dalam tab baharu)",
};

export const hero = {
  label: "Keselamatan Industri & Kompetensi Teknikal",
  lines: [["Membina", false], ["kompetensi.", false], ["Mencipta", true], ["peluang.", true]],
  copy: "Membangunkan individu yang kompeten dan memperkukuh tenaga kerja industri melalui latihan amali, kepakaran teknikal dan penyelesaian pembelajaran yang berfokuskan industri.",
  routes: [
    { tag: "Untuk individu", title: "Berlatih untuk peranan seterusnya", text: "Cari kursus, semak syarat kemasukan, pilih tarikh.", href: "#journey-individual" },
    { tag: "Untuk syarikat", title: "Latih tenaga kerja anda", text: "Minta cadangan yang disesuaikan dengan pasukan, tapak dan jadual anda.", href: "#journey-corporate" },
    { tag: "Untuk majikan", title: "Sahkan sijil TERAS", text: "Semak nombor sijil dalam talian.", href: "/verify" },
  ],
};

export const heroText = {
  explore: "Lihat program latihan",
  corporate: "Penyelesaian latihan korporat",
  routes: "Pilih laluan anda",
  alt: "Pelatih TERAS bekerja di atas perancah tiub di kawasan latihan amali TERAS di Jitra, Kedah",
  placeholder: "Ruang media utama: rakaman kawasan latihan TERAS menunggu kelulusan penerbitan",
  video: { play: "Mainkan video latar", pause: "Jeda video latar" },
};

export const credentials = {
  title: "Kelayakan yang disahkan",
  jkkp: "Pusat Latihan Diiktiraf JKKP (DOSH)",
  jkkpText: { locale: "ms-MY", scope: "Perancah tiub: pemasang, pemeriksa dan penyelia.", validUntil: "Pengiktirafan sah sehingga" },
  hrd: ["Penyedia Latihan Berdaftar HRD Corp", "Program yang layak boleh dituntut di bawah skim HRD Corp."],
  ssm: ["Berdaftar dengan SSM sejak 2012", "TERAS UNIVERSAL Sdn. Bhd., Jitra, Kedah."],
  verify: ["Semak sijil TERAS", "Sahkan nombor sijil dalam talian."],
};

export const about = {
  kicker: "Tentang TERAS UNIVERSAL",
  title: "Latihan yang dipraktikkan di atas perancah sebenar, bukan sekadar diterangkan.",
  lead: "TERAS UNIVERSAL melatih pemasang perancah, pemeriksa, penyelia dan pekerja yang kritikal dari segi keselamatan di kawasan latihan amalinya sendiri di Jitra, Kedah.",
  text: "Peserta membina, memeriksa dan bekerja di atas struktur perancah tiub bersaiz penuh di bawah penyeliaan tenaga pengajar, kemudian membawa kompetensi itu kembali ke tapak kerja mereka. Syarikat menggunakan khidmat TERAS untuk menyediakan tenaga kerja bagi memenuhi keperluan tapak; individu pula untuk memperoleh kompetensi yang membuka peluang pekerjaan seterusnya.",
  link: "Tentang TERAS",
  caption: "Kawasan latihan amali TERAS, Jitra, Kedah.",
};

export const journeys = {
  kicker: "Dua cara untuk berlatih",
  title: "Untuk tenaga kerja anda, atau langkah anda yang seterusnya.",
  text: "Syarikat dan individu mengikuti laluan yang berbeza. Pilih laluan anda.",
  corporate: {
    tag: "Untuk syarikat",
    title: "Penyelesaian latihan korporat",
    text: "Program tenaga kerja di tapak anda atau di kawasan latihan kami, disesuaikan dengan bilangan peserta, jadual dan keperluan tapak anda. Boleh dituntut melalui HRD Corp jika layak.",
    steps: [
      ["Beritahu kami keperluan pasukan anda", "Program, bilangan peserta, lokasi dan tarikh pilihan."],
      ["Terima cadangan yang disesuaikan", "Skop, jadual dan panduan tuntutan HRD Corp jika layak."],
      ["Sahkan tarikh dan tempat", "Di tapak anda atau di kawasan latihan TERAS di Jitra."],
      ["Latihan dan penilaian", "Sesi amali di bawah penyeliaan tenaga pengajar."],
      ["Sijil yang boleh disahkan", "Pelanggan anda boleh menyemak setiap sijil dalam talian."],
    ],
    primary: "Minta cadangan korporat",
    secondary: "Berbincang dengan pasukan kami",
  },
  individual: {
    tag: "Untuk individu",
    title: "Kelas awam",
    text: "Sertai kelas berjadual untuk memperoleh kompetensi perancah atau keselamatan, kemudian naik tahap dalam laluan anda apabila anda bersedia.",
    steps: [
      ["Cari program anda", "Pilih laluan dan tahap yang sepadan dengan pengalaman anda."],
      ["Semak syarat kemasukan", "Setiap tahap menyenaraikan syaratnya sendiri."],
      ["Pilih tarikh", "Lihat kelas akan datang dalam kalendar latihan."],
      ["Daftarkan minat anda", "Hantar pertanyaan dalam talian atau mesej kami di WhatsApp."],
      ["Hadir dan jalani penilaian", "Sijil dianugerahkan selepas tamat dengan jayanya dan boleh disahkan dalam talian."],
    ],
    primary: "Cari kursus dan tarikh",
    secondary: "WhatsApp kami",
  },
};

export const programmesText = {
  kicker: "Program latihan",
  title: "Empat bidang program, setiap satu dengan syarat kemasukannya sendiri.",
  link: "Maklumat penuh program",
};

// Nama rasmi laluan dan kursus kekal dalam bahasa Inggeris (official), dengan padanan Melayu sebagai tajuk.
export const programmes = [
  { official: "Scaffold Erector", cat: "Scaffold Erector · Laluan 1", name: "Pemasang Perancah", href: "/ms/training#pemasang", image: "erector",
    rows: [["Basic (Level 1)", "10 hari"], ["Intermediate (Level 2)", "10 hari"], ["Advanced (Level 3)", "10 hari"]], note: "Setiap tahap mempunyai syarat kemasukannya sendiri.", link: "Lihat program Pemasang Perancah" },
  { official: "Scaffolding Inspector", cat: "Scaffolding Inspector · Laluan 2", name: "Pemeriksa Perancah", href: "/ms/training#pemeriksa", image: "inspector",
    rows: [["Basic", "2 hari"], ["Intermediate", "2 hari"], ["Advanced", "2 hari"]], note: "Program berasingan, bukan langkah selepas Advanced Erector.", link: "Lihat program Pemeriksa Perancah" },
  { official: "Scaffolding Supervisor", cat: "Scaffolding Supervisor · Laluan 3", name: "Penyelia Perancah", href: "/ms/training#penyelia", image: null, open: true,
    rows: [["Basic", "Akan disahkan"], ["Intermediate", "Akan disahkan"], ["Advanced", "Akan disahkan"]], note: "Tempoh dan syarat kemasukan akan disahkan.", link: "Lihat program Penyelia Perancah" },
  { official: "Industrial Safety Training", cat: "Kategori berasingan", name: "Latihan Keselamatan Industri", href: "/ms/training#keselamatan", image: "wah",
    rows: [["Working at Height", "2 hari"], ["Confined Space Safety", "Mengikut skop"], ["Safety Passport", "Mengikut skop"], ["Lifting Awareness", "Mengikut skop"]], note: "Bukan sebahagian daripada laluan perancah.", link: "Lihat program Latihan Keselamatan Industri" },
];

export const tracksText = {
  kicker: "Laluan kompetensi",
  title: "Tiga laluan perancah. Setiap satu berdiri sendiri.",
  rules: [
    ["Laluan berasingan.", "Pemasang, Pemeriksa dan Penyelia ialah program yang berasingan. Menamatkan satu laluan tidak mendaftarkan anda ke laluan lain."],
    ["Tiada kenaikan automatik.", "Pemeriksa dan Penyelia bukan langkah automatik selepas Advanced Erector."],
    ["Tahap dalam setiap laluan.", "Setiap tahap mempunyai syarat kemasukannya sendiri, dinyatakan pada halaman programnya."],
  ],
  levels: (name) => `Tahap ${name}`,
  safety: ["Latihan Keselamatan Industri", "ialah kategori program yang berasingan: Working at Height, Confined Space Safety, Safety Passport dan Lifting Awareness."],
  safetyLink: "Lihat program keselamatan industri",
};

export const tracks = [
  { tag: "Laluan 1", name: "Pemasang Perancah", sub: "Tiga tahap · 10 hari setiap satu", levels: [["Basic", "Level 1"], ["Intermediate", "Level 2"], ["Advanced", "Level 3"]], base: "Bermula di Basic (Level 1)" },
  { tag: "Laluan 2", name: "Pemeriksa Perancah", sub: "Tiga tahap · 2 hari setiap satu", levels: [["Basic", "Inspector"], ["Intermediate", "Inspector"], ["Advanced", "Inspector"]], base: "Bermula di Basic Inspector" },
  { tag: "Laluan 3", name: "Penyelia Perancah", sub: "Tiga tahap · tempoh dan syarat kemasukan akan disahkan", levels: [["Basic", "Supervisor"], ["Intermediate", "Supervisor"], ["Advanced", "Supervisor"]], base: "Syarat kemasukan akan disahkan", open: true },
];

export const why = {
  kicker: "Mengapa TERAS",
  title: "Mengapa syarikat dan pelatih memilih TERAS.",
  text: "Kompetensi dibuktikan di atas struktur, bukan pada slaid.",
  items: [
    ["Diiktiraf untuk perancah tiub", "Pusat Latihan Diiktiraf JKKP (DOSH) untuk pemasang, pemeriksa dan penyelia perancah tiub."],
    ["Kawasan latihan amali kami sendiri", "Struktur perancah tiub bersaiz penuh di Jitra, Kedah, digunakan untuk setiap sesi amali."],
    ["Boleh dituntut melalui HRD Corp", "Program yang layak boleh dibiayai melalui skim HRD Corp."],
    ["Sijil yang boleh disemak", "Setiap sijil TERAS boleh disahkan dalam talian oleh majikan dan pelanggan."],
  ],
};

export const facilities = {
  kicker: "Kemudahan latihan",
  title: "Kawasan latihan amali bersaiz penuh di Jitra, Kedah.",
  link: "Lihat halaman kemudahan",
};

export const industriesText = { kicker: "Industri", title: "Industri yang kami sokong.", note: "Halaman industri diterbitkan dalam bahasa Inggeris." };
export const industries = [
  ["Minyak & Gas", "Kerja penyelenggaraan, pembinaan dan luar pesisir", "oil-gas"],
  ["Pembinaan", "Perancah, bekerja di tempat tinggi dan keselamatan tapak", "construction"],
  ["Petrokimia", "Perancah, ruang terkurung dan bekerja di tempat tinggi", "petrochemical"],
  ["Tenaga & Utiliti", "Bekerja di tempat tinggi, ruang terkurung, Safety Passport", "power-utilities"],
  ["Pembuatan", "Latihan amali keselamatan dan teknikal", "manufacturing"],
  ["Marin & Luar Pesisir", "Perancah, bekerja di tempat tinggi, ruang terkurung", "marine-offshore"],
  ["Industri Berat", "Perancah, kesedaran kerja mengangkat, Safety Passport", "heavy-industry"],
  ["Kerajaan & GLC", "Latihan yang boleh dituntut melalui HRD Corp", "government-glc"],
];

// Jadual: data (tarikh, yuran, tempat, tajuk) sentiasa daripada CRM melalui polisi sesi bersama (lib/session-display.ts).
// Only the fixed labels are translated here, keyed by the state that policy returns; the policy itself is not changed.
export const calendar = {
  kicker: "Kalendar latihan",
  title: "Program latihan akan datang.",
  link: "Kalendar latihan penuh",
  table: "Program akan datang",
  head: ["Program", "Tarikh", "Tempoh", "Tempat", "Yuran", "Tindakan"],
  noDuration: "Lihat halaman kursus",
  empty: "Tarikh kelas akan datang diterbitkan dalam kalendar latihan.",
  emptyLink: "Lihat kalendar latihan",
  note: "Tarikh dan yuran diambil terus daripada kalendar latihan TERAS. Syarikat yang menempah untuk kumpulan boleh meminta kelas khusus.",
  session: {
    venuePending: "Tempat akan disahkan",
    feePending: "Akan disahkan",
    feeUnit: "setiap peserta",
    days: "hari",
    // [visible label, full label used in the accessible name; the full label always contains the visible one]
    actions: { open: ["Daftar", "Daftar"], enquiry: ["Tanya", "Tanya tentang sesi ini"], full: ["Tanya tarikh seterusnya", "Tanya tarikh seterusnya"], closed: ["Lihat butiran kursus", "Lihat butiran kursus"] },
    categories: { "Scaffolding Competency": "Kompetensi Perancah", "Industrial Safety": "Keselamatan Industri" },
  },
};

export const stories = {
  kicker: "Testimoni",
  title: "Kisah dari kawasan latihan.",
  text: "Kisah peserta dan pelanggan diterbitkan hanya selepas mereka meluluskan teks serta penggunaan nama dan imej mereka.",
  link: "Baca kisah kejayaan",
};

export const testimonial = {
  placeholder: "Testimoni video peserta",
  placeholderText: "Dikhaskan untuk testimoni TERAS yang tulen, dipaparkan selepas persetujuan bertulis direkodkan.",
  transcript: "Baca transkrip",
  media: {
    label: "Video testimoni peserta, Scaffolding Level 1, dalam Bahasa Melayu dengan sari kata Bahasa Melayu",
    play: "Mainkan testimoni (1 minit)",
    caption: "Seorang peserta kursus Scaffolding Level 1 di TERAS, dengan kata-katanya sendiri.",
  },
};

export const resources = {
  kicker: "Sumber",
  title: "Sumber dan artikel terkini.",
  note: "Artikel diterbitkan dalam bahasa Inggeris.",
  link: "Semua sumber",
};

export const final = {
  title: "Bersedia merancang kelas atau program tenaga kerja yang seterusnya?",
  text: "Beritahu kami siapa yang memerlukan latihan, di mana dan bila. Kami akan kembali dengan program yang sesuai dan satu cadangan.",
  primary: "Minta cadangan korporat",
  secondary: "Daftarkan minat untuk kursus",
  contact: ["Atau hubungi", "WhatsApp kami", "pada waktu pejabat"],
  formNote: "Borang permohonan diterbitkan dalam bahasa Inggeris.",
};

export const newTab = " (dibuka dalam tab baharu)";

// Teks alternatif gambar dan label ruang kosong (components/w27/media.js, app/page.js).
export const photoToCome = "Gambar akan datang";
export const images = {
  erector: "Pemasang perancah bekerja di atas perancah tiub di kawasan latihan TERAS",
  inspector: "Latihan amali pemeriksaan perancah di kawasan latihan TERAS",
  wah: "Latihan bekerja di tempat tinggi dengan abah-abah badan penuh",
  aboutYard: "Pelatih berabah-abah dan bertopi keselamatan membina perancah tiub di kawasan latihan TERAS, dilihat dari atas",
  aboutTrainer: "Seorang jurulatih TERAS, dilihat dari belakang, memerhatikan pelatih di atas perancah",
  corporate: "Sekumpulan pelatih bertopi keselamatan dan berabah-abah badan penuh berkumpul di kawasan latihan TERAS",
  individual: "Dua pelatih berabah-abah bekerja di atas pelantar perancah",
  facilityAerial: "Kawasan latihan TERAS dari pandangan terus di atas, dengan beberapa struktur perancah sedang digunakan",
  facilityWah: "Struktur perancah tergantung yang digunakan untuk latihan amali bekerja di tempat tinggi",
  facilityInspection: "Seorang pelatih memeriksa plat tapak dan papan alas perancah",
  facilityClassroom: "Sesi bilik kuliah di TERAS, dilihat dari belakang bilik",
  finalCta: "",
};
export const placeholders = {
  supervisor: "Gambar sebenar latihan penyelia TERAS diperlukan",
  aboutYard: "Gambar sebenar kawasan latihan TERAS, menunggu kelulusan penerbitan",
  aboutTrainer: "Jurulatih TERAS, dengan persetujuan bertulis",
  corporate: "Gambar sebenar latihan berkumpulan TERAS, menunggu kelulusan penerbitan",
  individual: "Gambar sebenar pelatih TERAS, menunggu kelulusan penerbitan",
  facilityAerial: "Pandangan udara kawasan latihan TERAS, menunggu kelulusan penerbitan",
  facilityWah: "Struktur latihan bekerja di tempat tinggi",
  facilityInspection: "Latihan amali pemeriksaan",
  facilityClassroom: "Bilik kuliah TERAS, tanpa peserta yang boleh dikenal pasti atau dengan persetujuan bertulis",
};

export const footer = {
  logoAlt: "TERAS UNIVERSAL",
  creds: [["JKKP (DOSH)", "Pusat Latihan Diiktiraf, perancah tiub"], ["HRD Corp", "Penyedia Latihan Berdaftar"]],
  groups: [
    ["w27-f-train", "Latihan", [
      ["Program latihan", "/ms/training"], ["Kalendar latihan", "/calendar"], ["Pemasang Perancah", "/ms/training#pemasang"],
      ["Pemeriksa Perancah", "/ms/training#pemeriksa"], ["Penyelia Perancah", "/ms/training#penyelia"], ["Latihan Keselamatan Industri", "/ms/training#keselamatan"],
    ]],
    ["w27-f-co", "Syarikat", [
      ["Tentang TERAS", "/about"], ["Penyelesaian korporat", "/corporate-training"], ["Industri", "/industries"],
      ["Kemudahan", "/about#about-facilities-title"], ["Sumber", "/resources"],
    ]],
    ["w27-f-help", "Bantuan", [["Semak sijil", "/verify"], ["Hubungi kami", "/contact"], ["Soalan lazim", "/faq"]]],
  ],
  // Jujur tentang bahasa: halaman Melayu yang wujud hanyalah /ms, /ms/training dan Notis Privasi.
  languageNote: "Laman utama dan maklumat program tersedia dalam Bahasa Melayu. Sebahagian halaman lain buat masa ini tersedia dalam bahasa Inggeris.",
  registered: "Berdaftar dengan SSM sejak 2012.",
  privacyLink: { label: "Notis Privasi", href: "/privacy/ms" },
  place: "Jitra, Kedah, Malaysia",
};
