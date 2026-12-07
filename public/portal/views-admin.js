/*
 * Halaman admin: Pengguna, Kelas, Pengajaran & Jadwal, Pendaftar diterima.
 */
import {
  h, kosongkan, tanggal, toast, dialog, konfirmasi, field, select, jalankan, kosong, badge, salin, memuat, jam, NAMA_HARI,
  pesanError,
} from "./ui.js";
import { gridJadwal } from "./views-umum.js";

const LABEL_PERAN = { siswa: "Siswa", guru: "Guru", admin: "Admin" };

// Password sementara hanya ditampilkan sekali.
function tampilPassword(judul, { login, password_sementara }) {
  dialog(judul, (close) =>
    h(
      "div",
      h("p", "Berikan data login ini ke pemilik akun. Password hanya ditampilkan sekali; minta pengguna menggantinya setelah masuk."),
      login ? h("div.field", h("label", "Login"), h("div.rahasia", h("code", login), h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => salin(login) }, "Salin"))) : null,
      h("div.field", h("label", "Password sementara"), h("div.rahasia", h("code", password_sementara), h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => salin(password_sementara) }, "Salin"))),
      h("div.aksi", h("button.btn", { type: "button", onclick: close }, "Selesai"))
    )
  );
}

// Tampilkan error per field dari endpoint admin (422 {fields}).
function errorFields(e) {
  if (!e?.fields || !Object.keys(e.fields).length) return pesanError(e);
  return "Periksa: " + Object.entries(e.fields).map(([k, v]) => `${k} (${v.replace(/_/g, " ")})`).join(", ");
}

/* ================= Pengguna ================= */
export async function pengguna(ctx) {
  const { api, profil } = ctx;
  const [rows, kelasList] = await Promise.all([api.daftarPengguna(), api.daftarKelas(profil.tahun_ajaran)]);
  let filterPeran = "semua";
  let cari = "";

  const tbody = h("tbody");
  const info = h("span.meta");
  const render = () => {
    kosongkan(tbody);
    const q = cari.toLowerCase();
    const list = rows.filter(
      (u) => (filterPeran === "semua" || u.peran === filterPeran) && (!q || u.nama.toLowerCase().includes(q) || (u.siswa?.nis ?? "").includes(q) || (u.guru?.nip ?? "").toLowerCase().includes(q))
    );
    info.textContent = `${list.length} dari ${rows.length} pengguna`;
    if (!list.length) return tbody.append(h("tr", h("td", { colspan: 5 }, kosong("Tidak ada pengguna yang cocok."))));
    for (const u of list) {
      tbody.append(
        h(
          "tr",
          h("td", h("strong", u.nama)),
          h("td", badge(LABEL_PERAN[u.peran], u.peran === "admin" ? "warn" : u.peran === "guru" ? "info" : "")),
          h("td.angka", u.siswa?.nis ? `NIS ${u.siswa.nis}` : u.guru?.nip ? `NIP ${u.guru.nip}` : "–"),
          h("td", u.aktif ? badge("Aktif", "ok") : badge("Nonaktif", "danger")),
          h(
            "td",
            h(
              "div.aksi.aksi-kiri",
              { style: "margin:0" },
              h(
                "button.btn.btn-ghost.btn-sm",
                {
                  type: "button",
                  onclick: async (ev) => {
                    if (!(await konfirmasi(`Reset password ${u.nama}? Password lama tidak berlaku lagi.`, "Reset"))) return;
                    const r = await jalankan(ev.currentTarget, () => api.resetPassword(u.id));
                    if (r) tampilPassword(`Password baru · ${u.nama}`, { login: u.siswa?.nis ?? null, password_sementara: r.password_sementara });
                  },
                },
                "Reset password"
              ),
              u.id === profil.id
                ? null
                : h(
                    "button.btn.btn-ghost.btn-sm",
                    {
                      type: "button",
                      onclick: async (ev) => {
                        const target = !u.aktif;
                        if (!target && !(await konfirmasi(`Nonaktifkan ${u.nama}? Pengguna tidak bisa melihat data portal lagi.`, "Nonaktifkan"))) return;
                        const ok = await jalankan(ev.currentTarget, () => api.setAktif(u.id, target).then(() => true));
                        if (ok) {
                          u.aktif = target;
                          render();
                          toast(target ? "Akun diaktifkan." : "Akun dinonaktifkan.");
                        }
                      },
                    },
                    u.aktif ? "Nonaktifkan" : "Aktifkan"
                  )
            )
          )
        )
      );
    }
  };

  function formBaru() {
    dialog("Tambah akun", (close) => {
      const peran = select("peran", [["siswa", "Siswa"], ["guru", "Guru"], ["admin", "Admin"]]);
      const nama = h("input", { name: "nama", required: true, minlength: 2, maxlength: 100 });
      const email = h("input", { name: "email", type: "email", autocomplete: "off" });
      const nip = h("input", { name: "nip", maxlength: 30 });
      const wa = h("input", { name: "no_whatsapp", inputmode: "tel", placeholder: "0812…" });
      const nis = h("input", { name: "nis", inputmode: "numeric", pattern: "[0-9]{4,12}" });
      const lahir = h("input", { name: "tanggal_lahir", type: "date" });
      const jk = select("jenis_kelamin", [["L", "Laki-laki"], ["P", "Perempuan"]]);
      const kelas = select("kelas_id", [["", "— Belum ada kelas —"], ...kelasList.map((k) => [k.id, k.nama])]);
      const err = h("p.error-text", { role: "alert" });
      const btn = h("button.btn", { type: "submit" }, "Buat akun");

      const grupSiswa = h("div", h("div.form-row", field("NIS", nis, "Dipakai untuk login."), field("Tanggal lahir", lahir)), h("div.form-row", field("Jenis kelamin", jk), field("Kelas", kelas)));
      const grupStaf = h("div", field("Email", email, "Dipakai untuk login."));
      const grupGuru = h("div.form-row", field("NIP (opsional)", nip), field("WhatsApp (opsional)", wa));
      const sync = () => {
        const s = peran.value === "siswa";
        grupSiswa.classList.toggle("sembunyi", !s);
        grupStaf.classList.toggle("sembunyi", s);
        grupGuru.classList.toggle("sembunyi", peran.value !== "guru");
        nis.required = s;
        lahir.required = s;
        email.required = !s;
      };
      peran.addEventListener("change", sync);
      sync();

      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            err.textContent = "";
            const p = peran.value;
            const body =
              p === "siswa"
                ? { peran: p, nama: nama.value, nis: nis.value.trim(), tanggal_lahir: lahir.value, jenis_kelamin: jk.value, kelas_id: kelas.value || null }
                : { peran: p, nama: nama.value, email: email.value.trim(), ...(p === "guru" ? { nip: nip.value.trim() || null, no_whatsapp: wa.value.trim() || null } : {}) };
            btn.disabled = true;
            try {
              const r = await api.buatPengguna(body);
              close();
              tampilPassword(`Akun ${LABEL_PERAN[p].toLowerCase()} dibuat · ${body.nama}`, r);
              ctx.segarkan();
            } catch (e) {
              err.textContent = errorFields(e);
            } finally {
              btn.disabled = false;
            }
          },
        },
        h("div.form-row", field("Peran", peran), field("Nama lengkap", nama)),
        grupSiswa,
        grupStaf,
        grupGuru,
        err,
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  const filterBar = h(
    "div.tabs",
    { role: "tablist" },
    [["semua", "Semua"], ["siswa", "Siswa"], ["guru", "Guru"], ["admin", "Admin"]].map(([k, l]) =>
      h(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": String(k === filterPeran),
          onclick: (ev) => {
            filterPeran = k;
            for (const b of filterBar.children) b.setAttribute("aria-selected", String(b === ev.currentTarget));
            render();
          },
        },
        l
      )
    )
  );

  render();
  return h(
    "div",
    h("div.page-head", h("div", h("h1", "Pengguna"), h("p", "Akun dibuat admin; tidak ada pendaftaran mandiri.")), h("button.btn", { type: "button", onclick: formBaru }, "Tambah akun")),
    h(
      "div.card",
      filterBar,
      h(
        "div.inline-form",
        { style: "margin-bottom:.75rem" },
        field("Cari nama / NIS / NIP", h("input", { type: "search", oninput: (ev) => { cari = ev.target.value.trim(); render(); } })),
        info
      ),
      h("div.tabel-wrap", h("table", h("thead", h("tr", h("th", "Nama"), h("th", "Peran"), h("th", "Identitas"), h("th", "Status"), h("th", "Aksi"))), tbody))
    )
  );
}

/* ================= Kelas ================= */
const BATAS = { sd: [1, 6], smp: [7, 9], sma: [10, 12] };

export async function kelas(ctx) {
  const { api, profil } = ctx;
  const ta = profil.tahun_ajaran;
  const [rows, guru] = await Promise.all([api.daftarKelas(ta), api.daftarGuru()]);

  function formBaru() {
    dialog("Buat kelas", (close) => {
      const jenjang = select("jenjang_kode", [["sd", "SD"], ["smp", "SMP"], ["sma", "SMA"]], { value: "smp" });
      const tingkat = h("select", { name: "tingkat" });
      const nama = h("input", { name: "nama", required: true, maxlength: 20, placeholder: "mis. 7A" });
      const wali = select("wali_kelas_id", [["", "— Belum ada —"], ...guru.map((g) => [g.id, g.nama])]);
      const btn = h("button.btn", { type: "submit" }, "Simpan");
      const isiTingkat = () => {
        const [a, b] = BATAS[jenjang.value];
        kosongkan(tingkat);
        for (let i = a; i <= b; i++) tingkat.append(h("option", { value: i }, `Kelas ${i}`));
      };
      jenjang.addEventListener("change", isiTingkat);
      isiTingkat();
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            const ok = await jalankan(btn, () =>
              api.buatKelas({ tahun_ajaran: ta, jenjang_kode: jenjang.value, tingkat: Number(tingkat.value), nama: nama.value.trim(), wali_kelas_id: wali.value || null })
            );
            if (ok) {
              close();
              toast("Kelas dibuat.");
              ctx.segarkan();
            }
          },
        },
        h("p.hint", `Tahun ajaran ${ta ?? "-"}`),
        h("div.form-row", field("Jenjang", jenjang), field("Tingkat", tingkat)),
        h("div.form-row", field("Nama kelas", nama), field("Wali kelas", wali)),
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  async function kelolaAnggota(k) {
    const wadah = h("div", memuat());
    const muat = async () => {
      const [anggota, bebas] = await Promise.all([api.anggotaKelas(k.id), api.siswaTanpaKelas(ta)]);
      const pilih = select("siswa", [["", bebas.length ? "— Pilih siswa —" : "Semua siswa sudah punya kelas"], ...bebas.map((s) => [s.id, `${s.nama} (${s.nis})`])]);
      const btn = h("button.btn", { type: "submit", disabled: !bebas.length }, "Tambahkan");
      kosongkan(wadah).append(
        h(
          "form.inline-form",
          {
            onsubmit: async (ev) => {
              ev.preventDefault();
              if (!pilih.value) return;
              const ok = await jalankan(btn, () => api.tambahAnggota(k.id, pilih.value).then(() => true));
              if (ok) muat();
            },
          },
          field("Tambah siswa (tanpa kelas di TA ini)", pilih),
          btn
        ),
        anggota.length
          ? h(
              "ul.list",
              anggota.map((s) =>
                h(
                  "li",
                  { style: "display:flex;justify-content:space-between;gap:.5rem;align-items:center;flex-wrap:wrap" },
                  h("span", h("strong", s.nama), " ", h("span.meta", { style: "display:inline" }, s.nis ? `NIS ${s.nis}` : "")),
                  h(
                    "button.btn.btn-ghost.btn-sm",
                    {
                      type: "button",
                      onclick: async (ev) => {
                        if (!(await konfirmasi(`Keluarkan ${s.nama} dari ${k.nama}?`, "Keluarkan"))) return;
                        const ok = await jalankan(ev.currentTarget, () => api.hapusAnggota(k.id, s.id).then(() => true));
                        if (ok) muat();
                      },
                    },
                    "Keluarkan"
                  )
                )
              )
            )
          : kosong("Belum ada siswa.")
      );
    };
    const d = dialog(`Anggota kelas ${k.nama}`, wadah);
    d.el.addEventListener("close", () => ctx.segarkan());
    await muat();
  }

  return h(
    "div",
    h("div.page-head", h("div", h("h1", "Kelas"), h("p", `Tahun ajaran ${ta ?? "-"}`)), h("button.btn", { type: "button", onclick: formBaru }, "Buat kelas")),
    h(
      "div.card",
      rows.length
        ? h(
            "div.tabel-wrap",
            h(
              "table",
              h("thead", h("tr", h("th", "Kelas"), h("th", "Jenjang"), h("th", "Wali kelas"), h("th", "Siswa"), h("th", ""))),
              h(
                "tbody",
                rows.map((k) =>
                  h(
                    "tr",
                    h("td", h("strong", k.nama)),
                    h("td", `${k.jenjang_kode.toUpperCase()} · kelas ${k.tingkat}`),
                    h("td", k.wali_nama ?? "–"),
                    h("td.angka", k.jumlah_siswa),
                    h("td", h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => kelolaAnggota(k) }, "Kelola anggota"))
                  )
                )
              )
            )
          )
        : kosong("Belum ada kelas di tahun ajaran ini.")
    )
  );
}

/* ================= Pengajaran & jadwal ================= */
export async function pengajaran(ctx) {
  const { api, profil } = ctx;
  const [kelasList, guru] = await Promise.all([api.daftarKelas(profil.tahun_ajaran), api.daftarGuru()]);
  if (!kelasList.length) return h("div", h("h1", "Pengajaran & jadwal"), h("div.card", kosong("Buat kelas dulu di menu Kelas.")));

  let kelasId = kelasList[0].id;
  const pilihKelas = select("kelas", kelasList.map((k) => [k.id, k.nama]), { "aria-label": "Pilih kelas" });
  const wadah = h("div", memuat());
  pilihKelas.addEventListener("change", () => {
    kelasId = Number(pilihKelas.value);
    muat();
  });

  async function muat() {
    kosongkan(wadah).append(memuat());
    const k = kelasList.find((x) => x.id === kelasId);
    const [ajar, jadwalRows, mapel] = await Promise.all([
      api.daftarPengajaran({ kelas_id: kelasId }, profil.periode_id),
      api.jadwal({ kelas_id: kelasId }, profil.periode_id),
      api.daftarMapel(k.jenjang_kode),
    ]);
    const sudah = new Set(ajar.map((a) => a.mapel_id));
    const mapelBebas = mapel.filter((m) => !sudah.has(m.id));

    const formAjar = (() => {
      const m = select("mapel_id", mapelBebas.map((x) => [x.id, x.nama]));
      const g = select("guru_id", guru.map((x) => [x.id, x.nama]));
      const btn = h("button.btn", { type: "submit", disabled: !mapelBebas.length || !guru.length }, "Tambah");
      return h(
        "form.inline-form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            const ok = await jalankan(btn, () => api.buatPengajaran({ periode_id: profil.periode_id, kelas_id: kelasId, mapel_id: Number(m.value), guru_id: g.value }));
            if (ok) {
              toast("Pengajaran ditambahkan.");
              muat();
            }
          },
        },
        field("Mapel", m),
        field("Guru", g),
        btn
      );
    })();

    function tambahJadwal(a) {
      dialog(`Jadwal · ${a.mapel_nama} ${a.kelas_nama}`, (close) => {
        const hari = select("hari", [1, 2, 3, 4, 5, 6].map((d) => [d, NAMA_HARI[d]]));
        const mulai = h("input", { type: "time", required: true, value: "07:15" });
        const selesai = h("input", { type: "time", required: true, value: "08:35" });
        const ruang = h("input", { maxlength: 50, placeholder: "mis. R-7A" });
        const btn = h("button.btn", { type: "submit" }, "Simpan");
        return h(
          "form",
          {
            onsubmit: async (ev) => {
              ev.preventDefault();
              if (selesai.value <= mulai.value) return toast("Jam selesai harus setelah jam mulai.", "error");
              const ok = await jalankan(btn, () => api.buatJadwal({ pengajaran_id: a.id, hari: Number(hari.value), jam_mulai: mulai.value, jam_selesai: selesai.value, ruang: ruang.value.trim() || null }));
              if (ok) {
                close();
                toast("Jadwal ditambahkan.");
                muat();
              }
            },
          },
          h("div.form-row", field("Hari", hari), field("Mulai", mulai), field("Selesai", selesai)),
          field("Ruang (opsional)", ruang),
          h("p.hint", `Guru: ${a.guru_nama}. Bentrok dengan jadwal kelas atau guru yang sama akan ditolak.`),
          h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
        );
      });
    }

    kosongkan(wadah).append(
      h(
        "div.card",
        h("div.card-head", h("h2", `Mata pelajaran kelas ${k.nama}`)),
        ajar.length
          ? h(
              "ul.list",
              ajar.map((a) => {
                const slot = jadwalRows.filter((j) => j.pengajaran_id === a.id);
                return h(
                  "li",
                  h("div", { style: "display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center" },
                    h("div", h("div.judul", a.mapel_nama), h("div.meta", a.guru_nama)),
                    h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => tambahJadwal(a) }, "Tambah jadwal")
                  ),
                  slot.length
                    ? h(
                        "div.meta",
                        { style: "margin-top:.35rem" },
                        slot.map((j) =>
                          h(
                            "span.badge",
                            `${NAMA_HARI[j.hari]} ${jam(j.jam_mulai)}–${jam(j.jam_selesai)}${j.ruang ? " · " + j.ruang : ""} `,
                            h(
                              "button.btn-icon",
                              {
                                type: "button",
                                "aria-label": `Hapus jadwal ${NAMA_HARI[j.hari]} ${jam(j.jam_mulai)}`,
                                style: "font-size:.75rem;padding:0 .2rem",
                                onclick: async () => {
                                  if (!(await konfirmasi(`Hapus jadwal ${a.mapel_nama} ${NAMA_HARI[j.hari]} ${jam(j.jam_mulai)}?`))) return;
                                  const ok = await jalankan(null, () => api.hapusJadwal(j.id).then(() => true));
                                  if (ok) muat();
                                },
                              },
                              "✕"
                            )
                          )
                        )
                      )
                    : h("div.meta", "Belum ada jadwal.")
                );
              })
            )
          : kosong("Belum ada mata pelajaran untuk kelas ini."),
        h("h3", { style: "margin-top:1rem" }, "Tambah mata pelajaran"),
        mapelBebas.length ? formAjar : kosong("Semua mapel jenjang ini sudah ditugaskan.")
      ),
      h("h2", { style: "margin:1.25rem 0 .75rem" }, "Pratinjau jadwal mingguan"),
      gridJadwal(jadwalRows, false)
    );
  }

  await muat();
  return h(
    "div",
    h("div.page-head", h("div", h("h1", "Pengajaran & jadwal"), h("p", `Semester ${profil.semester ?? "-"} · TA ${profil.tahun_ajaran ?? "-"}`)), h("div", { style: "min-width:180px" }, pilihKelas)),
    wadah
  );
}

/* ================= Pendaftar diterima ================= */
export async function pendaftar(ctx) {
  const { api, profil } = ctx;
  const [rows, kelasList] = await Promise.all([api.daftarPendaftar(), api.daftarKelas()]);

  function buatAkun(d) {
    dialog(`Buat akun siswa · ${d.nama_siswa}`, (close) => {
      const nis = h("input", { required: true, inputmode: "numeric", pattern: "[0-9]{4,12}", placeholder: "mis. 270001" });
      const cocok = kelasList.filter((k) => k.jenjang_kode === d.jenjang_kode);
      const kelas = select("kelas_id", [["", "— Atur nanti —"], ...cocok.map((k) => [k.id, `${k.nama} (TA ${k.tahun_ajaran})`])]);
      const err = h("p.error-text", { role: "alert" });
      const btn = h("button.btn", { type: "submit" }, "Buat akun");
      return h(
        "form",
        {
          onsubmit: async (ev) => {
            ev.preventDefault();
            err.textContent = "";
            btn.disabled = true;
            try {
              const r = await api.terimaSiswa({ pendaftaran_id: d.id, nis: nis.value.trim(), kelas_id: kelas.value || null });
              close();
              tampilPassword(`Akun siswa dibuat · ${d.nama_siswa}`, r);
              ctx.segarkan();
            } catch (e) {
              err.textContent = errorFields(e);
            } finally {
              btn.disabled = false;
            }
          },
        },
        h("p.hint", `${d.jenjang_kode.toUpperCase()} kelas ${d.kelas_tujuan} · lahir ${tanggal(d.tanggal_lahir)} · TA ${d.tahun_ajaran}. Nama, tanggal lahir, dan jenis kelamin diambil dari data pendaftaran.`),
        field("NIS", nis, "Dipakai siswa untuk login."),
        field("Kelas (opsional)", kelas, "Kelas di tahun ajaran baru bisa diatur nanti di menu Kelas."),
        err,
        h("div.aksi", h("button.btn.btn-ghost", { type: "button", onclick: close }, "Batal"), btn)
      );
    });
  }

  return h(
    "div",
    h("div.page-head", h("div", h("h1", "Pendaftar diterima"), h("p", "Ubah pendaftar berstatus diterima menjadi akun siswa portal. Status pendaftar otomatis menjadi daftar ulang."))),
    h(
      "div.card",
      rows.length
        ? h(
            "div.tabel-wrap",
            h(
              "table",
              h("thead", h("tr", h("th", "Nama"), h("th", "Jenjang"), h("th", "TA"), h("th", "Status"), h("th", ""))),
              h(
                "tbody",
                rows.map((d) =>
                  h(
                    "tr",
                    h("td", h("strong", d.nama_siswa)),
                    h("td", `${d.jenjang_kode.toUpperCase()} · kelas ${d.kelas_tujuan}`),
                    h("td.angka", d.tahun_ajaran),
                    h("td", badge(d.status === "diterima" ? "Diterima" : "Daftar ulang", d.status === "diterima" ? "info" : "ok")),
                    h("td", d.sudah_akun ? badge("Sudah punya akun", "ok") : h("button.btn.btn-sm", { type: "button", onclick: () => buatAkun(d) }, "Buat akun"))
                  )
                )
              )
            )
          )
        : kosong("Belum ada pendaftar berstatus diterima. Ubah status pendaftar di Supabase Dashboard atau tabel pendaftaran.")
    )
  );
}
