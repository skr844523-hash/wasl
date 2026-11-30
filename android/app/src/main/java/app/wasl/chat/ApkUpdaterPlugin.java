package app.wasl.chat;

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
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Downloads a new APK from the project's GitHub releases and hands it to the Android installer. */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
  private static final String ALLOWED_PREFIX = "https://github.com/skr844523-hash/wasl/releases/";

  private File apkFile() {
    File dir = new File(getContext().getCacheDir(), "updates");
    if (!dir.exists()) dir.mkdirs();
    return new File(dir, "WASL.apk");
  }

  @PluginMethod
  public void canInstall(PluginCall call) {
    JSObject ret = new JSObject();
    boolean ok = Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    ret.put("allowed", ok);
    call.resolve(ret);
  }

  @PluginMethod
  public void openNotificationSettings(PluginCall call) {
    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
    i.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    getContext().startActivity(i);
    call.resolve();
  }

  @PluginMethod
  public void notificationsEnabled(PluginCall call) {
    JSObject ret = new JSObject();
    ret.put("enabled", androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
    call.resolve(ret);
  }

  @PluginMethod
  public void openInstallSettings(PluginCall call) {
    Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    getContext().startActivity(i);
    call.resolve();
  }

  @PluginMethod
  public void download(final PluginCall call) {
    final String url = call.getString("url", "");
    if (url == null || !url.startsWith(ALLOWED_PREFIX)) {
      call.reject("URL_NOT_ALLOWED");
      return;
    }
    new Thread(() -> {
      try {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        int status = c.getResponseCode();
        if (status != 200) { call.reject("HTTP_" + status); return; }
        long total = c.getContentLengthLong();
        File out = apkFile();
        long done = 0;
        int lastPct = -1;
        try (InputStream in = c.getInputStream(); FileOutputStream fos = new FileOutputStream(out)) {
          byte[] buf = new byte[64 * 1024];
          int n;
          while ((n = in.read(buf)) > 0) {
            fos.write(buf, 0, n);
            done += n;
            if (total > 0) {
              int pct = (int) (done * 100 / total);
              if (pct != lastPct) {
                lastPct = pct;
                JSObject p = new JSObject();
                p.put("percent", pct);
                notifyListeners("progress", p);
              }
            }
          }
        }
        if (total > 0 && done != total) { call.reject("INCOMPLETE"); return; }
        JSObject ret = new JSObject();
        ret.put("size", done);
        call.resolve(ret);
      } catch (Exception e) {
        call.reject("DOWNLOAD_FAILED: " + e.getMessage());
      }
    }).start();
  }

  @PluginMethod
  public void install(PluginCall call) {
    try {
      File f = apkFile();
      if (!f.exists()) { call.reject("NO_FILE"); return; }
      Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
      Intent i = new Intent(Intent.ACTION_VIEW);
      i.setDataAndType(uri, "application/vnd.android.package-archive");
      i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(i);
      call.resolve();
    } catch (Exception e) {
      call.reject("INSTALL_FAILED: " + e.getMessage());
    }
  }
}
