/*
 * Halaman umum: Beranda, Pengumuman, Jadwal.
 * Setiap view: async (ctx) → Node. ctx = { api, profil, params, pergi, segarkan, segarkanUnread }
 */
import {
  h, kosongkan, tanggal, waktu, relatif, jam, hariIni, NAMA_HARI, toast, dialog, konfirmasi, field, select,
  jalankan, kosong, badge, dariInputWaktu, memuat,
} from "./ui.js";

/* ================= Beranda ================= */
export async function beranda(ctx) {
  const { api, profil } = ctx;
  const filterJadwal = profil.peran === "siswa" ? { kelas_id: profil.kelas_id ?? -1 } : profil.peran === "guru" ? { guru_id: profil.id } : null;

  const [feed, jadwalAll] = await Promise.all([
    api.daftarPengumuman(),
    filterJadwal ? api.jadwal(filterJadwal, profil.periode_id) : Promise.resolve([]),
  ]);
  const aktif = feed.filter((p) => p.status === "aktif");
  const unread = aktif.filter((p) => !p.sudah_dibaca);
  const hari = hariIni();
  const jadwalHariIni = jadwalAll.filter((j) => j.hari === hari);

  const salam = (() => {
    const jamNow = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit" }).format(new Date()));
    return jamNow < 11 ? "Selamat pagi" : jamNow < 15 ? "Selamat siang" : jamNow < 18 ? "Selamat sore" : "Selamat malam";
  })();

  const kartu = [];
  kartu.push(
    h(
      "div.card",
      h("div.card-head", h("h2", "Pengumuman terbaru"), h("a", { href: "#/pengumuman" }, "Semua")),
      aktif.length
        ? h(
            "ul.list",
            aktif.slice(0, 4).map((p) =>
              h(
                "li",
                h("div.meta", p.sudah_dibaca ? null : h("span.dot-baru", { title: "Belum dibaca" }), p.disematkan ? badge("Disematkan", "info") : null, relatif(p.terbit_at)),
                h("a.judul", { href: "#/pengumuman" }, p.judul)
              )
            )
          )
        : kosong("Belum ada pengumuman.")
    )
  );

  if (filterJadwal) {
    kartu.push(
      h(
        "div.card",
        h("div.card-head", h("h2", `Jadwal hari ini · ${NAMA_HARI[hari]}`), h("a", { href: "#/jadwal" }, "Seminggu")),
        jadwalHariIni.length
          ? h(
              "ul.list",
              jadwalHariIni.map((j) =>
                h(
                  "li",
                  h("div.judul", `${jam(j.jam_mulai)}–${jam(j.jam_selesai)} · ${j.mapel_nama}`),
                  h("div.meta", profil.peran === "guru" ? `Kelas ${j.kelas_nama}` : j.guru_nama, j.ruang ? `Ruang ${j.ruang}` : null)
                )
              )
            )
          : kosong(hari > 6 ? "Hari Minggu — tidak ada pelajaran." : "Tidak ada jadwal hari ini.")
      )
    );
  }

  if (profil.peran === "siswa") kartu.push(await kartuTugasSiswa(api));
  if (profil.peran === "guru") kartu.push(await kartuPerluDinilai(api, profil));
  if (profil.peran === "admin") kartu.push(await kartuAdmin(api, profil));

  const stats = [h("div.card.stat", h("b", unread.length), h("span", "Pengumuman belum dibaca"))];
  if (filterJadwal) stats.push(h("div.card.stat", h("b", jadwalHariIni.length), h("span", "Pelajaran hari ini")));

  return h(
    "div",
    h("div.page-head", h("div", h("h1", `${salam}, ${profil.nama.split(" ")[0]}`), h("p", profil.peran === "siswa" && profil.kelas_nama ? `Kelas ${profil.kelas_nama}` : tanggal(new Date())))),
    h("div.grid", { style: "margin-bottom:1rem" }, stats),
    h("div.grid-2", kartu)
  );
}

async function kartuTugasSiswa(api) {
  const semua = await api.tugasSiswa();
  const belum = semua.filter((t) => t.status === "belum");
  const mendatang = belum.filter((t) => new Date(t.tenggat) > new Date()).slice(0, 5);
  const dinilai = semua.filter((t) => t.status === "dinilai").slice(-3).reverse();
  return h(
    "div.card",
    h("div.card-head", h("h2", "Tugas mendatang"), h("a", { href: "#/tugas" }, "Semua tugas")),
    mendatang.length
      ? h(
          "ul.list",
          mendatang.map((t) =>
            h("li", h("a.judul", { href: `#/tugas/${t.id}` }, t.judul), h("div.meta", t.mapel_nama, `Tenggat ${waktu(t.tenggat)}`, badge(relatif(t.tenggat), "warn")))
          )
        )
      : kosong("Tidak ada tugas yang menunggu. 🎉"),
    dinilai.length
      ? h(
          "div",
          h("h3", { style: "margin-top:1rem" }, "Nilai terbaru"),
          h("ul.list", dinilai.map((t) => h("li", h("a.judul", { href: `#/tugas/${t.id}` }, t.judul), h("div.meta", t.mapel_nama, badge(`Nilai ${Number(t.nilai)}/${Number(t.nilai_maks)}`, "ok")))))
        )
      : null
  );
}

async function kartuPerluDinilai(api, profil) {
  const ajar = await api.daftarPengajaran({ guru_id: profil.id }, profil.periode_id);
  const baris = [];
  for (const p of ajar) {
    for (const t of await api.daftarTugas(p.id)) {
      const kumpul = await api.daftarPengumpulan(t.id);
      const belum = kumpul.filter((s) => s.nilai == null).length;
      if (belum) baris.push({ t, p, belum });
    }
  }
  return h(
    "div.card",
    h("div.card-head", h("h2", "Perlu dinilai"), h("a", { href: "#/pelajaran" }, "Kelas saya")),
    baris.length
      ? h("ul.list", baris.map(({ t, p, belum }) => h("li", h("a.judul", { href: `#/tugas/${t.id}` }, t.judul), h("div.meta", `${p.mapel_nama} · ${p.kelas_nama}`, badge(`${belum} belum dinilai`, "warn")))))
      : kosong("Semua pengumpulan sudah dinilai.")
  );
}

async function kartuAdmin(api, profil) {
  const [pengguna, kelas, pendaftar] = await Promise.all([api.daftarPengguna(), api.daftarKelas(profil.tahun_ajaran), api.daftarPendaftar()]);
  const hitung = (peran) => pengguna.filter((u) => u.peran === peran && u.aktif).length;
  const tanpaAkun = pendaftar.filter((d) => !d.sudah_akun).length;
  return h(
    "div.card",
    h("div.card-head", h("h2", "Ringkasan sekolah")),
    h(
      "ul.list",
      h("li", h("div.judul", `${hitung("siswa")} siswa · ${hitung("guru")} guru · ${hitung("admin")} admin aktif`), h("a", { href: "#/admin/pengguna" }, "Kelola pengguna")),
      h("li", h("div.judul", `${kelas.length} kelas di TA ${profil.tahun_ajaran ?? "-"}`), h("a", { href: "#/admin/kelas" }, "Kelola kelas")),
      h(
        "li",
        h("div.judul", `${tanpaAkun} pendaftar diterima belum punya akun`),
        tanpaAkun ? h("a", { href: "#/admin/pendaftar" }, "Buatkan akun") : h("span.meta", "Semua sudah dibuatkan akun")
      )
    )
  );
}

/* ================= Pengumuman ================= */
const LABEL_SASARAN = { semua: "Semua", peran: "Peran", jenjang: "Jenjang", kelas: "Kelas" };

function labelSasaran(p, kelasMap) {
  switch (p.sasaran) {
    case "semua": return "Semua warga sekolah";
    case "peran": return `Semua ${p.sasaran_peran}`;
    case "jenjang": return `Jenjang ${String(p.sasaran_jenjang).toUpperCase()}`;
    case "kelas": return `Kelas ${kelasMap.get(p.sasaran_kelas_id) ?? p.sasaran_kelas_id}`;
    default: return "";
  }
}

export async function pengumuman(ctx) {
  const { api, profil } = ctx;
  const [feed, kelasList] = await Promise.all([api.daftarPengumuman(), api.daftarKelas(profil.tahun_ajaran)]);
  const kelasMap = new Map(kelasList.map((k) => [k.id, k.nama]));
  const bisaTulis = profil.peran === "admin" || profil.peran === "guru";

  const daftar = h("ul.list");
  const render = () => {
    kosongkan(daftar);
    if (!feed.length) return daftar.append(h("li", kosong("Belum ada pengumuman.")));
    for (const p of feed) daftar.append(item(p));
  };

  function item(p) {
    const milik = profil.peran === "admin" || p.penulis_id === profil.id;
    const statusBadge = p.status === "terjadwal" ? badge("Terjadwal", "warn") : p.status === "kedaluwarsa" ? badge("Kedaluwarsa") : null;
    const isi = h("p.isi", p.isi.length > 220 ? p.isi.slice(0, 220) + "…" : p.isi);
    return h(
      "li",
      h(
        "div.meta",
        !p.sudah_dibaca && p.status === "aktif" ? h("span.dot-baru", { title: "Belum dibaca" }) : null,
        p.disematkan ? badge("Disematkan", "info") : null,
        statusBadge,
        badge(labelSasaran(p, kelasMap)),
        `${p.penulis_nama ?? "-"} · ${waktu(p.terbit_at)}`
      ),
      h("button.btn-link.judul", { type: "button", onclick: () => buka(p), style: "text-align:left" }, p.judul),
      isi,
      h(
        "div.aksi.aksi-kiri",
        { style: "margin-top:.4rem" },
        h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => buka(p) }, "Baca"),
        milik
          ? h(
              "button.btn.btn-ghost.btn-sm",
              {
                type: "button",
                onclick: async (ev) => {
                  if (!(await konfirmasi(`Hapus pengumuman "${p.judul}"?`))) return;
                  const ok = await jalankan(ev.target, () => api.hapusPengumuman(p.id).then(() => true));
                  if (ok) {
                    feed.splice(feed.indexOf(p), 1);
                    render();
                    toast("Pengumuman dihapus.");
                    ctx.segarkanUnread();
                  }
                },
              },
              "Hapus"
            )
          : null
      )
    );
  }

  async function buka(p) {
    dialog(p.judul, h("div", h("div.meta", badge(labelSasaran(p, kelasMap)), `${p.penulis_nama ?? "-"} · ${waktu(p.terbit_at)}`), h("p.isi", p.isi)));
    if (!p.sudah_dibaca && p.status === "aktif") {
      try {
        await api.tandaiDibaca(p.id);
        p.sudah_dibaca = true;
        render();
        ctx.segarkanUnread();
      } catch (e) {
        console.warn(e);
      }
    }
  }

  async function tandaiSemua(ev) {
    const belum = feed.filter((p) => !p.sudah_dibaca && p.status === "aktif");
    await jalankan(ev.target, async () => {
      for (const p of belum) {
        await api.tandaiDibaca(p.id);
        p.sudah_dibaca = true;
      }
    });
    render();
    ctx.segarkanUnread();
  }

  async function formBuat() {
    let opsiKelas;
    if (profil.peran === "admin") opsiKelas = kelasList.map((k) => [k.id, k.nama]);
    else {
      const ajar = await api.daftarPengajaran({ guru_id: profil.id }, profil.periode_id);
      const ids = new Set([...ajar.map((p) => p.kelas_id), ...kelasList.filter((k) => k.wali_kelas_id === profil.id).map((k) => k.id)]);
      opsiKelas = kelasList.filter((k) => ids.has(k.id)).map((k) => [k.id, k.nama]);
    }
    if (!opsiKelas.length && profil.peran === "guru") return toast("Anda belum mengajar kelas mana pun.", "error");

    dialog("Buat pengumuman", (close) => {
      const judul = h("input", { name: "judul", required: true, minlength: 3, maxlength: 150 });
      const isi = h("textarea", { name: "isi", required: true, maxlength: 10000 });
      const sasaran = select("sasaran", profil.peran === "admin" ? Object.entries(LABEL_SASARAN) : [["kelas", "Kelas"]]);
      const fPeran = field("Peran", select("sasaran_peran", [["siswa", "Siswa"], ["guru", "Guru"], ["admin", "Admin"]]));
      const fJenjang = field("Jenjang", select("sasaran_jenjang", [["sd", "SD"], ["smp", "SMP"], ["sma", "SMA"]]));
      const fKelas = field("Kelas", select("sasaran_kelas_id", opsiKelas));
      const terbit = h("input", { type: "datetime-local", name: "terbit_at" });
      const kedaluwarsa = h("input", { type: "datetime-local", name: "kedaluwarsa_at" });
      const sematkan = h("input", { type: "checkbox", name: "disematkan" });
      const btn = h("button.btn", { type: "submit" }, "Terbitkan");

      const sync = () => {
        fPeran.classList.toggle("sembunyi", sasaran.value !== "peran");
        fJenjang.classList.toggle("sembunyi", sasaran.value !== "jenjang");
        fKelas.classList.toggle("sembunyi", sasaran.value !== "kelas");
      };
      sasaran.addEventListener("change", sync);
      sync();

      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            const f = new FormData(ev.target);
            const s = f.get("sasaran");
            const row = {
              judul: f.get("judul").trim(),
              isi: f.get("isi"),
              sasaran: s,
              sasaran_peran: s === "peran" ? f.get("sasaran_peran") : null,
              sasaran_jenjang: s === "jenjang" ? f.get("sasaran_jenjang") : null,
              sasaran_kelas_id: s === "kelas" ? Number(f.get("sasaran_kelas_id")) : null,
              disematkan: f.get("disematkan") === "on",
            };
            if (f.get("terbit_at")) row.terbit_at = dariInputWaktu(f.get("terbit_at"));
            if (f.get("kedaluwarsa_at")) row.kedaluwarsa_at = dariInputWaktu(f.get("kedaluwarsa_at"));
            const ok = await jalankan(btn, () => api.buatPengumuman(row));
            if (ok) {
              close();
              toast("Pengumuman diterbitkan.");
              ctx.segarkan();
              ctx.segarkanUnread();
            }
          },
        },
        field("Judul", judul),
        field("Isi", isi),
        h("div.form-row", field("Sasaran", sasaran), fPeran, fJenjang, fKelas),
        h("div.form-row", field("Terbit pada (opsional)", terbit, "Kosongkan untuk terbit sekarang."), field("Kedaluwarsa (opsional)", kedaluwarsa)),
        h("label.cek", sematkan, "Sematkan di atas"),
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  render();
  const adaBelum = feed.some((p) => !p.sudah_dibaca && p.status === "aktif");
  return h(
    "div",
    h(
      "div.page-head",
      h("div", h("h1", "Pengumuman"), h("p", profil.peran === "admin" ? "Admin melihat semua pengumuman, termasuk yang terjadwal dan kedaluwarsa." : "Pengumuman untuk Anda.")),
      h(
        "div.aksi",
        { style: "margin:0" },
        adaBelum ? h("button.btn.btn-ghost", { type: "button", onclick: tandaiSemua }, "Tandai semua dibaca") : null,
        bisaTulis ? h("button.btn", { type: "button", onclick: formBuat }, "Buat pengumuman") : null
      )
    ),
    h("div.card", daftar)
  );
}

/* ================= Jadwal ================= */
export async function jadwal(ctx) {
  const { api, profil } = ctx;
  const wadah = h("div", memuat());
  let filter;
  let pemilih = null;

  if (profil.peran === "siswa") filter = { kelas_id: profil.kelas_id ?? -1 };
  else if (profil.peran === "guru") filter = { guru_id: profil.id };
  else {
    const kelasList = await api.daftarKelas(profil.tahun_ajaran);
    if (!kelasList.length) return h("div", h("h1", "Jadwal"), h("div.card", kosong("Belum ada kelas di tahun ajaran ini.")));
    pemilih = select("kelas", kelasList.map((k) => [k.id, k.nama]), { "aria-label": "Pilih kelas" });
    filter = { kelas_id: kelasList[0].id };
    pemilih.addEventListener("change", () => {
      filter = { kelas_id: Number(pemilih.value) };
      muat();
    });
  }

  async function muat() {
    kosongkan(wadah).append(memuat());
    const rows = await api.jadwal(filter, profil.periode_id);
    kosongkan(wadah).append(gridJadwal(rows, profil.peran === "guru"));
  }
  await muat();

  return h(
    "div",
    h(
      "div.page-head",
      h("div", h("h1", profil.peran === "guru" ? "Jadwal mengajar" : "Jadwal pelajaran"), h("p", profil.peran === "siswa" ? `Kelas ${profil.kelas_nama ?? "-"}` : `Semester ${profil.semester ?? "-"} · TA ${profil.tahun_ajaran ?? "-"}`)),
      pemilih ? h("div", { style: "min-width:180px" }, pemilih) : null
    ),
    profil.peran === "siswa" && !profil.kelas_id ? h("div.card", kosong("Anda belum terdaftar di kelas mana pun. Hubungi admin.")) : wadah
  );
}

export function gridJadwal(rows, tampilKelas) {
  const hari = hariIni();
  return h(
    "div.jadwal-grid",
    [1, 2, 3, 4, 5, 6].map((d) => {
      const slot = rows.filter((j) => j.hari === d);
      return h(
        `section.jadwal-hari${d === hari ? ".hari-ini" : ""}`,
        { "aria-label": NAMA_HARI[d] },
        h("h3", NAMA_HARI[d], d === hari ? badge("Hari ini", "info") : null),
        slot.length
          ? slot.map((j) =>
              h("div.slot", h("b", j.mapel_nama), h("span", `${jam(j.jam_mulai)}–${jam(j.jam_selesai)}`), h("span", tampilKelas ? `Kelas ${j.kelas_nama}` : j.guru_nama), j.ruang ? h("span", j.ruang) : null)
            )
          : h("p.kosong", { style: "font-size:.83rem" }, "—")
      );
    })
  );
}
