package io.github.cywc3.jjam;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 짬 나면 안드로이드 앱: 사이트(https://cywc3.github.io/jjam/)를 그대로 띄우고,
 * 웹에서 할 수 없는 것만 채워 줌 — 설치된 앱 목록, 앱 실행, 공유 받기, 파일 고르기, 위치 권한, 바깥 링크 열기.
 * 화면·기능은 전부 웹에 있어서 웹을 고치면 앱도 바로 바뀜.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://cywc3.github.io/jjam/";
    static final String SITE = "https://cywc3.github.io/jjam";
    static final int REQ_FILE = 1, REQ_GEO = 2;

    WebView web;
    SwipeRefreshLayout swipe;
    volatile boolean modalOpen; // 웹에서 창이 열려 있으면 당겨서 새로고침 막기
    ValueCallback<Uri[]> fileCb;
    GeolocationPermissions.Callback geoCb;
    String geoOrigin;
    volatile String pendingShare;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        swipe = new SwipeRefreshLayout(this);
        swipe.addView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        swipe.setColorSchemeColors(0xFFFF5A3C);
        // 화면 맨 위에서, 창이 열려 있지 않을 때만 당겨서 새로고침
        swipe.setOnChildScrollUpCallback((parent, child) -> modalOpen || web.getScrollY() > 0);
        swipe.setOnRefreshListener(() -> web.reload());
        setContentView(swipe);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " JjamApp/" + versionName());
        WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "JjamApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return openOutside(req.getUrl().toString());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                swipe.setRefreshing(false);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    Intent i = params.createIntent();
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                    startActivityForResult(i, REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCb = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    cb.invoke(origin, true, false);
                } else {
                    geoCb = cb;
                    geoOrigin = origin;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
                }
            }
        });

        readShare(getIntent());
        String auth = loginAuth(getIntent());
        if (auth != null) web.loadUrl(HOME + "#" + auth);
        else if (saved != null) web.restoreState(saved);
        else web.loadUrl(HOME);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String auth = loginAuth(intent);
        if (auth != null) {
            web.loadUrl(HOME + "#" + auth);
            return;
        }
        if (readShare(intent)) {
            web.evaluateJavascript("window.jjamTakeShared && window.jjamTakeShared()", null);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE && fileCb != null) {
            Uri[] r = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    r = new Uri[n];
                    for (int i = 0; i < n; i++) r[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    r = new Uri[]{data.getData()};
                }
            }
            fileCb.onReceiveValue(r);
            fileCb = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req == REQ_GEO && geoCb != null) {
            boolean ok = false;
            for (int r : res) ok |= r == PackageManager.PERMISSION_GRANTED;
            geoCb.invoke(geoOrigin, ok, false);
            geoCb = null;
        }
    }

    /** 사이트 밖 주소는 앱 안에서 열지 않고 크롬이나 해당 앱으로. 처리했으면 true */
    boolean openOutside(String url) {
        if (url.startsWith(SITE)) return false;
        try {
            if (url.startsWith("intent:")) {
                Intent i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.setComponent(null);
                i.setSelector(null);
                try {
                    startActivity(i);
                } catch (ActivityNotFoundException e) {
                    String fb = i.getStringExtra("browser_fallback_url");
                    if (fb != null) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fb)));
                }
                return true;
            }
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception e) {
            // 열 수 있는 앱이 없으면 그냥 무시
        }
        return true;
    }

    /** jjam://login?a=<access_token=...> 로 들어온 로그인 정보. 아니면 null */
    String loginAuth(Intent in) {
        if (in == null || !Intent.ACTION_VIEW.equals(in.getAction())) return null;
        Uri d = in.getData();
        if (d == null || !"jjam".equals(d.getScheme()) || !"login".equals(d.getHost())) return null;
        String a = d.getQueryParameter("a");
        in.setAction(Intent.ACTION_MAIN);
        return a != null && a.contains("access_token=") ? a : null;
    }

    /** 공유로 들어온 글·파일을 꺼내 웹이 가져갈 수 있게 보관. 받은 게 있으면 true */
    boolean readShare(Intent in) {
        if (in == null) return false;
        String a = in.getAction();
        if (!Intent.ACTION_SEND.equals(a) && !Intent.ACTION_SEND_MULTIPLE.equals(a)) return false;
        StringBuilder sb = new StringBuilder();
        String subj = in.getStringExtra(Intent.EXTRA_SUBJECT);
        CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (subj != null) sb.append(subj).append('\n');
        if (text != null) sb.append(text).append('\n');
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(a)) {
            Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else {
            ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        }
        for (Uri u : uris) {
            String t = readText(u);
            if (t != null) sb.append(t).append('\n');
        }
        String all = sb.toString().trim();
        // 같은 공유를 두 번 처리하지 않게 표시
        in.setAction(Intent.ACTION_MAIN);
        if (all.isEmpty()) return false;
        pendingShare = all;
        return true;
    }

    String readText(Uri u) {
        try (InputStream is = getContentResolver().openInputStream(u)) {
            if (is == null) return null;
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n, total = 0;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > 5 * 1024 * 1024) return null; // 너무 큰 파일은 건너뜀
                bo.write(buf, 0, n);
            }
            return new String(bo.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    void updState(String st, String v) {
        String js = "window.jjamUpd && window.jjamUpd(" + JSONObject.quote(st) + "," + JSONObject.quote(v == null ? "" : v) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    /** APK 를 받아 캐시에 두고 설치 화면 띄우기 (GitHub 는 다른 주소로 넘겨주므로 따라감) */
    void downloadAndInstall(String url) {
        File dir = new File(getCacheDir(), "upd");
        dir.mkdirs();
        File out = new File(dir, "jjam.apk");
        try {
            java.net.HttpURLConnection c = null;
            String u = url;
            for (int i = 0; i < 6; i++) {
                c = (java.net.HttpURLConnection) new java.net.URL(u).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null || !loc.startsWith("https://")) throw new Exception("이상한 주소로 넘어감");
                    u = loc;
                    continue;
                }
                if (code != 200) throw new Exception("HTTP " + code);
                break;
            }
            long len = c.getContentLengthLong(), got = 0;
            int lastPct = -1;
            try (InputStream in = c.getInputStream(); java.io.FileOutputStream fo = new java.io.FileOutputStream(out)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    fo.write(buf, 0, n);
                    got += n;
                    int pct = len > 0 ? (int) (got * 100 / len) : -1;
                    if (pct != lastPct && pct % 5 == 0) { lastPct = pct; updState("p", String.valueOf(pct)); }
                }
            }
            c.disconnect();
            if (got < 100000) throw new Exception("파일이 너무 작음");
            updState("ok", "");
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".files", out);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            runOnUiThread(() -> {
                try { startActivity(i); } catch (Exception e) { updState("err", "설치 화면을 열 수 없어요"); }
            });
        } catch (Exception e) {
            updState("err", String.valueOf(e.getMessage()));
        }
    }

    String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /** 웹(app.js)에서 window.JjamApp 으로 부르는 기능 */
    class Bridge {
        /** 홈 화면에 아이콘이 있는 앱 목록: [{pkg, name, game}] (기본 시스템 앱 제외) */
        @JavascriptInterface
        public String installedApps() {
            PackageManager pm = getPackageManager();
            Intent q = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            JSONArray out = new JSONArray();
            Set<String> seen = new HashSet<>();
            for (ResolveInfo r : pm.queryIntentActivities(q, 0)) {
                ApplicationInfo ai = r.activityInfo.applicationInfo;
                String pkg = ai.packageName;
                if (pkg.equals(getPackageName()) || !seen.add(pkg)) continue;
                boolean sys = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
                if (sys) continue;
                boolean game = ai.category == ApplicationInfo.CATEGORY_GAME || (ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0;
                try {
                    JSONObject o = new JSONObject();
                    o.put("pkg", pkg);
                    o.put("name", String.valueOf(r.loadLabel(pm)));
                    o.put("game", game);
                    out.put(o);
                } catch (Exception ignored) {
                }
            }
            return out.toString();
        }

        /** 앱 아이콘을 PNG data URL로 (플레이스토어에 없는 게임의 표지용) */
        @JavascriptInterface
        public String appIcon(String pkg) {
            try {
                Drawable d = getPackageManager().getApplicationIcon(pkg);
                int size = 192;
                Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(b);
                d.setBounds(0, 0, size, size);
                d.draw(c);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.PNG, 100, bo);
                return "data:image/png;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        /** 공유로 받은 내용을 한 번만 꺼내 감 */
        @JavascriptInterface
        public String takeShared() {
            String s = pendingShare;
            pendingShare = null;
            return s;
        }

        @JavascriptInterface
        public boolean launch(String pkg) {
            Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
            if (i == null) return false;
            runOnUiThread(() -> startActivity(i));
            return true;
        }

        @JavascriptInterface
        public void openExternal(String url) {
            runOnUiThread(() -> openOutside(url));
        }

        /** 만화책 폴더(Download)를 읽을 수 있나 */
        @JavascriptInterface
        public boolean hasFiles() {
            if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
            return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        }

        /** '모든 파일 접근' 허용 화면 열기 (안드로이드 10 이하는 저장공간 권한 요청) */
        @JavascriptInterface
        public void askFiles() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 30) {
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())));
                    } catch (Exception e) {
                        startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                    }
                } else {
                    requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 3);
                }
            });
        }

        /** Download 폴더의 만화 압축파일 목록 */
        @JavascriptInterface
        public String comicFiles() {
            return hasFiles() ? Comics.list() : "[]";
        }

        /** 압축파일 하나의 권 수·표지 */
        @JavascriptInterface
        public String comicInfo(String path) {
            return hasFiles() ? Comics.info(path) : "{}";
        }

        static final String NOOK = "com.cywc3.mananook";

        /** 만화책 뷰어(mana-nook)가 깔려 있나 */
        @JavascriptInterface
        public boolean hasNook() {
            return getPackageManager().getLaunchIntentForPackage(NOOK) != null;
        }

        /** 만화책 뷰어로 열기: 작품의 파일 경로들(JSON 배열)을 넘기면 뷰어가 읽던 권을 골라 이어서 열어 줌 */
        @JavascriptInterface
        public boolean readComic(String pathsJson) {
            try {
                JSONArray a = new JSONArray(pathsJson);
                ArrayList<String> ps = new ArrayList<>();
                for (int k = 0; k < a.length(); k++) if (new File(a.getString(k)).exists()) ps.add(a.getString(k));
                if (ps.isEmpty() || !hasNook()) return false;
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("mananook://open"))
                        .setPackage(NOOK)
                        .putExtra("paths", ps.toArray(new String[0]));
                runOnUiThread(() -> {
                    try { startActivity(i); } catch (Exception e) { startActivity(getPackageManager().getLaunchIntentForPackage(NOOK)); }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** 만화책 뷰어의 읽은 기록: [{path, title, series, pages, last, max, fin, at}] (뷰어가 없거나 예전 버전이면 []) */
        @JavascriptInterface
        public String comicProgress() {
            JSONArray out = new JSONArray();
            try (android.database.Cursor c = getContentResolver().query(Uri.parse("content://com.cywc3.mananook.progress/books"), null, null, null, null)) {
                if (c == null) return "[]";
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("path", c.getString(c.getColumnIndexOrThrow("path")));
                    o.put("title", c.getString(c.getColumnIndexOrThrow("title")));
                    o.put("series", c.getString(c.getColumnIndexOrThrow("series")));
                    o.put("pages", c.getInt(c.getColumnIndexOrThrow("pages")));
                    o.put("last", c.getInt(c.getColumnIndexOrThrow("last")));
                    o.put("max", c.getInt(c.getColumnIndexOrThrow("max")));
                    o.put("fin", c.getInt(c.getColumnIndexOrThrow("finished")) != 0);
                    o.put("at", c.getLong(c.getColumnIndexOrThrow("read_at")));
                    out.put(o);
                }
            } catch (Exception e) {
                return "[]";
            }
            return out.toString();
        }

        /** 만화책 파일을 Perfect Viewer(없으면 고르는 창)로 열기 */
        @JavascriptInterface
        public boolean openComic(String path) {
            try {
                File f = new File(path);
                if (!f.exists()) return false;
                Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                String n = f.getName().toLowerCase();
                String mime = n.endsWith(".zip") || n.endsWith(".cbz") ? "application/zip" : n.endsWith(".rar") || n.endsWith(".cbr") ? "application/x-rar-compressed" : "application/octet-stream";
                Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                String pv = null;
                for (String p : new String[]{"com.rookiestudio.perfectviewer", "com.rookiestudio.perfectviewerx"}) {
                    if (getPackageManager().getLaunchIntentForPackage(p) != null) { pv = p; break; }
                }
                Intent go = pv != null ? i.setPackage(pv) : Intent.createChooser(i, "만화책 열기");
                runOnUiThread(() -> {
                    try { startActivity(go); } catch (Exception e) { startActivity(Intent.createChooser(i.setPackage(null), "만화책 열기")); }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void setModal(boolean open) {
            modalOpen = open;
        }

        /** 게임 플레이타임: '사용 정보 접근'이 켜져 있는지 */
        @JavascriptInterface
        public boolean hasUsage() {
            return Play.allowed(MainActivity.this);
        }

        /** '사용 정보 접근' 설정 화면 열기 (목록에서 '짬 나면'을 켜면 됨) */
        @JavascriptInterface
        public void askUsage() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:" + getPackageName())));
                } catch (Exception e) {
                    try { startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)); } catch (Exception ignored) { }
                }
            });
        }

        /** ["패키지",...] → {패키지: {d:{"2026-12-11":분}, total:밀리초, last:밀리초}} */
        @JavascriptInterface
        public String usage(String pkgsJson) {
            return Play.usage(MainActivity.this, pkgsJson);
        }

        /** (["패키지",...], 언제부터) → [[패키지, 시작, 끝], ...] 앞에 떠 있던 구간 (폰이 며칠치만 남김) */
        @JavascriptInterface
        public String sessions(String pkgsJson, String since) {
            return Play.sessions(MainActivity.this, pkgsJson, since);
        }

        /** 지금 상황: h=이어폰, p=컨트롤러, w=와이파이 (예: "hw") */
        @JavascriptInterface
        public String ctx() {
            return Play.ctx(MainActivity.this);
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE))
                    .setPrimaryClip(android.content.ClipData.newPlainText("짬 나면", text)));
        }

        /** 앱 버전 번호 (Releases 의 app-v1.0.N 의 N 과 같음) */
        @JavascriptInterface
        public int versionCode() {
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
            } catch (Exception e) {
                return 0;
            }
        }

        /**
         * 새 버전 받아 설치: 이 저장소 Releases 의 APK 만 받음.
         * 돌려주는 값: "perm"(설치 허용 화면을 열었음 — 켜고 다시 누르기), "start"(받는 중), "bad"(주소가 이상함)
         * 받는 동안·끝나면 웹의 window.jjamUpd(상태, 값) 을 부름: ("p", 0~100) / ("ok") / ("err", 이유)
         */
        @JavascriptInterface
        public String installUpdate(String url) {
            if (url == null || !url.startsWith("https://github.com/cywc3/jjam/releases/download/") || !url.endsWith(".apk")) return "bad";
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                    } catch (Exception ignored) { }
                });
                return "perm";
            }
            new Thread(() -> downloadAndInstall(url)).start();
            return "start";
        }

        @JavascriptInterface
        public String version() {
            return versionName() + " (Android " + Build.VERSION.RELEASE + ")";
        }
    }
}
