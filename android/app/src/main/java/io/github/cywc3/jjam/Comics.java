package io.github.cywc3.jjam;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Environment;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** 만화책 압축파일 찾기·살펴보기 (압축은 풀지 않고 안쪽 목차만 읽음) */
class Comics {
    static final String[] EXT = {".zip", ".cbz", ".rar", ".cbr", ".7z", ".cb7"};
    static final String[] IMG = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"};

    static File root() {
        return Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
    }

    static boolean ends(String n, String[] exts) {
        String l = n.toLowerCase(Locale.ROOT);
        for (String e : exts) if (l.endsWith(e)) return true;
        return false;
    }

    /** Download 폴더(하위 폴더 포함)의 만화 압축파일: [{path, name, dir, size, mtime}] */
    static String list() {
        JSONArray out = new JSONArray();
        walk(root(), root(), 0, out);
        return out.toString();
    }

    static void walk(File base, File dir, int depth, JSONArray out) {
        File[] fs = dir.listFiles();
        if (fs == null || depth > 6) return;
        for (File f : fs) {
            if (f.getName().startsWith(".")) continue;
            if (f.isDirectory()) { walk(base, f, depth + 1, out); continue; }
            if (!ends(f.getName(), EXT)) continue;
            try {
                JSONObject o = new JSONObject();
                o.put("path", f.getAbsolutePath());
                o.put("name", f.getName());
                String rel = base.toURI().relativize(f.getParentFile().toURI()).getPath();
                o.put("dir", rel.endsWith("/") ? rel.substring(0, rel.length() - 1) : rel);
                o.put("size", f.length());
                o.put("mtime", f.lastModified());
                out.put(o);
            } catch (Exception ignored) {
            }
        }
    }

    /** 사람 눈에 맞는 정렬 (2 < 10) */
    static int natural(String a, String b) {
        int i = 0, j = 0;
        while (i < a.length() && j < b.length()) {
            char x = a.charAt(i), y = b.charAt(j);
            if (Character.isDigit(x) && Character.isDigit(y)) {
                int si = i, sj = j;
                while (i < a.length() && Character.isDigit(a.charAt(i))) i++;
                while (j < b.length() && Character.isDigit(b.charAt(j))) j++;
                String na = a.substring(si, i).replaceFirst("^0+(?!$)", ""), nb = b.substring(sj, j).replaceFirst("^0+(?!$)", "");
                if (na.length() != nb.length()) return na.length() - nb.length();
                int c = na.compareTo(nb);
                if (c != 0) return c;
            } else {
                int c = Character.compare(Character.toLowerCase(x), Character.toLowerCase(y));
                if (c != 0) return c;
                i++; j++;
            }
        }
        return (a.length() - i) - (b.length() - j);
    }

    static ZipFile open(File f) throws Exception {
        try {
            ZipFile z = new ZipFile(f, Charset.forName("UTF-8"));
            Enumeration<? extends ZipEntry> e = z.entries();
            while (e.hasMoreElements()) e.nextElement(); // 이름이 깨진 압축이면 여기서 오류
            return z;
        } catch (Exception e) {
            return new ZipFile(f, Charset.forName("MS949")); // 한국에서 만든 예전 압축파일
        }
    }

    /** 권 수와 표지(첫 그림): {vols, pages, cover:"data:image/jpeg;base64,..."} — zip/cbz만 */
    static String info(String path) {
        JSONObject o = new JSONObject();
        File f = new File(path);
        try {
            o.put("vols", 0);
            if (!ends(f.getName(), new String[]{".zip", ".cbz"})) return o.toString();
            try (ZipFile z = open(f)) {
                List<ZipEntry> imgs = new ArrayList<>();
                Set<String> volDirs = new HashSet<>();
                int inner = 0;
                Enumeration<? extends ZipEntry> en = z.entries();
                while (en.hasMoreElements()) {
                    ZipEntry e = en.nextElement();
                    if (e.isDirectory()) continue;
                    String n = e.getName();
                    if (n.startsWith("__MACOSX") || n.contains("/.")) continue;
                    if (ends(n, EXT)) { inner++; continue; } // 권별로 다시 압축된 파일
                    if (!ends(n, IMG)) continue;
                    imgs.add(e);
                    String p = n.contains("/") ? n.substring(0, n.lastIndexOf('/')) : "";
                    volDirs.add(p);
                }
                // 권 수: 안쪽 압축 개수, 아니면 그림이 들어 있는 폴더 수 (폴더가 하나뿐이면 1권)
                o.put("vols", inner > 0 ? inner : Math.max(1, volDirs.size()));
                o.put("pages", imgs.size());
                imgs.sort((a, b) -> natural(a.getName(), b.getName()));
                if (!imgs.isEmpty()) o.put("cover", thumb(z, imgs.get(0)));
            }
        } catch (Throwable e) {
            try { o.put("err", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        }
        return o.toString();
    }

    static String thumb(ZipFile z, ZipEntry e) throws Exception {
        byte[] data;
        try (InputStream is = z.getInputStream(e)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            data = bo.toByteArray();
        }
        BitmapFactory.Options op = new BitmapFactory.Options();
        op.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, op);
        int s = 1;
        while (op.outWidth / (s * 2) >= 400) s *= 2;
        op = new BitmapFactory.Options();
        op.inSampleSize = s;
        Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, op);
        if (b == null) return "";
        if (b.getWidth() > 480) b = Bitmap.createScaledBitmap(b, 480, Math.round(b.getHeight() * 480f / b.getWidth()), true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 82, out);
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
}
