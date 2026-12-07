/*
 * Helper UI portal. Semua data pengguna dimasukkan lewat textContent (h() tidak pernah memakai innerHTML).
 */

/*
 * h("div.kelas#id", { onclick, attr... }, ...anak)
 * anak: string/number → text node, Node, array, null/false → diabaikan.
 */
export function h(tag, props, ...children) {
  const [, name = "div", rest = ""] = tag.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(name || "div");
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === ".") el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = [el.className, v].filter(Boolean).join(" ");
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected" || k === "required" || k === "multiple") el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.append(c);
    // Di baris .meta (flex), teks bersebelahan harus jadi item terpisah agar `gap` berlaku.
    else if (el.classList.contains("meta")) el.append(Object.assign(document.createElement("span"), { textContent: String(c) }));
    else el.append(document.createTextNode(String(c)));
  }
}

export function kosongkan(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/* ---------- Format ---------- */
const TZ = "Asia/Jakarta";
const fmtTanggal = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const fmtWaktu = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const tanggal = (v) => (v ? fmtTanggal.format(new Date(v)) : "–");
export const waktu = (v) => (v ? fmtWaktu.format(new Date(v)).replace(/\./g, ":") + " WIB" : "–");
export const jam = (t) => (t ? String(t).slice(0, 5) : "");

export function relatif(v) {
  const d = (new Date(v) - Date.now()) / 1000;
  const a = Math.abs(d);
  const rtf = new Intl.RelativeTimeFormat("id-ID", { numeric: "auto" });
  if (a < 3600) return rtf.format(Math.round(d / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(d / 3600), "hour");
  return rtf.format(Math.round(d / 86400), "day");
}

export function ukuran(b) {
  if (!b && b !== 0) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
}

// Hari ISO Jakarta: 1 = Senin … 7 = Minggu.
export function hariIni() {
  const n = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date());
  return { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[n];
}

export const NAMA_HARI = ["", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

// <input type="datetime-local"> (waktu lokal browser) → ISO
export function dariInputWaktu(v) {
  return v ? new Date(v).toISOString() : null;
}
export function keInputWaktu(d) {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
}

/* ---------- Error ---------- */
const PESAN = {
  config_missing: "Portal belum dikonfigurasi (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY belum diset di server).",
  invalid_credentials: "NIS/email atau password salah.",
  tenggat_lewat: "Tenggat tugas sudah lewat dan tugas ini tidak menerima pengumpulan terlambat.",
  sudah_dinilai: "Jawaban sudah dinilai dan tidak bisa diubah lagi.",
  nilai_melebihi_maks: "Nilai melebihi nilai maksimal tugas.",
  guru_hanya_menilai: "Guru hanya bisa mengubah nilai dan komentar.",
  bukan_pengajar: "Hanya guru pengajar yang bisa menilai.",
  sasaran_tidak_diizinkan: "Guru hanya bisa mengirim pengumuman ke kelas yang diajar.",
  tingkat_tidak_sesuai_jenjang: "Tingkat kelas tidak sesuai jenjang.",
  mapel_tidak_sesuai_jenjang: "Mapel tidak sesuai jenjang kelas.",
  periode_tidak_sesuai_kelas: "Periode tidak sesuai tahun ajaran kelas.",
  pengajaran_tidak_bisa_dipindah: "Kelas/periode pengajaran tidak bisa diubah.",
  peran_tidak_bisa_diubah: "Peran pengguna tidak bisa diubah.",
  berkas_tidak_bisa_diubah: "File tidak bisa diubah; hapus lalu unggah ulang.",
  sudah_ada: "Akun dengan NIS/email ini sudah ada.",
  forbidden: "Hanya admin yang boleh melakukan ini.",
  unauthorized: "Sesi berakhir. Silakan masuk lagi.",
  tidak_ditemukan: "Data tidak ditemukan.",
  status_tidak_sesuai: "Pendaftar harus berstatus diterima.",
  validasi: "Data belum valid. Periksa kembali isian.",
  rate_limited: "Terlalu banyak permintaan. Coba lagi sebentar.",
  unavailable: "Server sedang tidak tersedia. Coba lagi beberapa saat.",
  "23505": "Data yang sama sudah ada.",
  "23503": "Data masih dipakai (mis. masih ada file atau pengumpulan). Hapus yang terkait dulu.",
  "23514": "Data tidak memenuhi aturan.",
  "42501": "Anda tidak punya hak untuk melakukan ini.",
  "413": "File terlalu besar (maks. 25 MB).",
};

export function pesanError(e) {
  if (!e) return "Terjadi kesalahan.";
  const msg = String(e.message || "");
  const code = String(e.code || "");
  if (code === "23P01" || /jadwal_(kelas|guru)_bentrok/.test(msg)) {
    return /guru/.test(msg) ? "Jadwal bentrok: guru sudah mengajar di jam itu." : "Jadwal bentrok: kelas sudah ada pelajaran di jam itu.";
  }
  // Kode aturan dari trigger ada di message.
  for (const k of Object.keys(PESAN)) if (!/^\d/.test(k) && msg === k) return PESAN[k];
  if (PESAN[code]) return PESAN[code];
  if (/invalid login credentials/i.test(msg)) return PESAN.invalid_credentials;
  if (/row-level security|permission denied/i.test(msg)) return PESAN["42501"];
  if (/exceeded the maximum allowed size|payload too large/i.test(msg)) return PESAN["413"];
  if (/mime type .* not supported|invalid_mime_type/i.test(msg)) return "Jenis file tidak didukung.";
  if (/failed to fetch|networkerror/i.test(msg)) return "Tidak bisa terhubung ke server. Periksa koneksi internet.";
  return msg || "Terjadi kesalahan.";
}

/* ---------- Toast ---------- */
let toastWrap;
export function toast(teks, jenis = "ok") {
  if (!toastWrap) {
    toastWrap = h("div.toasts", { role: "status", "aria-live": "polite" });
    document.body.append(toastWrap);
  }
  const t = h(`div.toast.toast-${jenis}`, teks);
  toastWrap.append(t);
  setTimeout(() => t.remove(), jenis === "error" ? 6000 : 3500);
}
export const toastError = (e) => toast(pesanError(e), "error");

/* ---------- Dialog ---------- */
// isi: Node | (close) => Node. Mengembalikan { close }.
export function dialog(judul, isi) {
  const dlg = h("dialog.dlg", { "aria-label": judul });
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  dlg.append(
    h("div.dlg-head", h("h2", judul), h("button.btn-icon", { type: "button", "aria-label": "Tutup", onclick: close }, "✕")),
    h("div.dlg-body", typeof isi === "function" ? isi(close) : isi)
  );
  dlg.addEventListener("cancel", (ev) => {
    ev.preventDefault();
    close();
  });
  document.body.append(dlg);
  dlg.showModal();
  return { close, el: dlg };
}

export function konfirmasi(pesan, label = "Hapus") {
  return new Promise((resolve) => {
    const d = dialog("Konfirmasi", (close) =>
      h(
        "div",
        h("p", pesan),
        h(
          "div.aksi",
          h("button.btn.btn-ghost", { type: "button", onclick: () => (close(), resolve(false)) }, "Batal"),
          h("button.btn.btn-danger", { type: "button", onclick: () => (close(), resolve(true)) }, label)
        )
      )
    );
    d.el.addEventListener("close", () => resolve(false));
  });
}

/* ---------- Form ---------- */
export function field(label, input, hint) {
  const idIn = input.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  input.id = idIn;
  return h("div.field", h("label", { for: idIn }, label), input, hint ? h("small.hint", hint) : null);
}

export function select(name, opsi, props = {}) {
  return h(
    "select",
    { name, ...props },
    opsi.map(([v, l]) => h("option", { value: v, selected: String(props.value ?? "") === String(v) }, l))
  );
}

// Jalankan aksi async dengan tombol nonaktif + pesan error di toast. Mengembalikan hasil atau undefined.
export async function jalankan(btn, fn) {
  const label = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Memproses…";
  }
  try {
    return await fn();
  } catch (e) {
    console.warn(e);
    toastError(e);
    return undefined;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}

export function kosong(teks) {
  return h("p.kosong", teks);
}

export function badge(teks, jenis = "") {
  return h(`span.badge${jenis ? ".badge-" + jenis : ""}`, teks);
}

export function memuat() {
  return h("p.memuat", { "aria-busy": "true" }, "Memuat…");
}

export async function salin(teks) {
  try {
    await navigator.clipboard.writeText(teks);
    toast("Disalin.");
  } catch {
    toast("Tidak bisa menyalin otomatis. Salin manual.", "error");
  }
}
