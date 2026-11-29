/* Formulir pendaftaran JIAIS — vanilla JS.
 *
 * Tombol [data-daftar-open] (menu "Daftar") membuka <dialog id="daftar-dialog">.
 * Data dikirim ke POST /api/daftar. Server tetap memvalidasi ulang semuanya;
 * validasi di sini hanya agar pengguna cepat tahu field mana yang perlu diperbaiki.
 */
(function () {
  "use strict";

  var dialog = document.getElementById("daftar-dialog");
  var form = document.getElementById("daftar-form");
  if (!dialog || !form || typeof dialog.showModal !== "function") return; // browser lama: tetap pakai link WhatsApp

  var I18N = window.JIAIS_I18N;
  var t = I18N.t;

  var JENJANG = {
    sd: { min: 1, max: 6 },
    smp: { min: 7, max: 9 },
    sma: { min: 10, max: 12 },
  };

  var el = {
    alert: document.getElementById("daftar-alert"),
    jenjang: document.getElementById("f-jenjang"),
    kelasWrap: document.getElementById("w-kelas"),
    kelas: document.getElementById("f-kelas"),
    kelasHint: document.getElementById("h-kelas"),
    sekolahOpt: document.getElementById("opt-sekolah"),
    beasiswaWrap: document.getElementById("w-beasiswa"),
    beasiswa: document.getElementById("f-ajukan_beasiswa"),
    consent: document.getElementById("f-consent"),
    submit: document.getElementById("daftar-submit"),
    done: document.getElementById("daftar-done"),
    number: document.getElementById("daftar-number"),
    doneBody: document.getElementById("daftar-done-body"),
    wa: document.getElementById("daftar-wa"),
  };

  // Disimpan agar pesan bisa diterjemahkan ulang saat bahasa diganti.
  var state = { errors: {}, alert: null, result: null, sending: false };

  /* ---------- Teks ---------- */
  function has(key) {
    return t(key) !== key;
  }

  function errorText(field, code) {
    var specific = "form.err." + field + "." + code;
    if (has(specific)) return t(specific);
    var general = "form.err." + code;
    return has(general) ? t(general) : t("form.err.tidak_valid");
  }

  /* ---------- Field yang bergantung pada pilihan lain ---------- */
  function jenisValue() {
    var r = form.querySelector('input[name="jenis"]:checked');
    return r ? r.value : "";
  }

  function syncDependentFields() {
    var j = JENJANG[el.jenjang.value];
    var pindahan = jenisValue() === "pindahan";

    // Kelas: siswa baru otomatis kelas awal; pindahan memilih kelas.
    el.kelasWrap.hidden = !(j && pindahan);
    if (j && pindahan) {
      var keep = el.kelas.value;
      el.kelas.textContent = "";
      for (var k = j.min; k <= j.max; k++) {
        var opt = document.createElement("option");
        opt.value = String(k);
        opt.textContent = t("form.kelasN", { n: k });
        el.kelas.appendChild(opt);
      }
      if (keep && Number(keep) >= j.min && Number(keep) <= j.max) el.kelas.value = keep;
      else el.kelas.value = String(Math.min(j.min + 1, j.max));
    }
    el.kelasHint.textContent = j && !pindahan ? t("form.kelasHintBaru", { n: j.min }) : "";
    el.kelasHint.hidden = !el.kelasHint.textContent;

    // Sekolah asal wajib untuk pindahan.
    el.sekolahOpt.hidden = pindahan;

    // Beasiswa hanya SMP dan SMA.
    var sd = el.jenjang.value === "sd";
    el.beasiswaWrap.hidden = sd;
    if (sd) el.beasiswa.value = "tidak";
  }

  /* ---------- Tampilan error ---------- */
  var FIELD_IDS = {
    jenjang: "f-jenjang",
    kelas_tujuan: "f-kelas",
    nama_siswa: "f-nama_siswa",
    tanggal_lahir: "f-tanggal_lahir",
    sekolah_asal: "f-sekolah_asal",
    nama_wali: "f-nama_wali",
    hubungan_wali: "f-hubungan_wali",
    no_whatsapp: "f-no_whatsapp",
    email: "f-email",
    ajukan_beasiswa: "f-ajukan_beasiswa",
    catatan: "f-catatan",
    consent: "f-consent",
  };
  var RADIO_FIELDS = { jenis: true, jenis_kelamin: true };

  function inputsFor(field) {
    if (RADIO_FIELDS[field]) return form.querySelectorAll('input[name="' + field + '"]');
    var node = document.getElementById(FIELD_IDS[field]);
    return node ? [node] : [];
  }

  function renderErrors() {
    var boxes = form.querySelectorAll(".field-error");
    for (var i = 0; i < boxes.length; i++) {
      var field = boxes[i].id.slice(2); // "e-nama_siswa" → "nama_siswa"
      var code = state.errors[field];
      boxes[i].textContent = code ? errorText(field, code) : "";
      var inputs = inputsFor(field);
      for (var n = 0; n < inputs.length; n++) {
        if (code) {
          inputs[n].setAttribute("aria-invalid", "true");
          inputs[n].setAttribute("aria-describedby", boxes[i].id);
        } else {
          inputs[n].removeAttribute("aria-invalid");
          inputs[n].removeAttribute("aria-describedby");
        }
      }
    }
  }

  function focusFirstError() {
    var order = ["jenjang", "jenis", "kelas_tujuan", "nama_siswa", "tanggal_lahir", "jenis_kelamin", "sekolah_asal",
      "nama_wali", "hubungan_wali", "no_whatsapp", "email", "ajukan_beasiswa", "catatan", "consent"];
    for (var i = 0; i < order.length; i++) {
      if (state.errors[order[i]]) {
        var inputs = inputsFor(order[i]);
        if (inputs[0]) inputs[0].focus();
        return;
      }
    }
  }

  // alert: { key, wa: bool } atau null
  function renderAlert() {
    var a = state.alert;
    el.alert.hidden = !a;
    el.alert.textContent = "";
    if (!a) return;
    el.alert.appendChild(document.createTextNode(t(a.key) + " "));
    if (a.wa) {
      var link = document.createElement("a");
      link.href = I18N.waHref(t("wa.register"));
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = t("form.alertWa");
      el.alert.appendChild(link);
    }
  }

  /* ---------- Validasi ringan di browser ---------- */
  function collect() {
    var fd = new FormData(form);
    var data = {};
    fd.forEach(function (v, k) {
      data[k] = typeof v === "string" ? v.trim() : v;
    });
    if (jenisValue() !== "pindahan") delete data.kelas_tujuan;
    else data.kelas_tujuan = Number(data.kelas_tujuan);
    return data;
  }

  function validate(d) {
    var e = {};
    if (!d.jenjang) e.jenjang = "wajib";
    if (!d.jenis) e.jenis = "wajib";
    if (!d.nama_siswa || d.nama_siswa.length < 2) e.nama_siswa = "wajib";
    if (!d.tanggal_lahir) e.tanggal_lahir = "wajib";
    if (!d.jenis_kelamin) e.jenis_kelamin = "wajib";
    if (d.jenis === "pindahan" && !d.sekolah_asal) e.sekolah_asal = "wajib_untuk_pindahan";
    if (!d.nama_wali || d.nama_wali.length < 2) e.nama_wali = "wajib";
    if (!d.hubungan_wali) e.hubungan_wali = "wajib";
    var digits = (d.no_whatsapp || "").replace(/\D/g, "");
    if (!digits) e.no_whatsapp = "wajib";
    else if (digits.length < 9 || digits.length > 15) e.no_whatsapp = "tidak_valid";
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) e.email = "tidak_valid";
    if (!el.consent.checked) e.consent = "wajib";
    return e;
  }

  /* ---------- Kirim ---------- */
  function setSending(on) {
    state.sending = on;
    el.submit.disabled = on;
    el.submit.textContent = t(on ? "form.sending" : "form.submit");
    form.setAttribute("aria-busy", String(on));
  }

  function showDone(result) {
    state.result = result;
    form.hidden = true;
    el.done.hidden = false;
    renderDone();
    el.done.querySelector("h3").setAttribute("tabindex", "-1");
    el.done.querySelector("h3").focus();
  }

  function renderDone() {
    var r = state.result;
    if (!r) return;
    var nomor = String(r.id).slice(0, 8).toUpperCase();
    el.number.textContent = nomor;
    el.doneBody.textContent = t("form.doneBody", { gelombang: r.gelombang });
    el.wa.href = I18N.waHref(t("form.waConfirm", { nomor: nomor, nama: r.nama }));
  }

  function handleResponse(status, body, data) {
    if (status === 201 && body && body.id) {
      showDone({ id: body.id, gelombang: body.gelombang, nama: data.nama_siswa });
      return;
    }
    var err = body && body.error;
    if (status === 422 && body && body.fields && Object.keys(body.fields).length) {
      state.errors = body.fields;
      state.alert = { key: "form.alertFix" };
    } else if (status === 422) {
      state.alert = { key: "form.alertInvalid", wa: true };
    } else if (err === "pendaftaran_ditutup") {
      state.alert = { key: "form.alertClosed", wa: true };
    } else if (err === "sudah_terdaftar") {
      state.alert = { key: "form.alertDuplicate", wa: true };
    } else if (status === 429) {
      state.alert = { key: "form.alertRateLimited" };
    } else {
      state.alert = { key: "form.alertUnavailable", wa: true };
    }
    renderErrors();
    renderAlert();
    if (Object.keys(state.errors).length) focusFirstError();
    else el.alert.scrollIntoView({ block: "nearest" });
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (state.sending) return;

    var data = collect();
    state.errors = validate(data);
    state.alert = null;
    renderAlert();
    renderErrors();
    if (Object.keys(state.errors).length) {
      focusFirstError();
      return;
    }

    setSending(true);
    fetch("/api/daftar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
      .then(function (r) {
        return r.json().then(
          function (body) {
            return [r.status, body];
          },
          function () {
            return [r.status, null];
          }
        );
      })
      .then(function (res) {
        handleResponse(res[0], res[1], data);
      })
      .catch(function () {
        handleResponse(0, null, data);
      })
      .then(function () {
        setSending(false);
      });
  });

  // Hapus error sebuah field begitu pengguna mengubahnya.
  form.addEventListener("input", onEdit);
  form.addEventListener("change", onEdit);
  function onEdit(ev) {
    var name = ev.target.name || (ev.target.id === "f-consent" ? "consent" : "");
    if (ev.target === el.jenjang || ev.target.name === "jenis") syncDependentFields();
    if (name && state.errors[name]) {
      delete state.errors[name];
      renderErrors();
    }
  }

  /* ---------- Buka / tutup ---------- */
  function resetForm() {
    form.reset();
    state.errors = {};
    state.alert = null;
    state.result = null;
    form.hidden = false;
    el.done.hidden = true;
    renderErrors();
    renderAlert();
    syncDependentFields();
  }

  function open() {
    if (state.result) resetForm(); // setelah berhasil, buka formulir kosong lagi
    var navToggle = document.getElementById("nav-toggle");
    if (navToggle) navToggle.checked = false; // tutup menu HP
    var maxDate = new Date().toISOString().slice(0, 10);
    document.getElementById("f-tanggal_lahir").max = maxDate;
    dialog.showModal();
    document.documentElement.classList.add("dialog-open");
    el.jenjang.focus({ preventScroll: true });
    form.scrollTop = 0;
  }

  dialog.addEventListener("close", function () {
    document.documentElement.classList.remove("dialog-open");
  });

  document.addEventListener("click", function (ev) {
    if (ev.target.closest("[data-daftar-open]")) {
      ev.preventDefault();
      open();
    } else if (ev.target.closest("[data-daftar-close]")) {
      dialog.close();
    }
  });

  // Buka langsung lewat link #daftar (mis. dibagikan admin).
  if (location.hash === "#daftar") open();

  I18N.onChange(function () {
    syncDependentFields();
    renderErrors();
    renderAlert();
    renderDone();
    if (!state.sending) el.submit.textContent = t("form.submit");
  });

  syncDependentFields();
})();
