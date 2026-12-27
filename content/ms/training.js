// Maklumat program latihan dalam Bahasa Melayu (Malaysia) untuk /ms/training (W27 P2-f, LOCAL; teks menunggu kelulusan Owner).
// A translation of data/courseCatalog.js, course by course, under the same slugs. Course titles are NOT translated: they are the
// official names used for registration and printed on certificates, and the page reads them from the catalogue itself.
// scripts/w27-ms-contract.mts fails when a catalogue course is missing here, when a list has a different number of items, or when
// a duration disagrees with the catalogue, so a later catalogue change cannot silently leave an outdated Malay text behind.

const DELIVERY = "Teori & Amali; Latihan Awam & Dalam Syarikat (In-House)";
const COMPLETION = "Sijil dianugerahkan selepas program dan keperluan penilaian diselesaikan dengan jayanya.";
const THEORY_PRACTICAL = "Penilaian Teori, Penilaian Amali, Penilaian Berterusan oleh Jurulatih";
const THEORY_INSPECTION = "Penilaian Teori, Penilaian Pemeriksaan Amali, Penilaian Berterusan oleh Jurulatih";
const BY_SCOPE = "Tempoh kursus akan disahkan mengikut skop";
const FIT = "Cergas dari segi fizikal untuk aktiviti amali";
const INSTRUCTIONS = "Mampu memahami arahan latihan";

export const metadata = {
  title: "Program Latihan Keselamatan Industri & Perancah | TERAS UNIVERSAL",
  description: "Maklumat program latihan TERAS UNIVERSAL dalam Bahasa Melayu: laluan pemasang, pemeriksa dan penyelia perancah serta latihan keselamatan industri, dengan tempoh, penilaian dan syarat kemasukan.",
};

export const page = {
  kicker: "Program latihan",
  title: "Maklumat program latihan TERAS.",
  lead: "Tempoh, penilaian, syarat kemasukan dan hasil pembelajaran setiap program, dalam Bahasa Melayu.",
  nameNote: "Nama kursus dikekalkan dalam bahasa Inggeris kerana itulah nama rasmi yang digunakan semasa pendaftaran.",
  calendar: "Lihat kalendar latihan",
  proposal: "Minta cadangan korporat",
  jump: "Lompat ke bidang program",
  labels: { duration: "Tempoh", delivery: "Kaedah", assessment: "Penilaian", completion: "Sijil", entry: "Syarat kemasukan", audience: "Sesuai untuk", learn: "Hasil pembelajaran", modules: "Kandungan kursus" },
  courseLink: "Halaman kursus penuh (bahasa Inggeris)",
  enquire: "Tanya tentang kursus ini",
  supervisor: {
    levels: [["Basic", "2 hari"], ["Intermediate", "2 hari"], ["Advanced", "2 hari"]],
    text: "Setiap tahap berlangsung dua hari. Syarat kemasukan program Penyelia Perancah akan disahkan. Hubungi kami untuk maklumat lanjut.",
    link: "Hubungi pasukan kami",
  },
};

// [id, official group name, Malay title, introduction, catalogue slugs]
export const groups = [
  { id: "pemasang", official: "Scaffold Erector · Laluan 1", title: "Pemasang Perancah", text: "Tiga tahap. Setiap tahap mempunyai syarat kemasukannya sendiri.", slugs: ["basic-scaffolder-level-1", "intermediate-scaffolder-level-2", "advanced-scaffolder-level-3"] },
  { id: "pemeriksa", official: "Scaffolding Inspector · Laluan 2", title: "Pemeriksa Perancah", text: "Program berasingan, bukan langkah selepas Advanced Erector.", slugs: ["scaffolding-inspector-basic", "scaffolding-inspector-intermediate", "scaffolding-inspector-advanced"] },
  { id: "penyelia", official: "Scaffolding Supervisor · Laluan 3", title: "Penyelia Perancah", text: "Laluan berasingan dengan tiga tahap.", slugs: [] },
  { id: "keselamatan", official: "Industrial Safety Training", title: "Latihan Keselamatan Industri", text: "Kategori berasingan, bukan sebahagian daripada laluan perancah.", slugs: ["working-at-height", "confined-space-safety", "safety-passport", "lifting-awareness"] },
];

const LEVEL_1 = [
  "Memahami komponen dan istilah perancah",
  "Mengenal pasti bahaya di tempat kerja dan melaksanakan amalan kerja selamat",
  "Menggunakan kelengkapan pelindung diri (PPE) dengan betul",
  "Memasang dan membuka perancah asas dengan selamat",
  "Memeriksa komponen perancah sebelum digunakan",
  "Menggunakan prosedur keselamatan yang berkaitan dan amalan terbaik industri",
  "Bekerja dengan berkesan sebagai sebahagian daripada pasukan perancah",
];
const LEVEL_2 = [
  "Merancang dan menyusun aktiviti kerja perancah dengan selamat",
  "Mentafsir lukisan perancah dan arahan kerja",
  "Memasang, mengubah suai dan membuka struktur perancah yang lebih kompleks",
  "Mengenal pasti bahaya dan melaksanakan langkah kawalan yang berkesan",
  "Menjalankan pemeriksaan ke atas struktur perancah yang telah siap",
  "Menunjukkan amalan kerja selamat semasa menyelia aktiviti kerja",
  "Menggunakan piawaian industri dan keperluan perundangan",
];
const LEVEL_3 = [
  "Merancang dan menyelaras operasi perancah yang kompleks",
  "Menyelia pasukan perancah dengan berkesan dan selamat",
  "Mentafsir lukisan perancah lanjutan dan spesifikasi teknikal",
  "Menilai kestabilan perancah dan mengenal pasti potensi bahaya struktur",
  "Menjalankan pemeriksaan perancah yang menyeluruh dan mengesyorkan tindakan pembetulan",
  "Melaksanakan strategi pengurusan risiko dan memastikan pematuhan perundangan",
  "Menunjukkan kepimpinan dan komunikasi yang berkesan dalam operasi perancah",
];
const INSPECT_BASIC = [
  "Memahami prinsip pemeriksaan perancah",
  "Mengenal pasti komponen perancah dan fungsinya",
  "Menjalankan pemeriksaan visual asas ke atas struktur perancah",
  "Mengenal pasti kecacatan, bahaya dan keadaan tidak selamat",
  "Mengesahkan pematuhan perancah terhadap piawaian dan keperluan keselamatan yang berkenaan",
  "Melengkapkan rekod dan laporan asas pemeriksaan perancah",
  "Menggalakkan amalan kerja selamat semasa operasi perancah",
];
const INSPECT_INTERMEDIATE = [
  "Menjalankan pemeriksaan ke atas struktur perancah pertengahan dan kompleks",
  "Menilai kestabilan dan integriti struktur perancah",
  "Mengenal pasti kecacatan, bahaya dan isu ketidakpatuhan",
  "Menggunakan piawaian industri dan keperluan perundangan yang berkaitan semasa pemeriksaan",
  "Menyediakan laporan pemeriksaan perancah yang menyeluruh berserta syor",
  "Menilai tindakan pembetulan sebelum meluluskan perancah untuk digunakan",
  "Menggalakkan amalan terbaik dalam keselamatan perancah dan pengurusan pemeriksaan",
];
const INSPECT_ADVANCED = [
  "Menjalankan pemeriksaan menyeluruh ke atas struktur perancah yang kompleks",
  "Menilai integriti struktur dan prestasi keselamatan keseluruhan",
  "Mengenal pasti kecacatan kritikal, ketidakakuran dan keadaan berisiko tinggi",
  "Menjalankan penilaian risiko lanjutan dan mengesyorkan tindakan pembetulan yang sesuai",
  "Mentafsir dan menggunakan piawaian, kod amalan dan keperluan perundangan yang berkaitan",
  "Menyediakan laporan pemeriksaan terperinci dan syor teknikal",
  "Menunjukkan pertimbangan teknikal yang wajar semasa meluluskan atau menolak struktur perancah untuk digunakan",
];

// Catalogue entries whose objectives and modules are the same list in English keep one list here as well.
export const courses = {
  "basic-scaffolder-level-1": {
    summary: "Pengetahuan asas dan kemahiran amali untuk memasang, mengubah suai, memeriksa dan membuka struktur perancah dengan selamat mengikut piawaian industri dan keperluan keselamatan tempat kerja.",
    duration: "10 hari", delivery: DELIVERY, assessment: THEORY_PRACTICAL, completion: COMPLETION,
    audience: ["Peserta baharu dalam industri perancah", "Pekerja pembinaan", "Kakitangan minyak dan gas", "Kakitangan penyelenggaraan", "Pekerja industri", "Individu yang ingin membina kerjaya dalam bidang perancah"],
    entry: ["Berumur sekurang-kurangnya 18 tahun", FIT, INSTRUCTIONS, "Kemahiran asas membaca dan menulis"],
    objectives: LEVEL_1, modules: LEVEL_1,
  },
  "intermediate-scaffolder-level-2": {
    summary: "Meningkatkan lagi pengetahuan, kemahiran teknikal dan kompetensi amali pemasang perancah yang telah menamatkan Basic Scaffolder (Level 1), untuk tanggungjawab yang lebih besar dalam operasi pembinaan, penyelenggaraan, petrokimia serta minyak dan gas.",
    duration: "10 hari", delivery: DELIVERY, assessment: THEORY_PRACTICAL, completion: COMPLETION,
    audience: ["Pemegang sijil Basic Scaffolder (Level 1)", "Pemasang perancah berpengalaman", "Kakitangan pembinaan", "Kakitangan penyelenggaraan minyak dan gas", "Pekerja industri yang ingin meningkatkan kerjaya"],
    entry: ["Telah menamatkan Basic Scaffolder (Level 1) dengan jayanya, atau memenuhi prasyarat yang ditetapkan oleh pihak berkuasa berkaitan", FIT, INSTRUCTIONS],
    objectives: LEVEL_2, modules: LEVEL_2,
  },
  "advanced-scaffolder-level-3": {
    summary: "Direka untuk pemasang perancah berpengalaman yang ingin mempertingkatkan kepakaran teknikal dan keupayaan kepimpinan dalam operasi perancah yang kompleks, merangkumi perancangan lanjutan, penyeliaan, kestabilan struktur, pemeriksaan dan pengurusan risiko.",
    duration: "10 hari", delivery: DELIVERY, assessment: THEORY_PRACTICAL, completion: COMPLETION,
    audience: ["Pemegang sijil Intermediate Scaffolder (Level 2)", "Pemasang perancah kanan", "Penyelia perancah", "Kakitangan pembinaan serta minyak dan gas", "Individu yang menuju ke peranan penyeliaan atau pemeriksaan"],
    entry: ["Telah menamatkan Intermediate Scaffolder (Level 2) dengan jayanya, atau memenuhi prasyarat yang ditetapkan oleh pihak berkuasa berkaitan", FIT, INSTRUCTIONS],
    objectives: LEVEL_3, modules: LEVEL_3,
  },
  "scaffolding-inspector-basic": {
    summary: "Melengkapkan peserta dengan pengetahuan asas dan kemahiran amali yang diperlukan untuk memeriksa struktur perancah dengan selamat dan berkesan, mengikut piawaian industri dan keperluan perundangan.",
    duration: "2 hari", delivery: DELIVERY, assessment: THEORY_INSPECTION, completion: COMPLETION,
    audience: ["Pemasang perancah", "Penyelia tapak", "Pegawai keselamatan", "Penyelia pembinaan", "Kakitangan penyelenggaraan", "Kakitangan minyak dan gas", "Individu yang bertanggungjawab ke atas pemeriksaan perancah"],
    entry: ["Pengetahuan asas tentang operasi perancah digalakkan", FIT, INSTRUCTIONS],
    objectives: INSPECT_BASIC, modules: INSPECT_BASIC,
  },
  "scaffolding-inspector-intermediate": {
    summary: "Meningkatkan kompetensi peserta dalam memeriksa struktur perancah yang lebih kompleks dan menilai pematuhan terhadap piawaian industri, peraturan keselamatan dan keperluan tempat kerja.",
    duration: "2 hari", delivery: DELIVERY, assessment: THEORY_INSPECTION, completion: COMPLETION,
    audience: ["Pemegang sijil Scaffolding Inspector (Basic)", "Penyelia perancah", "Pegawai keselamatan", "Jurutera tapak", "Penyelia pembinaan", "Kakitangan minyak dan gas", "Individu yang bertanggungjawab ke atas pemeriksaan dan pematuhan perancah"],
    entry: ["Telah menamatkan Scaffolding Inspector (Basic) dengan jayanya, atau memenuhi prasyarat yang ditetapkan oleh pihak berkuasa berkaitan", FIT, INSTRUCTIONS],
    objectives: INSPECT_INTERMEDIATE, modules: INSPECT_INTERMEDIATE,
  },
  "scaffolding-inspector-advanced": {
    summary: "Direka untuk pemeriksa perancah berpengalaman yang bertanggungjawab memeriksa sistem perancah yang kompleks, menilai integriti struktur dan memastikan pematuhan penuh terhadap piawaian industri, keperluan perundangan dan amalan keselamatan tempat kerja.",
    duration: "2 hari", delivery: DELIVERY, assessment: THEORY_INSPECTION, completion: COMPLETION,
    audience: ["Pemegang sijil Scaffolding Inspector (Intermediate)", "Pemeriksa perancah kanan", "Penyelia perancah", "Pegawai keselamatan dan kesihatan", "Jurutera tapak", "Pengurus pembinaan", "Kakitangan minyak dan gas serta industri yang bertanggungjawab ke atas pemeriksaan dan pematuhan perancah"],
    entry: ["Telah menamatkan Scaffolding Inspector (Intermediate) dengan jayanya, atau memenuhi prasyarat yang ditetapkan oleh pihak berkuasa berkaitan", FIT, INSTRUCTIONS],
    objectives: INSPECT_ADVANCED, modules: INSPECT_ADVANCED,
  },
  "working-at-height": {
    summary: "Memberikan peserta pengetahuan dan kesedaran amali yang diperlukan untuk mengenal pasti bahaya bekerja di tempat tinggi, memahami prinsip pencegahan dan perlindungan jatuh, memilih dan menggunakan akses serta kelengkapan pelindung diri yang sesuai, dan mengamalkan kerja selamat bagi aktiviti di tempat tinggi.",
    duration: "2 hari",
    assessment: "Penilaian Pengetahuan Teori, Demonstrasi Amali / Penilaian Berasaskan Senario, Pengenalpastian PPE dan Peralatan / Pemeriksaan Sebelum Guna, Pemerhatian Jurulatih dan Penilaian Berterusan, Keperluan Kehadiran 100%",
    audience: ["Pekerja", "Penyelia", "Kakitangan tapak"],
    objectives: [
      "Mengenal pasti bahaya lazim yang berkaitan dengan bekerja di tempat tinggi",
      "Menerangkan langkah kawalan pencegahan dan perlindungan jatuh yang sesuai",
      "Mengenal pasti akses dan peralatan perlindungan jatuh yang sesuai",
      "Menjalankan pemeriksaan asas sebelum guna ke atas PPE yang berkaitan",
      "Menggunakan amalan kerja selamat dan prinsip perancangan untuk kerja di tempat tinggi",
      "Bertindak balas dengan sewajarnya terhadap keadaan tidak selamat atau kecemasan yang melibatkan kerja di tempat tinggi",
    ],
    modules: [
      "Bahaya Bekerja di Tempat Tinggi dan Kawalan Risiko",
      "Hierarki Pencegahan Jatuh dan Perlindungan Jatuh",
      "Laluan Masuk dan Keluar yang Selamat",
      "Tangga, Pelantar dan Kawasan Kerja Bertingkat",
      "Kesedaran Abah-abah Badan Penuh, Lanyard dan Titik Tambatan",
      "Pemeriksaan dan Penggunaan PPE yang Betul",
      "Perancangan Kerja Selamat dan Keperluan Permit/Kawalan",
      "Kesedaran Kecemasan dan Menyelamat",
      "Ulang Kaji Senario Amali",
    ],
  },
  "confined-space-safety": {
    summary: "Memahami bahaya ruang terkurung, prinsip kemasukan, langkah kawalan dan kesiapsiagaan kecemasan.",
    duration: BY_SCOPE, audience: ["Pasukan kemasukan", "Kakitangan siap sedia", "Penyelia"],
    modules: ["Bahaya ruang terkurung", "Peranan dan tanggungjawab", "Kawalan kemasukan dan permit", "Kesedaran tentang keadaan atmosfera", "Kesediaan menghadapi kecemasan"],
  },
  "safety-passport": {
    summary: "Memperkukuh tanggungjawab keselamatan yang penting, pengecaman bahaya dan kesedaran tentang kawalan di tempat kerja.",
    duration: BY_SCOPE, audience: ["Pekerja baharu", "Kontraktor", "Kakitangan industri"],
    modules: ["Tanggungjawab keselamatan", "Pengecaman bahaya", "Kawalan di tempat kerja", "Pencegahan kejadian", "Ulang kaji pengetahuan"],
  },
  "lifting-awareness": {
    summary: "Membina kesedaran amali tentang operasi mengangkat, komunikasi, isyarat dan kawalan risiko.",
    duration: BY_SCOPE, audience: ["Pasukan mengangkat", "Pemberi isyarat (banksman)", "Penyelia"],
    modules: ["Bahaya operasi mengangkat", "Peranan dan komunikasi", "Kesedaran tentang isyarat", "Zon larangan", "Ulang kaji kawalan risiko"],
  },
};
