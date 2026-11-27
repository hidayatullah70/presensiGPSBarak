/**
 * Rekap presensi pribadi per karyawan (kalender bulanan & total bulanan) dari sheet Presensi.
 */

/** Ambil format HH:mm dari nilai kolom Waktu (mendukung format yyyy-MM-dd HH:mm:ss maupun d/M/yyyy H.mm.ss). */
function ekstrakJam_(waktuStr) {
  var s = String(waktuStr || '').trim();
  var m = s.match(/(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/);
  if (m) return (m[1].length < 2 ? '0' + m[1] : m[1]) + ':' + m[2];
  return s.length >= 16 ? s.slice(11, 16) : s;
}

/** Olah baris sheet Presensi untuk 1 karyawan pada bulan yyyy-MM tertentu (pure, bisa diuji di Node). */
function olahRekapKaryawan_(id, baris, bulan) {
  var idBersih = String(id || '').trim().toUpperCase();
  var bln = String(bulan || '').trim();
  var harian = {};

  (baris || []).forEach(function (r) {
    var tgl = String(r[1] || '').trim();
    var rId = String(r[2] || '').trim().toUpperCase();
    if (!tgl || rId !== idBersih || tgl.slice(0, 7) !== bln) return;

    var jenis = String(r[4] || '').trim();
    if (!harian[tgl]) {
      harian[tgl] = { masuk: '', pulang: '', statusMasuk: '', statusPulang: '', telat: 0, lokasi: '' };
    }
    var item = harian[tgl];
    var jam = ekstrakJam_(r[0]);
    if (jenis === 'Masuk' && !item.masuk) {
      item.masuk = jam;
      item.statusMasuk = String(r[5] || '').trim();
      item.telat = +r[6] || 0;
      if (r[13]) item.lokasi = String(r[13]).trim();
    } else if (jenis === 'Pulang' && !item.pulang) {
      item.pulang = jam;
      item.statusPulang = String(r[5] || '').trim();
      if (!item.lokasi && r[13]) item.lokasi = String(r[13]).trim();
    }
  });

  var tgls = Object.keys(harian);
  var total = { hariMasuk: 0, hariPulang: 0, lengkap: 0, tepat: 0, telat: 0 };
  tgls.forEach(function (t) {
    var d = harian[t];
    if (d.masuk) {
      total.hariMasuk++;
      if (d.statusMasuk === 'Tepat Waktu') total.tepat++;
      else if (d.statusMasuk === 'Telat') total.telat++;
    }
    if (d.pulang) total.hariPulang++;
    if (d.masuk && d.pulang) total.lengkap++;
  });

  return { ok: true, bulan: bln, harian: harian, total: total };
}

/** API untuk index.html: ambil rekap presensi bulanan milik karyawan yang login (tervalidasi ID + PIN). */
function rekapKaryawan(id, pin, bulan) {
  var k = cariKaryawan_(id, pin);
  if (k.error) return { ok: false, pesan: k.error };

  var bln = String(bulan || '').trim();
  if (!/^\d{4}-\d{2}$/.test(bln)) {
    bln = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  }

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PRESENSI);
  var lastRow = sh ? sh.getLastRow() : 0;
  var baris = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, KOLOM_PRESENSI.length).getDisplayValues() : [];
  var hasil = olahRekapKaryawan_(k.id, baris, bln);
  hasil.id = k.id;
  hasil.nama = k.nama;
  hasil.jabatan = k.jabatan;
  return hasil;
}

if (typeof module !== 'undefined') {
  module.exports = { ekstrakJam_: ekstrakJam_, olahRekapKaryawan_: olahRekapKaryawan_ };
}
