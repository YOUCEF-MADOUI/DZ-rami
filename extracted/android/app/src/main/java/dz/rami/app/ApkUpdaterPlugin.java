package dz.rami.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Mise à jour obligatoire hors Google Play.
 *
 *  - download({url, sha256}) : télécharge l'APK (HTTPS uniquement, redirections
 *    GitHub suivies) dans cacheDir/update.apk, publie la progression, vérifie le
 *    SHA-256. Fichier faux : supprimé, réponse "corrupt".
 *  - canInstall / openInstallSettings : autorisation « installer des applis ».
 *  - install() : ouvre l'installateur Android via le FileProvider de l'app.
 *    Android refuse toute mise à jour qui n'est pas signée avec la même clé.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final String FILE_NAME = "update.apk";
    private static final int MAX_REDIRECTS = 5;

    private File apkFile() {
        return new File(getContext().getCacheDir(), FILE_NAME);
    }

    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url", "");
        final String expected = call.getString("sha256", "").toLowerCase();
        if (!url.startsWith("https://") || !expected.matches("[0-9a-f]{64}")) {
            call.reject("Paramètres de mise à jour invalides.");
            return;
        }
        new Thread(() -> {
            File target = apkFile();
            try {
                // Already downloaded and verified: no second download.
                if (target.exists() && expected.equals(sha256Of(target))) {
                    notifyProgress(100);
                    resolveOk(call);
                    return;
                }
                File partial = new File(getContext().getCacheDir(), FILE_NAME + ".part");
                String actual = fetch(url, partial);
                if (!expected.equals(actual)) {
                    //noinspection ResultOfMethodCallIgnored
                    partial.delete();
                    resolveError(call, "corrupt");
                    return;
                }
                //noinspection ResultOfMethodCallIgnored
                target.delete();
                if (!partial.renameTo(target)) {
                    resolveError(call, "network");
                    return;
                }
                resolveOk(call);
            } catch (Exception e) {
                resolveError(call, "network");
            }
        }).start();
    }

    /** Downloads to `out`, reporting progress; returns the file's SHA-256 (hex). */
    private String fetch(String address, File out) throws Exception {
        URL url = new URL(address);
        HttpURLConnection connection = null;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) throw new Exception("redirect without location");
                url = new URL(url, location);
                if (!"https".equals(url.getProtocol())) throw new Exception("insecure redirect");
                continue;
            }
            if (status != 200) throw new Exception("HTTP " + status);
            break;
        }
        if (connection == null) throw new Exception("no connection");
        long total = connection.getContentLengthLong();
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = connection.getInputStream(); OutputStream os = new FileOutputStream(out)) {
            byte[] buffer = new byte[64 * 1024];
            long done = 0;
            int lastPercent = -1;
            int read;
            while ((read = in.read(buffer)) != -1) {
                os.write(buffer, 0, read);
                digest.update(buffer, 0, read);
                done += read;
                if (total > 0) {
                    int percent = (int) (done * 100 / total);
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        notifyProgress(percent);
                    }
                }
            }
        } finally {
            connection.disconnect();
        }
        return hex(digest.digest());
    }

    private static String sha256Of(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) digest.update(buffer, 0, read);
        }
        return hex(digest.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private void notifyProgress(int percent) {
        JSObject data = new JSObject();
        data.put("percent", percent);
        notifyListeners("progress", data);
    }

    private void resolveOk(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    private void resolveError(PluginCall call, String reason) {
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("reason", reason);
        call.resolve(result);
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject result = new JSObject();
        result.put("value", allowed);
        call.resolve(result);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void install(PluginCall call) {
        File file = apkFile();
        if (!file.exists()) {
            call.reject("Aucune mise à jour téléchargée.");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
