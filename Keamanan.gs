/**
 * Keamanan server & verifikasi integritas APK Android (HMAC-SHA256, anti-replay, magic bytes).
 */

var APK_HMAC_SECRET_DEFAULT = 'BRK-GPS-2807-9f4c2a8e7b1d6053c9a4e1f8b2d7063a';

function getApkSecret_() {
  try {
    var s = PropertiesService.getScriptProperties().getProperty('BARAK_APK_SECRET');
    if (s && String(s).trim()) return String(s).trim();
  } catch (e) {}
  return APK_HMAC_SECRET_DEFAULT;
}

function hmacSha256Hex_(secret, pesan) {
  var sig = Utilities.computeHmacSha256Signature(pesan, secret, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < sig.length; i++) {
    var b = sig[i] < 0 ? sig[i] + 256 : sig[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function samaKonstan_(a, b) {
  var s1 = String(a || ''), s2 = String(b || '');
  if (!s1 || s1.length !== s2.length) return false;
  var diff = 0;
  for (var i = 0; i < s1.length; i++) diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  return diff === 0;
}

/** Verifikasi bukti lokasi native APK (anti Fake GPS, anti Root, anti replay, & toggle wajib_apk). */
function verifikasiBuktiApk_(data, idKaryawan, cfg, opsi) {
  var sec = data && data.sec;
  if (sec && sec.isRooted) return 'Akses ditolak: Perangkat terdeteksi Root / dimodifikasi.';
  if (sec && sec.isMock) return 'Akses ditolak: Terdeteksi penggunaan Fake GPS / Mock Location.';

  var wajibApk = String((cfg && cfg.wajib_apk) || 'ya').trim().toLowerCase() !== 'tidak';
  if (!wajibApk && (!sec || !sec.sig)) return '';

  if (!sec || !sec.sig || !sec.ts || !sec.nonce || sec.sumber !== 'APK_NATIVE_V12') {
    return 'Absensi wajib menggunakan aplikasi Android resmi Presensi PT. BARAK (v1.2).';
  }

  var nowMs = (opsi && typeof opsi.nowMs === 'number') ? opsi.nowMs : Date.now();
  if (Math.abs(nowMs - Number(sec.ts)) > 120000) {
    return 'Data lokasi kedaluwarsa. Klik Perbarui lokasi lalu coba lagi.';
  }

  if (Math.abs(parseFloat(sec.latStr) - data.lat) > 0.00001 || Math.abs(parseFloat(sec.lngStr) - data.lng) > 0.00001) {
    return 'Data lokasi tidak cocok dengan tanda tangan perangkat.';
  }

  var payload = normId_(idKaryawan) + '|' + sec.latStr + '|' + sec.lngStr + '|' + sec.accStr + '|' + sec.ts + '|' + sec.nonce + '|CLEAN';
  var secret = (opsi && opsi.secret) ? opsi.secret : getApkSecret_();
  var expected = (opsi && typeof opsi.hmacFn === 'function')
    ? opsi.hmacFn(secret, payload)
    : hmacSha256Hex_(secret, payload);

  if (!samaKonstan_(expected, String(sec.sig).toLowerCase())) {
    return 'Verifikasi keamanan aplikasi gagal. Pastikan memakai APK resmi terbaru.';
  }

  var nonceKey = 'nonce_' + String(sec.nonce);
  if (opsi && typeof opsi.cekNonceFn === 'function') {
    if (opsi.cekNonceFn(nonceKey)) return 'Bukti lokasi sudah terpakai. Klik Perbarui lokasi lalu coba lagi.';
  } else {
    var cache = CacheService.getScriptCache();
    if (cache.get(nonceKey)) return 'Bukti lokasi sudah terpakai. Klik Perbarui lokasi lalu coba lagi.';
    cache.put(nonceKey, '1', 180);
  }
  return '';
}

/** Validasi magic bytes file gambar agar file non-gambar yang disamarkan ditolak. */
function validasiMagicBytesFoto_(bytes, tipe) {
  if (!bytes || bytes.length < 3) return false;
  var u = function (idx) { return bytes[idx] & 0xFF; };
  if (tipe === 'jpeg') return u(0) === 0xFF && u(1) === 0xD8 && u(2) === 0xFF;
  if (tipe === 'png') {
    return bytes.length >= 8 && u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4E && u(3) === 0x47 &&
      u(4) === 0x0D && u(5) === 0x0A && u(6) === 0x1A && u(7) === 0x0A;
  }
  if (tipe === 'webp') {
    return bytes.length >= 12 && u(0) === 0x52 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x46 &&
      u(8) === 0x57 && u(9) === 0x45 && u(10) === 0x42 && u(11) === 0x50;
  }
  return false;
}

/** Jalankan sekali di Apps Script untuk menambahkan pengaturan wajib_apk=ya dan BARAK_APK_SECRET. */
function setupKeamanan() {
  var cfg = bacaPengaturan_();
  if (!cfg.wajib_apk) simpanPengaturan_('wajib_apk', 'ya');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('BARAK_APK_SECRET')) props.setProperty('BARAK_APK_SECRET', APK_HMAC_SECRET_DEFAULT);
  Logger.log('Setup keamanan selesai. wajib_apk = ' + (cfg.wajib_apk || 'ya'));
}

if (typeof module !== 'undefined') {
  module.exports = {
    samaKonstan_: samaKonstan_,
    verifikasiBuktiApk_: verifikasiBuktiApk_,
    validasiMagicBytesFoto_: validasiMagicBytesFoto_,
    APK_HMAC_SECRET_DEFAULT: APK_HMAC_SECRET_DEFAULT
  };
}
