/*
 * Halaman pembelajaran: Pelajaran/Kelas saya, Pengajaran (materi & tugas), Tugas saya, Detail tugas.
 */
import {
  h, kosongkan, waktu, relatif, ukuran, toast, toastError, dialog, konfirmasi, field, jalankan, kosong, badge,
  dariInputWaktu, keInputWaktu, memuat,
} from "./ui.js";

const MAKS_FILE = 25 * 1024 * 1024;

/* ---------- Bersama ---------- */
async function unduh(api, b, btn) {
  await jalankan(btn, async () => {
    const url = await api.urlUnduh(b);
    const a = h("a", { href: url, download: b.nama_asli, rel: "noopener", style: "display:none" });
    document.body.append(a);
    a.click();
    a.remove();
    if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}

// Daftar berkas dengan tombol unduh (+ hapus bila onHapus diberikan).
function daftarBerkas(api, list, onHapus) {
  if (!list?.length) return null;
  return h(
    "ul.berkas-list",
    list.map((b) =>
      h(
        "li",
        h("span", { "aria-hidden": "true" }, "📎"),
        h("span.nama", b.nama_asli),
        h("span.meta", ukuran(b.ukuran)),
        h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: (ev) => unduh(api, b, ev.currentTarget) }, "Unduh"),
        onHapus
          ? h(
              "button.btn.btn-ghost.btn-sm",
              {
                type: "button",
                onclick: async (ev) => {
                  if (!(await konfirmasi(`Hapus file "${b.nama_asli}"?`))) return;
                  const ok = await jalankan(ev.currentTarget, () => api.hapusBerkas(b).then(() => true));
                  if (ok) onHapus(b);
                },
              },
              "Hapus"
            )
          : null
      )
    )
  );
}

function inputFile() {
  return h("input", { type: "file", multiple: true, name: "berkas" });
}

function cekUkuran(files) {
  const besar = [...files].find((f) => f.size > MAKS_FILE);
  if (besar) {
    toast(`File "${besar.name}" lebih dari 25 MB.`, "error");
    return false;
  }
  return true;
}

// Unggah satu per satu; lanjut walau satu gagal, lapor di akhir.
async function unggahSemua(api, pemilik, files) {
  let gagal = 0;
  for (const f of files) {
    try {
      await api.unggahBerkas(pemilik, f);
    } catch (e) {
      gagal++;
      toastError(e);
    }
  }
  return gagal;
}

const STATUS_TUGAS = {
  belum: ["Belum dikumpulkan", "warn"],
  dikumpulkan: ["Dikumpulkan", "info"],
  terlambat: ["Terlambat", "danger"],
  dinilai: ["Dinilai", "ok"],
};
function badgeStatus(s) {
  const [l, j] = STATUS_TUGAS[s] || [s, ""];
  return badge(l, j);
}

function bolehKelola(profil, p) {
  return profil.peran === "admin" || p.guru_id === profil.id;
}

/* ================= Pelajaran / Kelas saya ================= */
export async function pelajaran(ctx) {
  const { api, profil } = ctx;
  const filter = profil.peran === "siswa" ? { kelas_id: profil.kelas_id ?? -1 } : profil.peran === "guru" ? { guru_id: profil.id } : {};
  const rows = await api.daftarPengajaran(filter, profil.periode_id);
  const judul = profil.peran === "guru" ? "Kelas saya" : profil.peran === "admin" ? "Semua pelajaran" : "Pelajaran";

  // Admin: kelompokkan per kelas.
  const grup = new Map();
  for (const r of rows) {
    const k = profil.peran === "guru" ? r.kelas_nama : r.kelas_nama;
    if (!grup.has(k)) grup.set(k, []);
    grup.get(k).push(r);
  }

  const kartu = (r) =>
    h(
      "a.card",
      { href: `#/pengajaran/${r.id}`, style: "text-decoration:none;color:inherit;display:block" },
      h("h3", r.mapel_nama),
      h("div.meta", profil.peran === "guru" ? `Kelas ${r.kelas_nama}` : r.guru_nama, badge(String(r.jenjang_kode).toUpperCase()))
    );

  return h(
    "div",
    h("div.page-head", h("div", h("h1", judul), h("p", profil.peran === "siswa" ? `Kelas ${profil.kelas_nama ?? "-"}` : `TA ${profil.tahun_ajaran ?? "-"} · Semester ${profil.semester ?? "-"}`))),
    !rows.length
      ? h("div.card", kosong(profil.peran === "siswa" && !profil.kelas_id ? "Anda belum terdaftar di kelas mana pun. Hubungi admin." : "Belum ada pelajaran di periode ini."))
      : profil.peran === "admin"
        ? [...grup.entries()].map(([k, list]) => h("section", { style: "margin-bottom:1.25rem" }, h("h2", `Kelas ${k}`), h("div.grid", list.map(kartu))))
        : h("div.grid", rows.map(kartu))
  );
}

/* ================= Pengajaran: materi & tugas ================= */
export async function pengajaran(ctx) {
  const { api, profil, params } = ctx;
  const pid = Number(params[0]);
  const tab = params[1] || "materi";
  const p = await api.pengajaran(pid);
  if (!p) return h("div.card", h("h2", "Pelajaran tidak ditemukan"), h("a", { href: "#/pelajaran" }, "Kembali"));
  const kelola = bolehKelola(profil, p);

  const tabs = [["materi", "Materi"], ["tugas", "Tugas"]];
  if (profil.peran !== "siswa") tabs.push(["siswa", "Siswa"]);
  const isi = h("div", memuat());

  const tabBar = h(
    "div.tabs",
    { role: "tablist" },
    tabs.map(([k, l]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), onclick: () => ctx.pergi(`pengajaran/${pid}${k === "materi" ? "" : "/" + k}`) }, l)
    )
  );

  async function tampil(k) {
    kosongkan(isi).append(memuat());
    const node = k === "tugas" ? await tabTugas(ctx, p, kelola) : k === "siswa" && profil.peran !== "siswa" ? await tabSiswa(ctx, p) : await tabMateri(ctx, p, kelola);
    kosongkan(isi).append(node);
  }
  await tampil(tab);

  return h(
    "div",
    h("a.crumb", { href: "#/pelajaran" }, "← Kembali"),
    h("div.page-head", h("div", h("h1", p.mapel_nama), h("p", `Kelas ${p.kelas_nama} · ${p.guru_nama ?? "-"}`))),
    tabBar,
    isi
  );
}

async function tabMateri(ctx, p, kelola) {
  const { api } = ctx;
  const list = await api.daftarMateri(p.id);
  const ul = h("ul.list");

  const render = () => {
    kosongkan(ul);
    if (!list.length) return ul.append(h("li", kosong("Belum ada materi.")));
    for (const m of list) {
      const draf = new Date(m.terbit_at) > new Date();
      ul.append(
        h(
          "li",
          h("div.meta", m.pertemuan_ke ? badge(`Pertemuan ${m.pertemuan_ke}`, "info") : null, draf ? badge(`Terbit ${waktu(m.terbit_at)}`, "warn") : waktu(m.terbit_at)),
          h("div.judul", m.judul),
          m.deskripsi ? h("p.isi", m.deskripsi) : null,
          daftarBerkas(api, m.berkas, kelola ? (b) => { m.berkas = m.berkas.filter((x) => x.id !== b.id); render(); } : null),
          kelola
            ? h(
                "div.aksi.aksi-kiri",
                { style: "margin-top:.5rem" },
                h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => tambahFile(m) }, "Tambah file"),
                h(
                  "button.btn.btn-ghost.btn-sm",
                  {
                    type: "button",
                    onclick: async (ev) => {
                      if (!(await konfirmasi(`Hapus materi "${m.judul}" beserta ${m.berkas?.length || 0} file?`))) return;
                      const ok = await jalankan(ev.currentTarget, () => api.hapusMateri(m).then(() => true));
                      if (ok) {
                        list.splice(list.indexOf(m), 1);
                        render();
                        toast("Materi dihapus.");
                      }
                    },
                  },
                  "Hapus"
                )
              )
            : null
        )
      );
    }
  };

  function tambahFile(m) {
    dialog(`Tambah file · ${m.judul}`, (close) => {
      const inp = inputFile();
      inp.required = true;
      const btn = h("button.btn", { type: "submit" }, "Unggah");
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            if (!cekUkuran(inp.files)) return;
            await jalankan(btn, () => unggahSemua(api, { materi_id: m.id }, inp.files));
            close();
            ctx.segarkan();
          },
        },
        field("File", inp, "PDF, gambar, Office, ZIP, MP4/MP3. Maks. 25 MB per file."),
        h("div.aksi", btn)
      );
    });
  }

  function formBaru() {
    dialog("Tambah materi", (close) => {
      const judul = h("input", { name: "judul", required: true, minlength: 3, maxlength: 150 });
      const desk = h("textarea", { name: "deskripsi", maxlength: 5000 });
      const ke = h("input", { name: "pertemuan_ke", type: "number", min: 1, max: 60, value: String(list.length + 1) });
      const terbit = h("input", { name: "terbit_at", type: "datetime-local" });
      const files = inputFile();
      const btn = h("button.btn", { type: "submit" }, "Simpan");
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            if (!cekUkuran(files.files)) return;
            const row = { pengajaran_id: p.id, judul: judul.value.trim(), deskripsi: desk.value.trim() || null, pertemuan_ke: ke.value ? Number(ke.value) : null };
            if (terbit.value) row.terbit_at = dariInputWaktu(terbit.value);
            const ok = await jalankan(btn, async () => {
              const m = await api.buatMateri(row);
              const gagal = await unggahSemua(api, { materi_id: m.id }, files.files);
              return { gagal };
            });
            if (ok) {
              close();
              toast(ok.gagal ? `Materi disimpan, ${ok.gagal} file gagal diunggah.` : "Materi disimpan.", ok.gagal ? "error" : "ok");
              ctx.segarkan();
            }
          },
        },
        field("Judul", judul),
        field("Deskripsi", desk),
        h("div.form-row", field("Pertemuan ke-", ke), field("Terbit pada (opsional)", terbit, "Kosongkan untuk terbit sekarang.")),
        field("File (opsional)", files, "Bisa pilih beberapa file. Maks. 25 MB per file."),
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  render();
  return h("div.card", kelola ? h("div.card-head", h("h2", "Materi"), h("button.btn", { type: "button", onclick: formBaru }, "Tambah materi")) : null, ul);
}

async function tabTugas(ctx, p, kelola) {
  const { api, profil } = ctx;
  if (profil.peran === "siswa") {
    const rows = await api.tugasSiswa(p.id);
    return h("div.card", rows.length ? h("ul.list", rows.map(itemTugasSiswa)) : kosong("Belum ada tugas."));
  }
  const rows = await api.daftarTugas(p.id);

  function formBaru() {
    dialog("Buat tugas", (close) => {
      const judul = h("input", { name: "judul", required: true, minlength: 3, maxlength: 150 });
      const instruksi = h("textarea", { name: "instruksi", maxlength: 10000 });
      const besok = new Date(Date.now() + 7 * 86400000);
      besok.setHours(23, 59, 0, 0);
      const tenggat = h("input", { name: "tenggat", type: "datetime-local", required: true, value: keInputWaktu(besok) });
      const maks = h("input", { name: "nilai_maks", type: "number", min: 1, max: 1000, step: "0.5", value: "100", required: true });
      const terbit = h("input", { name: "terbit_at", type: "datetime-local" });
      const telat = h("input", { type: "checkbox", name: "terima_terlambat" });
      const files = inputFile();
      const btn = h("button.btn", { type: "submit" }, "Simpan");
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            if (!cekUkuran(files.files)) return;
            const row = {
              pengajaran_id: p.id,
              judul: judul.value.trim(),
              instruksi: instruksi.value.trim() || null,
              tenggat: dariInputWaktu(tenggat.value),
              nilai_maks: Number(maks.value),
              terima_terlambat: telat.checked,
            };
            if (terbit.value) row.terbit_at = dariInputWaktu(terbit.value);
            if (new Date(row.tenggat) <= new Date(row.terbit_at || Date.now())) return toast("Tenggat harus setelah waktu terbit.", "error");
            const ok = await jalankan(btn, async () => {
              const t = await api.buatTugas(row);
              return { gagal: await unggahSemua(api, { tugas_id: t.id }, files.files) };
            });
            if (ok) {
              close();
              toast("Tugas dibuat.");
              ctx.segarkan();
            }
          },
        },
        field("Judul", judul),
        field("Instruksi", instruksi),
        h("div.form-row", field("Tenggat", tenggat), field("Nilai maksimal", maks)),
        field("Terbit pada (opsional)", terbit, "Kosongkan untuk terbit sekarang."),
        h("label.cek", telat, "Terima pengumpulan setelah tenggat (ditandai terlambat)"),
        field("Lampiran (opsional)", files),
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  return h(
    "div.card",
    kelola ? h("div.card-head", h("h2", "Tugas"), h("button.btn", { type: "button", onclick: formBaru }, "Buat tugas")) : null,
    rows.length
      ? h(
          "ul.list",
          rows.map((t) => {
            const draf = new Date(t.terbit_at) > new Date();
            const lewat = new Date(t.tenggat) < new Date();
            return h(
              "li",
              h("a.judul", { href: `#/tugas/${t.id}` }, t.judul),
              h("div.meta", `Tenggat ${waktu(t.tenggat)}`, lewat ? badge("Lewat tenggat") : badge(relatif(t.tenggat), "info"), draf ? badge("Belum terbit", "warn") : null, `Nilai maks ${Number(t.nilai_maks)}`)
            );
          })
        )
      : kosong("Belum ada tugas.")
  );
}

async function tabSiswa(ctx, p) {
  const rows = await ctx.api.anggotaKelas(p.kelas_id);
  return h(
    "div.card",
    h("div.card-head", h("h2", `Siswa kelas ${p.kelas_nama}`), badge(`${rows.length} siswa`)),
    rows.length
      ? h("div.tabel-wrap", h("table", h("thead", h("tr", h("th", "Nama"), h("th", "NIS"))), h("tbody", rows.map((s) => h("tr", h("td", s.nama), h("td.angka", s.nis ?? "–"))))))
      : kosong("Belum ada siswa di kelas ini.")
  );
}

function itemTugasSiswa(t) {
  return h(
    "li",
    h("a.judul", { href: `#/tugas/${t.id}` }, t.judul),
    h(
      "div.meta",
      t.mapel_nama,
      `Tenggat ${waktu(t.tenggat)}`,
      badgeStatus(t.status),
      t.status === "dinilai" ? badge(`Nilai ${Number(t.nilai)}/${Number(t.nilai_maks)}`, "ok") : null,
      t.status === "belum" && new Date(t.tenggat) < new Date() ? badge(t.terima_terlambat ? "Lewat tenggat, masih diterima" : "Lewat tenggat", "danger") : null
    )
  );
}

/* ================= Tugas saya (siswa) ================= */
export async function tugasSaya(ctx) {
  const rows = await ctx.api.tugasSiswa();
  const sekarang = new Date();
  const perluDikerjakan = rows.filter((t) => t.status === "belum" && (new Date(t.tenggat) > sekarang || t.terima_terlambat));
  const lainnya = rows.filter((t) => !perluDikerjakan.includes(t)).reverse();
  return h(
    "div",
    h("div.page-head", h("div", h("h1", "Tugas saya"), h("p", `${perluDikerjakan.length} tugas perlu dikerjakan`))),
    h("div.card", h("h2", "Perlu dikerjakan"), perluDikerjakan.length ? h("ul.list", perluDikerjakan.map(itemTugasSiswa)) : kosong("Tidak ada tugas yang menunggu.")),
    h("div.card", h("h2", "Sudah dikumpulkan & lainnya"), lainnya.length ? h("ul.list", lainnya.map(itemTugasSiswa)) : kosong("Belum ada."))
  );
}

/* ================= Detail tugas ================= */
export async function tugas(ctx) {
  const { api, profil, params } = ctx;
  const t = await api.tugas(Number(params[0]));
  if (!t) return h("div.card", h("h2", "Tugas tidak ditemukan"), h("a", { href: "#/beranda" }, "Kembali"));
  const p = await api.pengajaran(t.pengajaran_id);
  const lewat = new Date(t.tenggat) < new Date();

  const kepala = h(
    "div.card",
    h("div.meta", `${p?.mapel_nama ?? ""} · Kelas ${p?.kelas_nama ?? ""}`, lewat ? badge("Lewat tenggat", "danger") : badge(relatif(t.tenggat), "info"), t.terima_terlambat ? badge("Terlambat diterima") : null),
    h("h1", { style: "margin-top:.35rem" }, t.judul),
    h("div.meta", `Tenggat ${waktu(t.tenggat)}`, `Nilai maksimal ${Number(t.nilai_maks)}`),
    t.instruksi ? h("p.isi", t.instruksi) : null,
    daftarBerkas(api, t.berkas, null)
  );

  let bawah;
  if (profil.peran === "siswa") bawah = await bagianSiswa(ctx, t, lewat);
  else bawah = await bagianGuru(ctx, t, p);

  const hapus =
    p && bolehKelola(profil, p)
      ? h(
          "div.aksi",
          h(
            "button.btn.btn-ghost.btn-sm",
            {
              type: "button",
              onclick: async (ev) => {
                if (!(await konfirmasi(`Hapus tugas "${t.judul}"? Tugas yang sudah ada pengumpulannya tidak bisa dihapus.`))) return;
                const ok = await jalankan(ev.currentTarget, () => api.hapusTugas(t).then(() => true));
                if (ok) {
                  toast("Tugas dihapus.");
                  ctx.pergi(`pengajaran/${t.pengajaran_id}/tugas`);
                }
              },
            },
            "Hapus tugas"
          )
        )
      : null;

  return h(
    "div",
    h("a.crumb", { href: profil.peran === "siswa" ? "#/tugas" : `#/pengajaran/${t.pengajaran_id}/tugas` }, "← Kembali"),
    kepala,
    bawah,
    hapus
  );
}

async function bagianSiswa(ctx, t, lewat) {
  const { api } = ctx;
  const s = await api.pengumpulanSaya(t.id);
  const dinilai = s && s.nilai != null;
  const bisaKirim = !dinilai && (!lewat || t.terima_terlambat);

  const hasil = dinilai
    ? h(
        "div.card",
        h("h2", "Nilai"),
        h("div.nilai-besar", `${Number(s.nilai)} / ${Number(t.nilai_maks)}`),
        s.komentar ? h("p.isi", s.komentar) : h("p.kosong", "Tanpa komentar."),
        h("div.meta", `Dinilai ${waktu(s.dinilai_at)}`)
      )
    : null;

  const status = s
    ? h("div.meta", badgeStatus(dinilai ? "dinilai" : s.terlambat ? "terlambat" : "dikumpulkan"), `Dikumpulkan ${waktu(s.dikumpulkan_at)}`)
    : h("div.meta", badgeStatus("belum"));

  let form = null;
  if (bisaKirim) {
    const teks = h("textarea", { name: "teks", maxlength: 20000, value: s?.teks ?? "", placeholder: "Tulis jawaban atau catatan untuk guru…" });
    const files = inputFile();
    const btn = h("button.btn", { type: "submit" }, s ? "Perbarui jawaban" : "Kumpulkan");
    form = h(
      "form",
      {
        onsubmit: async (ev) => {
          ev.preventDefault();
          if (!teks.value.trim() && !files.files.length && !(s?.berkas?.length)) return toast("Isi jawaban atau lampirkan file.", "error");
          if (!cekUkuran(files.files)) return;
          const ok = await jalankan(btn, async () => {
            const row = await api.kumpulkan(t.id, teks.value.trim() || null, s?.id);
            return { gagal: await unggahSemua(api, { pengumpulan_id: row.id }, files.files) };
          });
          if (ok) {
            toast(ok.gagal ? "Jawaban tersimpan, sebagian file gagal diunggah." : "Jawaban terkirim.", ok.gagal ? "error" : "ok");
            ctx.segarkan();
          }
        },
      },
      lewat ? h("p.hint", "Tenggat sudah lewat; pengumpulan akan ditandai terlambat.") : null,
      field("Jawaban", teks),
      field(s ? "Tambah file" : "File (opsional)", files, "Maks. 25 MB per file."),
      h("div.aksi", btn)
    );
  }

  return h(
    "div",
    hasil,
    h(
      "div.card",
      h("div.card-head", h("h2", "Pengumpulan saya"), status),
      s?.teks && !bisaKirim ? h("p.isi", s.teks) : null,
      s ? daftarBerkas(api, s.berkas, bisaKirim ? () => ctx.segarkan() : null) : null,
      form ?? (!s ? h("p.kosong", dinilai ? "" : "Tenggat sudah lewat dan tugas ini tidak menerima pengumpulan terlambat.") : null)
    )
  );
}

async function bagianGuru(ctx, t, p) {
  const { api, profil } = ctx;
  const bisaNilai = p && p.guru_id === profil.id;
  if (!bisaNilai && profil.peran !== "admin") {
    return h("div.card", h("h2", "Pengumpulan siswa"), kosong("Hanya guru pengajar mapel ini yang bisa melihat dan menilai pengumpulan."));
  }
  const [anggota, kumpul] = await Promise.all([api.anggotaKelas(p.kelas_id), api.daftarPengumpulan(t.id)]);
  const bySiswa = new Map(kumpul.map((s) => [s.siswa_id, s]));
  const sudah = kumpul.length;
  const dinilai = kumpul.filter((s) => s.nilai != null).length;

  function bukaNilai(s, nama) {
    dialog(`${nama} · ${t.judul}`, (close) => {
      const nilai = h("input", { type: "number", min: 0, max: Number(t.nilai_maks), step: "0.5", value: s.nilai ?? "", disabled: !bisaNilai });
      const komentar = h("textarea", { maxlength: 5000, value: s.komentar ?? "", disabled: !bisaNilai, placeholder: "Umpan balik untuk siswa" });
      const btn = h("button.btn", { type: "submit" }, "Simpan nilai");
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            const n = nilai.value === "" ? null : Number(nilai.value);
            if (n != null && n > Number(t.nilai_maks)) return toast(`Nilai maksimal ${Number(t.nilai_maks)}.`, "error");
            const ok = await jalankan(btn, () => api.beriNilai(s.id, n, komentar.value.trim() || null));
            if (ok) {
              close();
              toast("Nilai disimpan.");
              ctx.segarkan();
            }
          },
        },
        h("div.meta", `Dikumpulkan ${waktu(s.dikumpulkan_at)}`, s.terlambat ? badge("Terlambat", "danger") : null),
        s.teks ? h("p.isi", s.teks) : h("p.kosong", "Tanpa teks jawaban."),
        daftarBerkas(api, s.berkas, null),
        h("hr", { style: "border:0;border-top:1px solid var(--border);margin:1rem 0" }),
        h("div.form-row", field(`Nilai (0–${Number(t.nilai_maks)})`, nilai)),
        field("Komentar", komentar),
        bisaNilai ? h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn) : h("p.hint", "Hanya guru pengajar yang bisa menilai.")
      );
    });
  }

  const baris = anggota.map((a) => {
    const s = bySiswa.get(a.id);
    const status = !s ? "belum" : s.nilai != null ? "dinilai" : s.terlambat ? "terlambat" : "dikumpulkan";
    return h(
      "tr",
      h("td", a.nama),
      h("td.angka", a.nis ?? "–"),
      h("td", badgeStatus(status)),
      h("td.angka", s ? waktu(s.dikumpulkan_at) : "–"),
      h("td.angka", s?.nilai != null ? `${Number(s.nilai)}` : "–"),
      h("td", s ? h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => bukaNilai(s, a.nama) }, bisaNilai ? (s.nilai != null ? "Ubah nilai" : "Nilai") : "Lihat") : null)
    );
  });

  return h(
    "div.card",
    h("div.card-head", h("h2", "Pengumpulan siswa"), h("div.meta", badge(`${sudah}/${anggota.length} mengumpulkan`, "info"), badge(`${dinilai} dinilai`, "ok"))),
    anggota.length
      ? h("div.tabel-wrap", h("table", h("thead", h("tr", h("th", "Nama"), h("th", "NIS"), h("th", "Status"), h("th", "Dikumpulkan"), h("th", "Nilai"), h("th", ""))), h("tbody", baris)))
      : kosong("Belum ada siswa di kelas ini.")
  );
}
