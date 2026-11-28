/**
 * Presensi GPS + Selfie — Google Apps Script
 *
 * Langkah singkat: jalankan setup() sekali, isi sheet "Pengaturan" & "Karyawan",
 * lalu Deploy → New deployment → Web app. Detail ada di README.md.
 */

var SHEET_KARYAWAN = 'Karyawan';
var SHEET_PRESENSI = 'Presensi';
var SHEET_PENGATURAN = 'Pengaturan';
var KOLOM_PRESENSI = ['Waktu', 'Tanggal', 'ID', 'Nama', 'Jenis', 'Status', 'Telat (menit)', 'Jarak (m)', 'Akurasi (m)', 'Latitude', 'Longitude', 'Foto', 'Perangkat', 'Lokasi'];

// ===================== Logo instansi =====================
// Satu-satunya tempat mengatur logo. Isi URL gambar publik (https://...png/svg)
// atau link berbagi Google Drive ("Siapa saja yang memiliki link"). Kosong = pakai inisial.
var LOGO_URL = 'https://drive.google.com/file/d/1H-KY6KBBmepZRqYI-MRWqpP7_Mi9_XxR/view?usp=sharing';
var LOGO_INISIAL = 'B';

function logoUrl_() {
  var u = String(LOGO_URL || '').trim();
  var m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]+)/);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : u;
}

var PENGATURAN_AWAL = [
  ['nama_kantor', 'Kantor Pusat', 'Nama lokasi yang tampil di aplikasi'],
  ['lat_kantor', '-6.917464', 'Latitude titik kantor (klik kanan di Google Maps untuk menyalin)'],
  ['lng_kantor', '107.619123', 'Longitude titik kantor'],
  ['radius_meter', '100', 'Jarak maksimal dari titik kantor'],
  ['akurasi_maks', '150', 'Tolak jika akurasi GPS lebih buruk dari ini (meter)'],
  ['jam_masuk', '08:00', 'Format HH:MM'],
  ['toleransi_menit', '10', 'Lewat jam_masuk + toleransi = Telat'],
  ['jam_pulang', '17:00', 'Pulang sebelum jam ini = Pulang Cepat'],
  ['wajib_foto', 'ya', 'ya / tidak'],
  ['wajib_apk', 'ya', 'ya = wajib APK Android resmi (anti Fake GPS/Root), tidak = izinkan browser'],
  ['kunci_admin', 'ganti-kunci-ini', 'Kata sandi halaman admin (?page=admin)'],
  ['folder_foto_id', '', 'Diisi otomatis oleh setup()']
];

// ===================== Halaman =====================
function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) || 'index';
  var file = page === 'admin' ? 'admin' : 'index';
  var t = HtmlService.createTemplateFromFile(file);
  t.logoUrl = logoUrl_();
  t.logoInisial = LOGO_INISIAL;
  return t.evaluate()
    .setTitle(page === 'admin' ? 'Admin Presensi' : 'Presensi')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include_(nama) {
  return HtmlService.createHtmlOutputFromFile(nama).getContent();
}

// ===================== Setup otomatis =====================
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Buka skrip ini dari Google Sheet (Ekstensi → Apps Script).');

  var sCheck = ss.getSheetByName(SHEET_PENGATURAN);
  if (sCheck && sCheck.getLastRow() > 1) {
    tryAlert_('Setup sudah pernah dijalankan sebelumnya.');
    return;
  }

  var k = ss.getSheetByName(SHEET_KARYAWAN) || ss.insertSheet(SHEET_KARYAWAN);
  if (k.getLastRow() === 0) {
    k.appendRow(['ID', 'Nama', 'Jabatan', 'PIN', 'Aktif', 'Lokasi']);
    k.appendRow(['K001', 'Budi Santoso', 'Staf Gudang', '1234', 'ya', 'PUSAT']);
    k.appendRow(['K002', 'Siti Rahma', 'Admin', '5678', 'ya', 'PUSAT']);
    k.getRange('A:A').setNumberFormat('@');
    k.getRange('D:D').setNumberFormat('@');
    gayaHeader_(k, 6);
  }

  var p = ss.getSheetByName(SHEET_PRESENSI) || ss.insertSheet(SHEET_PRESENSI);
  if (p.getLastRow() === 0) {
    p.appendRow(KOLOM_PRESENSI);
    gayaHeader_(p, KOLOM_PRESENSI.length);
    p.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
    p.getRange('B:C').setNumberFormat('@');
  }

  var s = ss.getSheetByName(SHEET_PENGATURAN) || ss.insertSheet(SHEET_PENGATURAN);
  if (s.getLastRow() === 0) {
    s.appendRow(['Kunci', 'Nilai', 'Keterangan']);
    PENGATURAN_AWAL.forEach(function (r) { s.appendRow(r); });
    s.getRange('B:B').setNumberFormat('@');
    gayaHeader_(s, 3);
    s.autoResizeColumns(1, 3);
  }

  setupLokasi_(ss);

  var cfg = bacaPengaturan_();
  if (!cfg.folder_foto_id) {
    var folder = DriveApp.createFolder('Foto Presensi - ' + ss.getName());
    simpanPengaturan_('folder_foto_id', folder.getId());
  }

  var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Lembar1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  tryAlert_('Setup selesai. Isi sheet Pengaturan & Karyawan, lalu Deploy sebagai Web App.');
}

function gayaHeader_(sh, n) {
  sh.getRange(1, 1, 1, n).setFontWeight('bold').setBackground('#0b1f3a').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}
function tryAlert_(m) { try { SpreadsheetApp.getUi().alert(m); } catch (e) { Logger.log(m); } }

// ===================== Pengaturan =====================
function bacaPengaturan_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PENGATURAN);
  var cfg = {};
  if (!sh) return cfg;
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) { if (r[0]) cfg[String(r[0]).trim()] = String(r[1]).trim(); });
  return cfg;
}
function simpanPengaturan_(kunci, nilai) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PENGATURAN);
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (v[i][0] === kunci) { sh.getRange(i + 1, 2).setValue(nilai); return; }
  sh.appendRow([kunci, nilai, '']);
}

// ===================== Logika murni (bisa diuji di Node) =====================
function normId_(id) {
  var s = String(id == null ? '' : id).trim().toUpperCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}
function samaId_(a, b) {
  return !!normId_(a) && normId_(a) === normId_(b);
}

/** Jarak dua titik (meter) dengan rumus haversine. */
function haversine_(lat1, lng1, lat2, lng2) {
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function keMenit_(hhmm) { var p = String(hhmm || '00:00').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); }

/** Hitung status masuk/pulang dari jam (menit sejak 00:00). */
function hitungStatus_(jenis, menitSekarang, cfg) {
  if (jenis === 'Masuk') {
    var batas = keMenit_(cfg.jam_masuk) + (+cfg.toleransi_menit || 0);
    var telat = Math.max(0, menitSekarang - keMenit_(cfg.jam_masuk));
    return menitSekarang > batas ? { status: 'Telat', telat: telat } : { status: 'Tepat Waktu', telat: 0 };
  }
  return menitSekarang < keMenit_(cfg.jam_pulang) ? { status: 'Pulang Cepat', telat: 0 } : { status: 'Pulang', telat: 0 };
}

/** Validasi aturan presensi. riwayatHariIni = daftar jenis yang sudah tercatat hari ini. */
function validasi_(data, cfg, riwayatHariIni, daftarLokasi) {
  if (data.jenis !== 'Masuk' && data.jenis !== 'Pulang') return 'Jenis presensi tidak dikenal.';
  if (!isFinite(data.lat) || !isFinite(data.lng)) return 'Lokasi tidak terbaca. Aktifkan GPS lalu coba lagi.';
  var akurasiMaks = parseAngka_(cfg.akurasi_maks, 150);
  if (data.akurasi && data.akurasi > akurasiMaks) return 'Sinyal GPS kurang akurat (±' + Math.round(data.akurasi) + ' m). Pindah ke area terbuka lalu coba lagi.';
  var daftar = (daftarLokasi && daftarLokasi.length) ? daftarLokasi : [lokasiDefault_(cfg)];
  var cocok = cariLokasiTerdekat_(data.lat, data.lng, daftar);
  if (!cocok.dalamRadius) return 'Belum bisa absen ' + data.jenis.toLowerCase() + ' karena radius tidak sesuai lokasi (' + Math.round(cocok.jarak) + ' m dari ' + (cocok.lokasi.nama || cfg.nama_kantor || 'lokasi penempatan') + ', batas ' + cocok.lokasi.radius + ' m).';
  if (riwayatHariIni.indexOf(data.jenis) > -1) return 'Kamu sudah presensi ' + data.jenis.toLowerCase() + ' hari ini.';
  if (data.jenis === 'Pulang' && riwayatHariIni.indexOf('Masuk') < 0) return 'Belum ada presensi masuk hari ini.';
  if (String(cfg.wajib_foto).toLowerCase() === 'ya' && !data.foto) return 'Foto selfie wajib diambil.';
  return '';
}

// ===================== API untuk index.html =====================
function getInfo() {
  var cfg = bacaPengaturan_();
  return {
    kantor: cfg.nama_kantor || 'Presensi',
    jamMasuk: cfg.jam_masuk, jamPulang: cfg.jam_pulang,
    wajibFoto: String(cfg.wajib_foto).toLowerCase() === 'ya',
    wajibApk: String(cfg.wajib_apk || 'ya').toLowerCase() !== 'tidak',
    zona: Session.getScriptTimeZone()
  };
}

function cariKaryawan_(id, pin) {
  var idBersih = String(id || '').trim().toUpperCase();
  var pinBersih = String(pin || '').trim();
  if (!idBersih || !pinBersih) return { error: 'ID karyawan atau PIN salah.' };

  // Proteksi Brute-Force (Rate Limiting via CacheService: 5x gagal = kunci 15 menit)
  var cache = CacheService.getScriptCache();
  var kunciGagal = 'brute_' + idBersih;
  var jumlahGagal = Number(cache.get(kunciGagal) || 0);

  if (jumlahGagal >= 5) {
    return { error: 'Akun dikunci sementara karena 5 kali salah PIN. Silakan coba lagi dalam 15 menit.' };
  }

  var v = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KARYAWAN).getDataRange().getDisplayValues();
  for (var i = 1; i < v.length; i++) {
    if (samaId_(v[i][0], idBersih)) {
      if (String(v[i][4]).toLowerCase() === 'tidak') return { error: 'Akun nonaktif. Hubungi admin.' };
      if (String(v[i][3]).trim() !== pinBersih) {
        cache.put(kunciGagal, String(jumlahGagal + 1), 900); // Kunci selama 15 menit (900 detik)
        return { error: 'ID karyawan atau PIN salah.' };
      }
      // Berhasil login: reset pencatatan kegagalan
      if (jumlahGagal > 0) cache.remove(kunciGagal);
      return { id: v[i][0], nama: v[i][1], jabatan: v[i][2], lokasiKode: String(v[i][5] || '').trim() };
    }
  }

  // Jika ID tidak ditemukan, hitung juga agar penyerang tidak bisa enumerasi ID
  cache.put(kunciGagal, String(jumlahGagal + 1), 900);
  return { error: 'ID karyawan atau PIN salah.' };
}

/** Cek login + status hari ini (dipanggil saat karyawan masuk ke aplikasi). */
function cekKaryawan(id, pin) {
  var k = cariKaryawan_(id, pin);
  if (k.error) return k;
  var cfg = bacaPengaturan_();
  var resLok = resolusiLokasiKaryawan_(k.lokasiKode, cfg, bacaPetaLokasi_());
  if (resLok.error) return { error: resLok.error };
  k.lokasi = resLok.daftar;
  k.namaLokasi = resLok.daftar.map(function (x) { return x.nama; }).join(' / ');
  k.hariIni = riwayatHariIni_(k.id);
  return k;
}

function riwayatHariIni_(id) {
  var tz = Session.getScriptTimeZone();
  var tgl = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PRESENSI);
  var n = sh.getLastRow();
  if (n < 2) return [];
  var mulai = Math.max(2, n - 1500); // cukup cek baris terbaru agar cepat
  var v = sh.getRange(mulai, 1, n - mulai + 1, 5).getDisplayValues();
  return v.filter(function (r) { return r[1] === tgl && samaId_(r[2], id); })
    .map(function (r) { return r[4]; });
}

/** Simpan presensi. data: {id,pin,jenis,lat,lng,akurasi,foto(dataURL),perangkat} */
function absen(data) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, pesan: 'Server sedang sibuk, coba lagi.' };
  try {
    var k = cariKaryawan_(data.id, data.pin);
    if (k.error) return { ok: false, pesan: k.error };
    var cfg = bacaPengaturan_();
    var resLok = resolusiLokasiKaryawan_(k.lokasiKode, cfg, bacaPetaLokasi_());
    if (resLok.error) return { ok: false, pesan: resLok.error };
    data.lat = parseFloat(data.lat); data.lng = parseFloat(data.lng); data.akurasi = parseFloat(data.akurasi) || 0;
    var errKeamanan = verifikasiBuktiApk_(data, k.id, cfg);
    if (errKeamanan) return { ok: false, pesan: errKeamanan };
    var salah = validasi_(data, cfg, riwayatHariIni_(k.id), resLok.daftar);
    if (salah) return { ok: false, pesan: salah };

    var tz = Session.getScriptTimeZone(), now = new Date();
    var menit = +Utilities.formatDate(now, tz, 'H') * 60 + +Utilities.formatDate(now, tz, 'm');
    var cocokLok = cariLokasiTerdekat_(data.lat, data.lng, resLok.daftar);
    var st = hitungStatus_(data.jenis, menit, pengaturanJamLokasi_(cfg, cocokLok.lokasi));
    var jarak = Math.round(cocokLok.jarak);
    var namaLokasi = cocokLok.lokasi.nama || cfg.nama_kantor || '';

    var urlFoto = '';
    if (data.foto) {
      var m = String(data.foto).match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
      if (!m) return { ok: false, pesan: 'Format foto tidak valid.' };
      if (m[2].length > 2500000) return { ok: false, pesan: 'Foto terlalu besar.' };
      var bytes = Utilities.base64Decode(m[2]);
      if (!validasiMagicBytesFoto_(bytes, m[1])) return { ok: false, pesan: 'Isi file foto tidak valid.' };
      var nama = Utilities.formatDate(now, tz, 'yyyyMMdd-HHmmss') + '_' + k.id + '_' + data.jenis + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
      var blob = Utilities.newBlob(bytes, 'image/' + m[1], nama);
      var folder = DriveApp.getFolderById(cfg.folder_foto_id);
      urlFoto = folder.createFile(blob).getUrl();
    }

    SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PRESENSI).appendRow([
      now, Utilities.formatDate(now, tz, 'yyyy-MM-dd'), "'" + String(k.id).trim(), k.nama, data.jenis, st.status, st.telat,
      jarak, Math.round(data.akurasi), data.lat, data.lng, urlFoto, String(data.perangkat || '').slice(0, 120), namaLokasi
    ]);
    SpreadsheetApp.flush();
    return { ok: true, nama: k.nama, jenis: data.jenis, status: st.status, telat: st.telat, jarak: jarak, lokasi: namaLokasi, jam: Utilities.formatDate(now, tz, 'HH:mm') };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Ubah PIN mandiri oleh karyawan.
 * data: { id, pinLama, pinBaru, pinBaruKonfirmasi }
 */
function gantiPin(data) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, pesan: 'Server sibuk, coba lagi.' };
  try {
    var idBersih = String(data.id || '').trim().toUpperCase();
    var pinLama = String(data.pinLama || '').trim();
    var pinBaru = String(data.pinBaru || '').trim();
    var konfirmasi = String(data.pinBaruKonfirmasi || '').trim();

    if (!idBersih || !pinLama) return { ok: false, pesan: 'PIN lama harus diisi.' };
    if (!pinBaru || pinBaru.length < 4) return { ok: false, pesan: 'PIN baru minimal 4 angka.' };
    if (!/^\d+$/.test(pinBaru)) return { ok: false, pesan: 'PIN hanya boleh berisi angka.' };
    if (pinBaru !== konfirmasi) return { ok: false, pesan: 'Konfirmasi PIN baru tidak cocok.' };
    if (pinBaru === pinLama) return { ok: false, pesan: 'PIN baru tidak boleh sama dengan PIN lama.' };

    var cache = CacheService.getScriptCache();
    var kunciGagal = 'brute_' + idBersih;
    var jumlahGagal = Number(cache.get(kunciGagal) || 0);
    if (jumlahGagal >= 5) {
      return { ok: false, pesan: 'Terlalu banyak percobaan salah. Coba lagi dalam 15 menit.' };
    }

    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KARYAWAN);
    var v = sh.getDataRange().getDisplayValues();

    for (var i = 1; i < v.length; i++) {
      if (samaId_(v[i][0], idBersih)) {
        if (String(v[i][4]).toLowerCase() === 'tidak') {
          return { ok: false, pesan: 'Akun nonaktif. Hubungi admin.' };
        }
        if (String(v[i][3]).trim() !== pinLama) {
          cache.put(kunciGagal, String(jumlahGagal + 1), 900);
          return { ok: false, pesan: 'PIN saat ini salah.' };
        }
        if (jumlahGagal > 0) cache.remove(kunciGagal);
        // Perbarui PIN di kolom D (kolom ke-4) dan kunci format teks agar angka 0 di depan tetap aman
        sh.getRange(i + 1, 4).setValue(pinBaru).setNumberFormat('@');
        return { ok: true, pesan: 'PIN berhasil diubah!' };
      }
    }
    return { ok: false, pesan: 'ID karyawan tidak ditemukan.' };
  } finally {
    lock.releaseLock();
  }
}

// ===================== API untuk admin.html =====================
function cekAdmin_(kunci) {
  var cache = CacheService.getScriptCache();
  var gagal = Number(cache.get('brute_admin') || 0);
  if (gagal >= 5) {
    throw new Error('Terlalu banyak percobaan salah kunci admin. Coba lagi dalam 15 menit.');
  }
  var cfg = bacaPengaturan_();
  var kunciMaster = String(cfg.kunci_admin || '').trim();
  if (!kunciMaster || kunciMaster === 'ganti-kunci-ini') {
    throw new Error('Keamanan: Harap ganti kunci_admin di sheet Pengaturan sebelum menggunakan panel admin.');
  }
  if (!kunci || String(kunci).trim() !== kunciMaster) {
    cache.put('brute_admin', String(gagal + 1), 900);
    throw new Error('Kunci admin salah.');
  }
  if (gagal > 0) cache.remove('brute_admin');
  return cfg;
}

/** mode: 'hari' (tanggal yyyy-MM-dd) atau 'bulan' (yyyy-MM). */
function rekap(kunci, mode, nilai) {
  cekAdmin_(kunci);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cfg = bacaPengaturan_();
  var petaLokasi = bacaPetaLokasi_();
  var kar = ss.getSheetByName(SHEET_KARYAWAN).getDataRange().getDisplayValues().slice(1)
    .filter(function (r) { return r[0] && String(r[4]).toLowerCase() !== 'tidak'; })
    .map(function (r) {
      var res = resolusiLokasiKaryawan_(r[5], cfg, petaLokasi);
      var namaLok = res.daftar.length ? res.daftar.map(function (x) { return x.nama; }).join(' / ') : (String(r[5] || '').trim() || cfg.nama_kantor || '-');
      return { id: r[0], nama: r[1], jabatan: r[2], lokasi: namaLok };
    });
  var sh = ss.getSheetByName(SHEET_PRESENSI);
  var baris = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, KOLOM_PRESENSI.length).getDisplayValues() : [];
  var cocok = baris.filter(function (r) { return mode === 'bulan' ? r[1].slice(0, 7) === nilai : r[1] === nilai; });
  return olahRekap_(kar, cocok, mode);
}

/** Bagian murni dari rekap (bisa diuji di Node). */
function olahRekap_(karyawan, baris, mode) {
  if (mode === 'hari') {
    return {
      mode: 'hari',
      baris: karyawan.map(function (k) {
        var m = baris.filter(function (r) { return samaId_(r[2], k.id) && r[4] === 'Masuk'; })[0];
        var p = baris.filter(function (r) { return samaId_(r[2], k.id) && r[4] === 'Pulang'; })[0];
        return {
          id: k.id, nama: k.nama, jabatan: k.jabatan,
          lokasi: (m && m[13]) || (p && p[13]) || k.lokasi || '-',
          masuk: m ? ekstrakJam_(m[0]) : '', pulang: p ? ekstrakJam_(p[0]) : '',
          status: m ? m[5] : 'Belum hadir', telat: m ? +m[6] : 0, jarak: m ? +m[7] : '', foto: m ? m[11] : '', fotoPulang: p ? p[11] : ''
        };
      })
    };
  }
  return {
    mode: 'bulan',
    baris: karyawan.map(function (k) {
      var milik = baris.filter(function (r) { return samaId_(r[2], k.id) && r[4] === 'Masuk'; });
      var hari = {};
      milik.forEach(function (r) { hari[r[1]] = r[5]; });
      var tgl = Object.keys(hari);
      return {
        id: k.id, nama: k.nama, jabatan: k.jabatan,
        lokasi: k.lokasi || (milik[0] && milik[0][13]) || '-',
        hadir: tgl.length,
        tepat: tgl.filter(function (t) { return hari[t] === 'Tepat Waktu'; }).length,
        telat: tgl.filter(function (t) { return hari[t] === 'Telat'; }).length,
        totalTelat: milik.reduce(function (s, r) { return s + (+r[6] || 0); }, 0),
        pulangCepat: baris.filter(function (r) { return samaId_(r[2], k.id) && r[5] === 'Pulang Cepat'; }).length
      };
    })
  };
}

/** Data mentah untuk ekspor CSV di admin. */
function dataMentah(kunci, mode, nilai) {
  cekAdmin_(kunci);
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PRESENSI);
  var v = sh.getDataRange().getDisplayValues();
  return [v[0]].concat(v.slice(1).filter(function (r) { return mode === 'bulan' ? r[1].slice(0, 7) === nilai : r[1] === nilai; }));
}

// Ekspor untuk pengujian di Node (diabaikan oleh Apps Script)
if (typeof module !== 'undefined') module.exports = { haversine_: haversine_, hitungStatus_: hitungStatus_, validasi_: validasi_, olahRekap_: olahRekap_, keMenit_: keMenit_, normId_: normId_, samaId_: samaId_ };
