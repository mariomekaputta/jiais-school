/*
 * Portal JIAIS — entry point: pilih backend, login, layout, router hash.
 *   /portal/        → Supabase (konfigurasi dari GET /api/config)
 *   /portal/?demo   → data demo di memori (demo-api.js), tanpa backend
 */
import { h, kosongkan, toast, toastError, pesanError, dialog, field, jalankan } from "./ui.js";
import * as umum from "./views-umum.js";
import * as kelas from "./views-kelas.js";
import * as admin from "./views-admin.js";

const app = document.getElementById("app");
const DEMO_KEY = "jiais-portal-mode";

const state = { api: null, profil: null, unread: 0 };

/* ---------- Backend ---------- */
function modeDemo() {
  const q = new URLSearchParams(location.search);
  try {
    if (q.has("demo")) sessionStorage.setItem(DEMO_KEY, "demo");
    if (q.has("live")) sessionStorage.removeItem(DEMO_KEY);
    return sessionStorage.getItem(DEMO_KEY) === "demo";
  } catch {
    return q.has("demo");
  }
}

async function muatBackend() {
  const api = modeDemo() ? await import("./demo-api.js") : await import("./supabase-api.js");
  await api.init();
  return api;
}

/* ---------- Routing ---------- */
const MENU = {
  siswa: [
    ["beranda", "Beranda"],
    ["pengumuman", "Pengumuman"],
    ["jadwal", "Jadwal"],
    ["pelajaran", "Pelajaran"],
    ["tugas", "Tugas Saya"],
  ],
  guru: [
    ["beranda", "Beranda"],
    ["pengumuman", "Pengumuman"],
    ["jadwal", "Jadwal Mengajar"],
    ["pelajaran", "Kelas Saya"],
  ],
  admin: [
    ["beranda", "Beranda"],
    ["pengumuman", "Pengumuman"],
    ["jadwal", "Jadwal"],
    ["pelajaran", "Semua Pelajaran"],
    ["—", "Administrasi"],
    ["admin/pengguna", "Pengguna"],
    ["admin/kelas", "Kelas"],
    ["admin/pengajaran", "Pengajaran & Jadwal"],
    ["admin/pendaftar", "Pendaftar Diterima"],
  ],
};

const ROUTES = [
  [/^beranda$/, umum.beranda],
  [/^pengumuman$/, umum.pengumuman],
  [/^jadwal$/, umum.jadwal],
  [/^pelajaran$/, kelas.pelajaran],
  [/^pengajaran\/(\d+)(?:\/(materi|tugas|siswa))?$/, kelas.pengajaran],
  [/^tugas$/, kelas.tugasSaya, ["siswa"]],
  [/^tugas\/(\d+)$/, kelas.tugas],
  [/^admin\/pengguna$/, admin.pengguna, ["admin"]],
  [/^admin\/kelas$/, admin.kelas, ["admin"]],
  [/^admin\/pengajaran$/, admin.pengajaran, ["admin"]],
  [/^admin\/pendaftar$/, admin.pendaftar, ["admin"]],
];

function rute() {
  return location.hash.replace(/^#\/?/, "") || "beranda";
}

export function pergi(path) {
  location.hash = "#/" + path;
}

/* ---------- Layout ---------- */
let shell, main, navEl;

function demoBanner() {
  if (state.api?.mode !== "demo") return null;
  return h(
    "div.demo-banner",
    h("span", "Mode demo — data tiruan, tersimpan hanya di tab ini."),
    h("button", { type: "button", onclick: () => { state.api.resetDemo(); location.reload(); } }, "Reset data"),
    h("button", { type: "button", onclick: keluarDemo }, "Keluar mode demo")
  );
}

function keluarDemo() {
  try {
    sessionStorage.removeItem(DEMO_KEY);
  } catch {}
  location.href = location.pathname;
}

function brand() {
  return h(
    "a.brand",
    { href: "#/beranda" },
    h("span.brand-mark", { "aria-hidden": "true" }, "AI"),
    h("span", "Portal JIAIS", h("small", state.profil?.tahun_ajaran ? `TA ${state.profil.tahun_ajaran} · Smt ${state.profil.semester}` : "Internal"))
  );
}

function renderNav() {
  kosongkan(navEl);
  const aktif = rute();
  for (const [path, label] of MENU[state.profil.peran]) {
    if (path === "—") {
      navEl.append(h("div.nav-grup", label));
      continue;
    }
    const current = aktif === path || aktif.startsWith(path + "/") || (path === "pelajaran" && aktif.startsWith("pengajaran/"));
    navEl.append(
      h(
        "a",
        { href: "#/" + path, "aria-current": current ? "page" : null, onclick: () => shell.classList.remove("menu-buka") },
        label,
        path === "pengumuman" && state.unread ? h("span.count", { "aria-label": `${state.unread} belum dibaca` }, state.unread) : null
      )
    );
  }
}

export async function segarkanUnread() {
  try {
    const feed = await state.api.daftarPengumuman();
    state.unread = feed.filter((p) => !p.sudah_dibaca && p.status === "aktif").length;
  } catch {
    state.unread = 0;
  }
  if (navEl && state.profil) renderNav();
}

function toggleTema() {
  const root = document.documentElement;
  const sekarang = root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = sekarang === "dark" ? "light" : "dark";
  root.setAttribute("data-theme", next);
  try {
    localStorage.setItem("jiais-theme", next);
  } catch {}
}

function dialogPassword() {
  dialog("Ganti password", (close) => {
    const p1 = h("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const p2 = h("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const btn = h("button.btn", { type: "submit" }, "Simpan");
    return h(
      "form",
      {
        onsubmit: async (ev) => {
          ev.preventDefault();
          if (p1.value.length < 8) return toast("Password minimal 8 karakter.", "error");
          if (p1.value !== p2.value) return toast("Konfirmasi password tidak sama.", "error");
          const ok = await jalankan(btn, () => state.api.gantiPassword(p1.value).then(() => true));
          if (ok) {
            close();
            toast("Password diganti.");
          }
        },
      },
      field("Password baru", p1, "Minimal 8 karakter."),
      field("Ulangi password baru", p2),
      h("div.aksi", btn)
    );
  });
}

const LABEL_PERAN = { siswa: "Siswa", guru: "Guru", admin: "Admin" };

function renderShell() {
  navEl = h("nav.nav", { "aria-label": "Menu utama" });
  main = h("main.main", { id: "konten", tabindex: "-1" });
  const p = state.profil;
  const sidebar = h(
    "aside.sidebar",
    brand(),
    navEl,
    h(
      "div.sidebar-foot",
      h(
        "div.saya",
        h("strong", p.nama),
        h("span", [LABEL_PERAN[p.peran], p.nis ? `NIS ${p.nis}` : null, p.kelas_nama].filter(Boolean).join(" · "))
      ),
      h(
        "div.foot-aksi",
        h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: dialogPassword }, "Ganti password"),
        h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: toggleTema, "aria-label": "Ganti tema terang/gelap" }, "Tema"),
        h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: keluar }, "Keluar")
      )
    )
  );
  const topbar = h(
    "header.topbar",
    h("button.btn-icon", { type: "button", "aria-label": "Buka menu", onclick: () => shell.classList.toggle("menu-buka") }, "☰"),
    brand(),
    h("span", { style: "width:2rem" })
  );
  shell = h("div.shell", sidebar, h("div", { style: "min-width:0" }, topbar, main));
  shell.addEventListener("click", (ev) => {
    if (shell.classList.contains("menu-buka") && ev.target === shell) shell.classList.remove("menu-buka");
  });
  kosongkan(app).append(...[demoBanner(), shell].filter(Boolean));
  renderNav();
}

let renderToken = 0;
async function render() {
  if (!state.profil) return;
  const path = rute();
  renderNav();
  const token = ++renderToken;
  for (const [re, view, peran] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    if (peran && !peran.includes(state.profil.peran)) break;
    kosongkan(main).append(h("p.memuat", "Memuat…"));
    try {
      const ctx = { api: state.api, profil: state.profil, params: m.slice(1), pergi, segarkan: render, segarkanUnread, aktif: () => token === renderToken };
      const node = await view(ctx);
      if (token !== renderToken) return; // rute sudah berganti
      kosongkan(main).append(node);
    } catch (e) {
      console.error(e);
      if (token !== renderToken) return;
      kosongkan(main).append(h("div.card", h("h2", "Gagal memuat halaman"), h("p", pesanError(e)), h("button.btn", { type: "button", onclick: render }, "Coba lagi")));
    }
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return;
  }
  kosongkan(main).append(h("div.card", h("h2", "Halaman tidak ditemukan"), h("a", { href: "#/beranda" }, "Kembali ke beranda")));
}

/* ---------- Login ---------- */
function renderLogin(pesan) {
  const demo = state.api.mode === "demo";
  const login = h("input", { name: "login", autocomplete: "username", required: true, placeholder: "contoh: 990001 atau nama@jiais.sch.id" });
  const pass = h("input", { name: "password", type: "password", autocomplete: "current-password", required: !demo });
  const btn = h("button.btn", { type: "submit", style: "width:100%" }, "Masuk");
  const err = h("p.error-text", { role: "alert" }, pesan || "");

  async function masuk(nilaiLogin, nilaiPass) {
    err.textContent = "";
    const ok = await jalankan(btn, async () => {
      await state.api.masuk(nilaiLogin, nilaiPass);
      return true;
    });
    if (ok) await mulai();
  }

  const cepat = demo
    ? h(
        "div",
        h("p.pemisah", "Masuk cepat (demo)"),
        h(
          "div.demo-cepat",
          [
            ["admin.demo@jiais.sch.id", "Admin"],
            ["sari.demo@jiais.sch.id", "Guru Sari"],
            ["budi.demo@jiais.sch.id", "Guru Budi"],
            ["990001", "Siswa Andi (7A)"],
            ["990101", "Siswa Citra (10A)"],
          ].map(([l, label]) => h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => masuk(l, "demo") }, label))
        )
      )
    : null;

  kosongkan(app).append(
    ...[
      demoBanner(),
      h(
        "div.login-wrap",
        h(
          "div.card.login",
          h("a.brand", { href: "/" }, h("span.brand-mark", { "aria-hidden": "true" }, "AI"), h("span", "Portal JIAIS")),
          h("h1", { style: "text-align:center" }, "Masuk"),
          h(
            "form",
            {
              onsubmit: (ev) => {
                ev.preventDefault();
                masuk(login.value, pass.value);
              },
            },
            field("NIS (siswa) atau email (guru & admin)", login),
            field("Password", pass, demo ? "Mode demo: password apa saja." : "Lupa password? Hubungi admin sekolah."),
            err,
            btn
          ),
          cepat
        )
      ),
    ].filter(Boolean)
  );
  login.focus({ preventScroll: true });
}

function renderGagalInit(e) {
  const konfigurasi = e && e.code === "config_missing";
  kosongkan(app).append(
    h(
      "div.login-wrap",
      h(
        "div.card.login",
        h("h1", "Portal belum siap"),
        h("p", konfigurasi ? pesanError(e) : `Tidak bisa memuat portal: ${pesanError(e)}`),
        h("p.hint", "Admin: isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di server, lalu muat ulang."),
        h("div.aksi.aksi-kiri", h("a.btn", { href: "?demo" }, "Coba mode demo"), h("button.btn.btn-ghost", { type: "button", onclick: () => location.reload() }, "Muat ulang"))
      )
    )
  );
}

async function keluar() {
  await state.api.keluar();
  state.profil = null;
  history.replaceState(null, "", location.pathname + location.search);
  renderLogin();
}

/* ---------- Start ---------- */
async function mulai() {
  let p;
  try {
    p = await state.api.profil();
  } catch (e) {
    toastError(e);
    return renderLogin(pesanError(e));
  }
  if (!p) {
    await state.api.keluar();
    return renderLogin("Akun dinonaktifkan atau belum terdaftar di portal. Hubungi admin sekolah.");
  }
  state.profil = p;
  renderShell();
  await render();
  segarkanUnread();
}

window.addEventListener("hashchange", () => {
  if (state.profil) render();
});

(async () => {
  try {
    state.api = await muatBackend();
  } catch (e) {
    console.warn(e);
    return renderGagalInit(e);
  }
  state.api.onAuthChange((login) => {
    if (!login && state.profil) {
      state.profil = null;
      renderLogin("Sesi berakhir. Silakan masuk lagi.");
    }
  });
  if (await state.api.adaSesi()) await mulai();
  else renderLogin();
})();
