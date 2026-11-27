/**
 * Manajemen multi-lokasi penempatan karyawan untuk Presensi GPS.
 */

var SHEET_LOKASI = 'Lokasi';
var KOLOM_LOKASI = ['Kode', 'Nama Lokasi', 'Latitude', 'Longitude', 'Radius (m)', 'Aktif'];

/** Ubah input angka/koordinat (mendukung koma maupun titik) menjadi Number, atau fallback jika tidak valid. */
function parseAngka_(v, fallback) {
  var s = String(v == null ? '' : v).trim().replace(',', '.');
  if (!s) return fallback;
  var n = parseFloat(s);
  return isFinite(n) ? n : fallback;
}

/** Bentuk objek lokasi default dari sheet Pengaturan. */
function lokasiDefault_(cfg) {
  return {
    kode: 'PUSAT',
    nama: (cfg && cfg.nama_kantor) || 'Kantor Pusat',
    lat: parseAngka_(cfg && cfg.lat_kantor, 0),
    lng: parseAngka_(cfg && cfg.lng_kantor, 0),
    radius: parseAngka_(cfg && cfg.radius_meter, 100)
  };
}

/** Baca semua lokasi aktif dari sheet Lokasi dalam bentuk peta { KODE: {kode, nama, lat, lng, radius} }. */
function bacaPetaLokasi_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOKASI);
  var peta = {};
  if (!sh || sh.getLastRow() < 2) return peta;
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) {
    var kode = String(r[0] || '').trim().toUpperCase();
    if (!kode) return;
    if (String(r[5] || '').trim().toLowerCase() === 'tidak') return;
    var lat = parseAngka_(r[2], NaN);
    var lng = parseAngka_(r[3], NaN);
    if (!isFinite(lat) || !isFinite(lng)) return;
    peta[kode] = {
      kode: kode,
      nama: String(r[1] || '').trim() || kode,
      lat: lat,
      lng: lng,
      radius: parseAngka_(r[4], 100)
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

  var daftar = [], sudah = {};
  daftarKode.forEach(function (kode) {
    if (sudah[kode]) return;
    var lok = (petaLokasi && petaLokasi[kode]) || (kode === 'PUSAT' ? lokasiDefault_(cfg) : null);
    if (lok) {
      sudah[kode] = true;
      daftar.push(lok);
    }
  });

  if (daftar.length === 0) {
    return {
      daftar: [],
      error: 'Lokasi penempatan (' + kodeStr + ') tidak ditemukan atau nonaktif di sheet Lokasi. Hubungi admin.'
    };
  }
  return { daftar: daftar, error: '' };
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
    l.appendRow(['PUSAT', cfg.nama_kantor || 'Kantor Pusat', cfg.lat_kantor || '-6.917464', cfg.lng_kantor || '107.619123', cfg.radius_meter || '100', 'ya']);
    l.appendRow(['KLIEN-A', 'Contoh Klien A', '-6.917464', '107.619123', '150', 'tidak']);
    l.getRange('C:E').setNumberFormat('@');
    gayaHeader_(l, KOLOM_LOKASI.length);
    l.autoResizeColumns(1, KOLOM_LOKASI.length);
  }
  pastikanHeaderKolom_(ss.getSheetByName(SHEET_KARYAWAN), 6, 'Lokasi');
  pastikanHeaderKolom_(ss.getSheetByName(SHEET_PRESENSI), 14, 'Lokasi');
}

/** Jalankan sekali untuk sheet yang sudah ada agar siap memakai fitur multi-lokasi klien. */
function setupLokasi() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Buka skrip ini dari Google Sheet (Ekstensi → Apps Script).');
  setupLokasi_(ss);
  tryAlert_('Setup Lokasi selesai. Isi daftar titik GPS klien di sheet Lokasi, lalu isi kolom Lokasi di sheet Karyawan.');
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseAngka_: parseAngka_,
    lokasiDefault_: lokasiDefault_,
    resolusiLokasiKaryawan_: resolusiLokasiKaryawan_,
    cariLokasiTerdekat_: cariLokasiTerdekat_
  };
}
