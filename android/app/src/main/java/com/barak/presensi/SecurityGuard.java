package com.barak.presensi;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.ExifInterface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

public class SecurityGuard {
    private static final String[] ROOT_PATHS = {
        "/system/app/Superuser.apk", "/sbin/su", "/system/bin/su", "/system/xbin/su",
        "/data/local/xbin/su", "/data/local/bin/su", "/system/sd/xbin/su",
        "/system/bin/failsafe/su", "/data/local/su", "/su/bin/su",
        "/sbin/.magisk", "/data/adb/magisk"
    };
    private static final String[] ROOT_PACKAGES = {
        "com.topjohnwu.magisk", "eu.chainfire.supersu", "com.koushikdutta.superuser",
        "de.robv.android.xposed.installer", "org.lsposed.manager", "io.github.lsposed.manager"
    };
    private static final String[] MOCK_PACKAGES = {
        "com.lexa.fakegps", "com.incorporateapps.fakegps.fre", "com.fakegps.mock",
        "com.blogspot.newapphorizons.fakegps", "com.gsmartstudio.fakegps", "com.evezzon.fakegps",
        "com.rosteam.gpsemulator", "com.incorporateapps.fakegps_route", "com.lkr.fakelocation",
        "com.lerist.fakelocation", "org.hola.gpslocation", "com.theappninjas.fakegpsjoystick"
    };

    public interface CameraLauncher {
        void launchRealtimeCamera();
    }

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private LocationManager locationManager;
    private CameraLauncher cameraLauncher;
    private volatile Location lastValidLocation;
    private volatile long lastLocationWallMs = 0L;
    private volatile boolean mockLocationDetected = false;
    private volatile String photoStatus = "IDLE";
    private volatile String photoDataUrl = "";
    private volatile String photoError = "";

    private final LocationListener listener = new LocationListener() {
        @Override
        public void onLocationChanged(Location loc) {
            if (loc == null) return;
            if (isLocationMock(loc)) {
                mockLocationDetected = true;
                lastValidLocation = null;
                return;
            }
            mockLocationDetected = false;
            lastValidLocation = loc;
            lastLocationWallMs = System.currentTimeMillis();
        }
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
    };

    public SecurityGuard(Context context) {
        this.context = context.getApplicationContext();
        this.locationManager = (LocationManager) this.context.getSystemService(Context.LOCATION_SERVICE);
    }

    public void startLocationUpdates() {
        mainHandler.post(this::registerListenersOnMain);
    }

    public void stopLocationUpdates() {
        mainHandler.post(() -> {
            if (locationManager != null) {
                try { locationManager.removeUpdates(listener); } catch (Exception ignored) {}
            }
        });
    }

    private void registerListenersOnMain() {
        if (locationManager == null || !hasLocationPermission()) return;
        try {
            locationManager.removeUpdates(listener);
            checkLastKnown(LocationManager.GPS_PROVIDER);
            checkLastKnown(LocationManager.NETWORK_PROVIDER);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, listener, Looper.getMainLooper());
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 2000L, 0f, listener, Looper.getMainLooper());
            }
        } catch (SecurityException | IllegalArgumentException ignored) {}
    }

    private void checkLastKnown(String provider) {
        if (locationManager == null || !hasLocationPermission()) return;
        try {
            Location loc = locationManager.getLastKnownLocation(provider);
            if (loc == null) return;
            if (isLocationMock(loc)) {
                mockLocationDetected = true;
                lastValidLocation = null;
                return;
            }
            long ageMs = System.currentTimeMillis() - loc.getTime();
            if (ageMs >= 0 && ageMs <= 45000L && (lastValidLocation == null || loc.getTime() > lastValidLocation.getTime())) {
                lastValidLocation = loc;
                lastLocationWallMs = System.currentTimeMillis();
            }
        } catch (SecurityException | IllegalArgumentException ignored) {}
    }

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private static boolean isLocationMock(Location loc) {
        if (loc == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return loc.isMock();
        return loc.isFromMockProvider();
    }

    private boolean isPackageInstalled(String pkg) {
        try {
            context.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean detectRoot() {
        if (Build.TAGS != null && Build.TAGS.contains("test-keys")) return true;
        for (String path : ROOT_PATHS) {
            try { if (new File(path).exists()) return true; } catch (Exception ignored) {}
        }
        for (String pkg : ROOT_PACKAGES) {
            if (isPackageInstalled(pkg)) return true;
        }
        Process proc = null;
        try {
            proc = Runtime.getRuntime().exec(new String[]{"/system/xbin/which", "su"});
            try (BufferedReader in = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                if (in.readLine() != null) return true;
            }
        } catch (Exception ignored) {
        } finally {
            if (proc != null) proc.destroy();
        }
        return false;
    }

    private boolean detectMockApp() {
        for (String pkg : MOCK_PACKAGES) {
            if (isPackageInstalled(pkg)) return true;
        }
        return false;
    }

    private static String normId(String id) {
        String s = id == null ? "" : id.trim().toUpperCase(Locale.US);
        return s.matches("^\\d+$") ? s.replaceFirst("^0+(?=\\d)", "") : s;
    }

    private static String hmacSha256Hex(String secret, String message) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] raw = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(raw.length * 2);
        for (byte b : raw) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private static String jsonErr(String code, String pesan, boolean rooted, boolean mock) {
        try {
            return new JSONObject().put("ok", false).put("code", code).put("pesan", pesan)
                .put("isRooted", rooted).put("isMock", mock).toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"code\":\"" + code + "\",\"pesan\":\"" + pesan + "\"}";
        }
    }

    @JavascriptInterface
    public String checkDeviceSecurity() {
        boolean rooted = detectRoot();
        boolean mockApp = detectMockApp();
        boolean mockLoc = mockLocationDetected;
        String pesan = rooted ? "Akses ditolak: Perangkat terdeteksi Root / dimodifikasi."
            : (mockApp || mockLoc) ? "Akses ditolak: Terdeteksi aplikasi Fake GPS / Mock Location." : "";
        try {
            return new JSONObject().put("ok", !rooted && !mockApp && !mockLoc)
                .put("isRooted", rooted).put("isMockApp", mockApp).put("isMockLoc", mockLoc)
                .put("pesan", pesan).toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"pesan\":\"Gagal memeriksa keamanan perangkat.\"}";
        }
    }

    @JavascriptInterface
    public String refreshLocation() {
        startLocationUpdates();
        return "ok";
    }

    @JavascriptInterface
    public String getSignedLocation(String employeeId) {
        if (detectRoot()) return jsonErr("ROOT_DETECTED", "Akses ditolak: Perangkat terdeteksi Root / dimodifikasi.", true, false);
        if (detectMockApp() || mockLocationDetected) {
            return jsonErr("FAKE_GPS_DETECTED", "Akses ditolak: Terdeteksi penggunaan Fake GPS / Mock Location.", false, true);
        }
        if (!hasLocationPermission()) {
            return jsonErr("NO_PERMISSION", "Izin lokasi belum aktif. Izinkan Lokasi di Pengaturan Android.", false, false);
        }
        Location loc = lastValidLocation;
        if (loc == null || (System.currentTimeMillis() - lastLocationWallMs) > 60000L) {
            refreshLocation();
            return jsonErr("WAITING_GPS", "Mencari sinyal GPS asli…", false, false);
        }
        if (isLocationMock(loc)) {
            mockLocationDetected = true;
            lastValidLocation = null;
            return jsonErr("FAKE_GPS_DETECTED", "Akses ditolak: Terdeteksi penggunaan Fake GPS / Mock Location.", false, true);
        }
        try {
            String latStr = String.format(Locale.US, "%.7f", loc.getLatitude());
            String lngStr = String.format(Locale.US, "%.7f", loc.getLongitude());
            String accStr = String.format(Locale.US, "%.1f", loc.getAccuracy());
            long ts = System.currentTimeMillis();
            String nonce = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            String payload = normId(employeeId) + "|" + latStr + "|" + lngStr + "|" + accStr + "|" + ts + "|" + nonce + "|CLEAN";
            String sig = hmacSha256Hex(BuildConfig.APK_HMAC_SECRET, payload);
            return new JSONObject().put("ok", true)
                .put("lat", loc.getLatitude()).put("lng", loc.getLongitude()).put("akurasi", loc.getAccuracy())
                .put("latStr", latStr).put("lngStr", lngStr).put("accStr", accStr)
                .put("ts", ts).put("nonce", nonce).put("sig", sig)
                .put("isRooted", false).put("isMock", false).put("sumber", "APK_NATIVE_V12").toString();
        } catch (Exception e) {
            return jsonErr("SIGN_ERROR", "Gagal memvalidasi tanda tangan perangkat.", false, false);
        }
    }

    public void setCameraLauncher(CameraLauncher launcher) {
        this.cameraLauncher = launcher;
    }

    public void onCameraCancelled() {
        photoDataUrl = "";
        photoError = "";
        photoStatus = "CANCELLED";
    }

    public void onCameraError(String pesan) {
        photoDataUrl = "";
        photoError = pesan == null ? "Gagal membuka kamera." : pesan;
        photoStatus = "ERROR";
    }

    public void onCameraFileReady(File photoFile) {
        Bitmap decoded = null, rotated = null, scaled = null;
        try {
            String path = photoFile.getAbsolutePath();
            int angle = 0;
            try {
                ExifInterface exif = new ExifInterface(path);
                int ori = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                if (ori == ExifInterface.ORIENTATION_ROTATE_90) angle = 90;
                else if (ori == ExifInterface.ORIENTATION_ROTATE_180) angle = 180;
                else if (ori == ExifInterface.ORIENTATION_ROTATE_270) angle = 270;
            } catch (Exception ignored) {}

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(path, opts);
            int sample = 1;
            while ((opts.outWidth / sample) > 960 || (opts.outHeight / sample) > 960) sample *= 2;
            opts.inJustDecodeBounds = false;
            opts.inSampleSize = sample;
            decoded = BitmapFactory.decodeFile(path, opts);
            if (decoded == null) {
                onCameraError("Gagal membaca foto kamera.");
                return;
            }
            if (angle != 0) {
                Matrix m = new Matrix();
                m.postRotate(angle);
                rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), m, true);
            } else {
                rotated = decoded;
            }
            int w = rotated.getWidth(), h = rotated.getHeight();
            int targetW = Math.min(480, w);
            int targetH = Math.max(1, Math.round(targetW * ((float) h / (float) w)));
            scaled = (w > targetW) ? Bitmap.createScaledBitmap(rotated, targetW, targetH, true) : rotated;

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, 78, out);
            photoDataUrl = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            photoError = "";
            photoStatus = "READY";
        } catch (Exception e) {
            onCameraError("Gagal memproses foto kamera.");
        } finally {
            if (scaled != null && scaled != rotated) scaled.recycle();
            if (rotated != null && rotated != decoded) rotated.recycle();
            if (decoded != null && !decoded.isRecycled()) decoded.recycle();
            try { if (photoFile != null && photoFile.exists()) photoFile.delete(); } catch (Exception ignored) {}
        }
    }

    @JavascriptInterface
    public String openRealtimeCamera() {
        if (detectRoot()) return jsonErr("ROOT_DETECTED", "Akses ditolak: Perangkat terdeteksi Root / dimodifikasi.", true, false);
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            return jsonErr("NO_CAMERA_PERMISSION", "Izin kamera belum aktif. Izinkan Kamera di Pengaturan Android.", false, false);
        }
        photoStatus = "CAPTURING";
        photoDataUrl = "";
        photoError = "";
        mainHandler.post(() -> {
            if (cameraLauncher != null) cameraLauncher.launchRealtimeCamera();
            else onCameraError("Kamera perangkat tidak tersedia.");
        });
        return "{\"ok\":true,\"status\":\"CAPTURING\"}";
    }

    @JavascriptInterface
    public String pollCapturedPhoto() {
        String st = photoStatus;
        String url = "READY".equals(st) ? photoDataUrl : "";
        String msg = "ERROR".equals(st) ? photoError : "";
        if ("READY".equals(st) || "CANCELLED".equals(st) || "ERROR".equals(st)) {
            photoStatus = "IDLE";
            photoDataUrl = "";
            photoError = "";
        }
        try {
            return new JSONObject().put("status", st).put("dataUrl", url).put("pesan", msg).toString();
        } catch (Exception e) {
            return "{\"status\":\"ERROR\",\"dataUrl\":\"\",\"pesan\":\"Gagal mengambil hasil foto.\"}";
        }
    }
}
