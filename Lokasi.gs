/**
 * Manajemen multi-lokasi penempatan karyawan untuk Presensi GPS.
 */

var SHEET_LOKASI = 'Lokasi';
var KOLOM_LOKASI = ['Kode', 'Nama Lokasi', 'Latitude', 'Longitude', 'Radius (m)', 'Aktif', 'Jam Masuk', 'Toleransi (mnt)', 'Jam Pulang'];

/** Ubah input angka/koordinat (mendukung koma maupun titik) menjadi Number, atau fallback jika tidak valid. */
function parseAngka_(v, fallback) {
  var s = String(v == null ? '' : v).trim().replace(',', '.');
  if (!s) return fallback;
  var n = parseFloat(s);
  return isFinite(n) ? n : fallback;
}

/** Validasi ketat koordinat (1 titik/koma desimal, menolak angka ribuan multi-titik seperti -6.077.608...). */
function parseKoordinat_(v, minVal, maxVal, fallback) {
  var s = String(v == null ? '' : v).trim().replace(',', '.');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return fallback;
  var n = parseFloat(s);
  if (!isFinite(n) || n < minVal || n > maxVal) return fallback;
  return n;
}

/** Bentuk objek lokasi default dari sheet Pengaturan. */
function lokasiDefault_(cfg) {
  return {
    kode: 'PUSAT',
    nama: (cfg && cfg.nama_kantor) || 'Kantor Pusat',
    lat: parseKoordinat_(cfg && cfg.lat_kantor, -90, 90, 0),
    lng: parseKoordinat_(cfg && cfg.lng_kantor, -180, 180, 0),
    radius: parseAngka_(cfg && cfg.radius_meter, 100),
    jamMasuk: '',
    toleransi: '',
    jamPulang: ''
  };
}

/** Baca semua lokasi aktif dari sheet Lokasi dalam bentuk peta { KODE: {kode, nama, lat, lng, radius, ...} }. */
function bacaPetaLokasi_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOKASI);
  var peta = {};
  if (!sh || sh.getLastRow() < 2) return peta;
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) {
    var kode = String(r[0] || '').trim().toUpperCase();
    if (!kode) return;
    if (String(r[5] || '').trim().toLowerCase() === 'tidak') return;
    var nama = String(r[1] || '').trim() || kode;
    var latStr = String(r[2] || '').trim();
    var lngStr = String(r[3] || '').trim();
    if (!latStr && !lngStr) return;
    var lat = parseKoordinat_(latStr, -90, 90, NaN);
    var lng = parseKoordinat_(lngStr, -180, 180, NaN);
    if (!isFinite(lat) || !isFinite(lng)) {
      peta[kode] = { kode: kode, nama: nama, invalidKoordinat: true };
      return;
    }
    peta[kode] = {
      kode: kode,
      nama: nama,
      lat: lat,
      lng: lng,
      radius: parseAngka_(r[4], 100),
      jamMasuk: String(r[6] || '').trim(),
      toleransi: String(r[7] || '').trim(),
      jamPulang: String(r[8] || '').trim()
    };
  });
  return peta;
}

/**
 * Resolve daftar lokasi penempatan karyawan dari kolom Lokasi (bisa kosong, 1 kode, atau multi-kode dipisah koma).
 */
function resolusiLokasiKaryawan_(kodeStr, cfg, petaLokasi) {
  var daftarKode = String(kodeStr || '').split(',').map(function (s) {
    return s.trim().toUpperCase();
  }).filter(function (s) { return !!s; });

  if (daftarKode.length === 0) {
    return { daftar: [lokasiDefault_(cfg)], error: '' };
  }

  var daftar = [], sudah = {}, invalidList = [];
  daftarKode.forEach(function (kode) {
    if (sudah[kode]) return;
    var lok = (petaLokasi && petaLokasi[kode]) || (kode === 'PUSAT' ? lokasiDefault_(cfg) : null);
    if (lok && lok.invalidKoordinat) {
      sudah[kode] = true;
      invalidList.push(lok.kode);
      return;
    }
    if (lok) {
      sudah[kode] = true;
      daftar.push(lok);
    }
  });

  if (invalidList.length > 0) {
    return {
      daftar: [],
      error: 'Format koordinat lokasi ' + invalidList.join(', ') + ' tidak valid di sheet Lokasi. Gunakan format Teks biasa dengan 1 titik desimal (contoh: -6.077609).'
    };
  }
  if (daftar.length === 0) {
    return {
      daftar: [],
      error: 'Lokasi penempatan (' + kodeStr + ') tidak ditemukan atau nonaktif di sheet Lokasi. Hubungi admin.'
    };
  }
  return { daftar: daftar, error: '' };
}

/** Gabungkan jam masuk, toleransi, dan jam pulang milik lokasi klien (jika diisi) dengan default Pengaturan. */
function pengaturanJamLokasi_(cfg, lok) {
  var c = cfg || {}, l = lok || {};
  return {
    jam_masuk: l.jamMasuk || c.jam_masuk || '08:00',
    toleransi_menit: (l.toleransi !== undefined && l.toleransi !== '') ? l.toleransi : (c.toleransi_menit || '0'),
    jam_pulang: l.jamPulang || c.jam_pulang || '17:00'
  };
}

/** Cari lokasi terbaik dari daftarLokasi: prioritaskan yang masuk radius (jarak terkecil), jika tidak ada pilih terdekat. */
function cariLokasiTerdekat_(lat, lng, daftarLokasi) {
  var best = null;
  (daftarLokasi || []).forEach(function (lok) {
    var jarak = haversine_(lok.lat, lok.lng, lat, lng);
    var dalam = jarak <= lok.radius;
    if (!best) {
      best = { lokasi: lok, jarak: jarak, dalamRadius: dalam };
      return;
    }
    if (dalam && !best.dalamRadius) {
      best = { lokasi: lok, jarak: jarak, dalamRadius: true };
    } else if (dalam === best.dalamRadius && jarak < best.jarak) {
      best = { lokasi: lok, jarak: jarak, dalamRadius: dalam };
    }
  });
  return best;
}

/** Tambahkan kolom header di akhir sheet jika sel target masih kosong (aman untuk data yang sudah ada). */
function pastikanHeaderKolom_(sh, colIndex, namaHeader) {
  if (!sh) return;
  var cell = sh.getRange(1, colIndex);
  if (!String(cell.getValue() || '').trim()) {
    cell.setValue(namaHeader).setFontWeight('bold').setBackground('#0b1f3a').setFontColor('#ffffff');
  }
}

/** Siapkan sheet Lokasi dan pastikan kolom Lokasi ada di sheet Karyawan & Presensi tanpa menghapus data lama. */
function setupLokasi_(ss) {
  var l = ss.getSheetByName(SHEET_LOKASI);
  if (!l) {
    l = ss.insertSheet(SHEET_LOKASI);
  }
  if (l.getLastRow() === 0) {
    var cfg = bacaPengaturan_();
    l.appendRow(KOLOM_LOKASI);
    l.appendRow(['PUSAT', cfg.nama_kantor || 'Kantor Pusat', cfg.lat_kantor || '-6.917464', cfg.lng_kantor || '107.619123', cfg.radius_meter || '100', 'ya', '', '', '']);
    l.appendRow(['KLIEN-A', 'Contoh Klien A', '-6.917464', '107.619123', '150', 'tidak', '', '', '']);
    gayaHeader_(l, KOLOM_LOKASI.length);
    l.autoResizeColumns(1, KOLOM_LOKASI.length);
  }
  pastikanHeaderKolom_(l, 7, 'Jam Masuk');
  pastikanHeaderKolom_(l, 8, 'Toleransi (mnt)');
  pastikanHeaderKolom_(l, 9, 'Jam Pulang');
  l.getRange('C:E').setNumberFormat('@');
  l.getRange('G:I').setNumberFormat('@');
  var shKar = ss.getSheetByName(SHEET_KARYAWAN);
  pastikanHeaderKolom_(shKar, 6, 'Lokasi');
  if (shKar) shKar.getRange('A:A').setNumberFormat('@');
  var shPre = ss.getSheetByName(SHEET_PRESENSI);
  pastikanHeaderKolom_(shPre, 14, 'Lokasi');
  if (shPre) shPre.getRange('C:C').setNumberFormat('@');
}

/** Jalankan sekali untuk sheet yang sudah ada agar siap memakai fitur multi-lokasi klien. */
function setupLokasi() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Buka skrip ini dari Google Sheet (Ekstensi → Apps Script).');
  setupLokasi_(ss);
  Logger.log('Setup Lokasi selesai. Isi daftar titik GPS klien di sheet Lokasi, lalu isi kolom Lokasi di sheet Karyawan.');
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseAngka_: parseAngka_,
    parseKoordinat_: parseKoordinat_,
    lokasiDefault_: lokasiDefault_,
    resolusiLokasiKaryawan_: resolusiLokasiKaryawan_,
    cariLokasiTerdekat_: cariLokasiTerdekat_,
    pengaturanJamLokasi_: pengaturanJamLokasi_
  };
}
