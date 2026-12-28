package io.github.cywc3.jjam;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.os.Build;
import android.os.Process;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 게임 플레이타임: 안드로이드 '사용 정보 접근'(디지털 웰빙과 같은 데이터)으로 앱별 화면에 떠 있던 시간을 읽음.
 * - 날짜별(분): 최근 7일 사용 이벤트로 직접 계산 (폰이 이벤트를 1주 정도만 보관)
 * - 누적(밀리초): 폰이 남겨 둔 연 단위 합계 (대략 1~2년)
 */
class Play {
    static boolean allowed(Context c) {
        AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
        int m = Build.VERSION.SDK_INT >= 29
                ? ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName())
                : ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
        return m == AppOpsManager.MODE_ALLOWED;
    }

    static String usage(Context c, String pkgsJson) {
        JSONObject out = new JSONObject();
        try {
            if (!allowed(c)) return "{}";
            Set<String> want = new HashSet<>();
            JSONArray a = new JSONArray(pkgsJson);
            for (int i = 0; i < a.length(); i++) want.add(a.getString(i));
            if (want.isEmpty()) return "{}";
            UsageStatsManager um = (UsageStatsManager) c.getSystemService(Context.USAGE_STATS_SERVICE);
            long now = System.currentTimeMillis();
            SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.KOREA);

            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0);
            cal.add(Calendar.DAY_OF_MONTH, -6);
            long from = cal.getTimeInMillis();

            // 날짜별: 앞에 나온 때 ~ 뒤로 간 때를 더함 (자정을 넘으면 나눔)
            Map<String, Map<String, Long>> days = new HashMap<>();
            Map<String, Long> open = new HashMap<>(), last = new HashMap<>();
            UsageEvents ev = um.queryEvents(from, now);
            UsageEvents.Event e = new UsageEvents.Event();
            while (ev.hasNextEvent()) {
                ev.getNextEvent(e);
                int t = e.getEventType();
                String p = e.getPackageName();
                if (t == 16 /* SCREEN_NON_INTERACTIVE */ || t == 26 /* DEVICE_SHUTDOWN */) {
                    for (Map.Entry<String, Long> o : open.entrySet()) add(days, o.getKey(), o.getValue(), e.getTimeStamp(), df);
                    open.clear();
                    continue;
                }
                if (p == null || !want.contains(p)) continue;
                if (t == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    if (!open.containsKey(p)) open.put(p, e.getTimeStamp());
                } else if (t == UsageEvents.Event.MOVE_TO_BACKGROUND || t == 23 /* ACTIVITY_STOPPED */) {
                    Long s = open.remove(p);
                    if (s != null) { add(days, p, s, e.getTimeStamp(), df); last.put(p, e.getTimeStamp()); }
                }
            }
            for (Map.Entry<String, Long> o : open.entrySet()) { add(days, o.getKey(), o.getValue(), now, df); last.put(o.getKey(), now); }

            // 누적: 폰이 남겨 둔 합계
            Map<String, Long> total = new HashMap<>(), lastUsed = new HashMap<>();
            for (UsageStats s : um.queryUsageStats(UsageStatsManager.INTERVAL_YEARLY, now - 3L * 365 * 86400000L, now)) {
                String p = s.getPackageName();
                if (!want.contains(p)) continue;
                total.put(p, (total.containsKey(p) ? total.get(p) : 0L) + s.getTotalTimeInForeground());
                lastUsed.put(p, Math.max(lastUsed.containsKey(p) ? lastUsed.get(p) : 0L, s.getLastTimeUsed()));
            }

            for (String p : want) {
                JSONObject o = new JSONObject();
                JSONObject d = new JSONObject();
                Map<String, Long> m = days.get(p);
                if (m != null) for (Map.Entry<String, Long> x : m.entrySet()) d.put(x.getKey(), Math.round(x.getValue() / 60000.0));
                o.put("d", d);
                o.put("total", total.containsKey(p) ? total.get(p) : 0L);
                long l = Math.max(last.containsKey(p) ? last.get(p) : 0L, lastUsed.containsKey(p) ? lastUsed.get(p) : 0L);
                o.put("last", l);
                out.put(p, o);
            }
        } catch (Exception ex) {
            return "{}";
        }
        return out.toString();
    }

    /** 앱별로 앞에 떠 있던 구간 [[패키지, 시작, 끝], ...]. 아직 떠 있는 것은 빼고 다음에 읽음 */
    static String sessions(Context c, String pkgsJson, String since) {
        JSONArray out = new JSONArray();
        try {
            if (!allowed(c)) return "[]";
            Set<String> want = new HashSet<>();
            JSONArray a = new JSONArray(pkgsJson);
            for (int i = 0; i < a.length(); i++) want.add(a.getString(i));
            UsageStatsManager um = (UsageStatsManager) c.getSystemService(Context.USAGE_STATS_SERVICE);
            // 한 앱 안에서 화면이 바뀌면 '새 화면 열림 → 예전 화면 멈춤' 순서로 와서, 화면(클래스)별로 셈
            Map<String, Set<String>> on = new HashMap<>();
            Map<String, Long> from = new HashMap<>();
            UsageEvents ev = um.queryEvents((long) Double.parseDouble(since), System.currentTimeMillis());
            UsageEvents.Event e = new UsageEvents.Event();
            while (ev.hasNextEvent()) {
                ev.getNextEvent(e);
                int t = e.getEventType();
                long at = e.getTimeStamp();
                if (t == 16 /* SCREEN_NON_INTERACTIVE */ || t == 26 /* DEVICE_SHUTDOWN */) {
                    for (Map.Entry<String, Long> o : from.entrySet()) push(out, o.getKey(), o.getValue(), at);
                    from.clear();
                    on.clear();
                    continue;
                }
                String p = e.getPackageName(), cls = String.valueOf(e.getClassName());
                if (p == null || !want.contains(p)) continue;
                if (t == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    if (!on.containsKey(p)) on.put(p, new HashSet<>());
                    on.get(p).add(cls);
                    if (!from.containsKey(p)) from.put(p, at);
                } else if (t == UsageEvents.Event.MOVE_TO_BACKGROUND || t == 23 /* ACTIVITY_STOPPED */) {
                    Set<String> s = on.get(p);
                    if (s == null || !s.remove(cls) || !s.isEmpty()) continue;
                    on.remove(p);
                    push(out, p, from.remove(p), at);
                }
            }
        } catch (Exception ex) {
            return "[]";
        }
        return out.toString();
    }

    private static void push(JSONArray out, String p, long s, long e) {
        if (e - s < 1000 || e - s > 12 * 3600000L) return; // 스친 것, 이벤트가 빠져 비정상으로 긴 것
        out.put(new JSONArray().put(p).put(s).put(e));
    }

    /** 지금 상황 글자: h=이어폰, p=컨트롤러, w=와이파이 */
    static String ctx(Context c) {
        StringBuilder b = new StringBuilder();
        try {
            android.media.AudioManager am = (android.media.AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
            for (android.media.AudioDeviceInfo d : am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS)) {
                int t = d.getType();
                if (t == 3 || t == 4 || t == 8 || t == 22 || t == 26) { b.append('h'); break; } // 유선, 블루투스, USB, BLE
            }
        } catch (Exception ignored) { }
        try {
            for (int id : android.view.InputDevice.getDeviceIds()) {
                android.view.InputDevice d = android.view.InputDevice.getDevice(id);
                if (d == null || d.isVirtual() || (Build.VERSION.SDK_INT >= 29 && !d.isExternal())) continue;
                if ((d.getSources() & android.view.InputDevice.SOURCE_GAMEPAD) == android.view.InputDevice.SOURCE_GAMEPAD) { b.append('p'); break; }
            }
        } catch (Exception ignored) { }
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities n = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (n != null && n.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) b.append('w');
        } catch (Exception ignored) { }
        return b.toString();
    }

    private static void add(Map<String, Map<String, Long>> days, String p, long s, long end, SimpleDateFormat df) {
        if (end <= s) return;
        if (end - s > 12 * 3600000L) s = end - 12 * 3600000L; // 이벤트가 빠져 생긴 비정상 구간은 자름
        Map<String, Long> m = days.get(p);
        if (m == null) { m = new HashMap<>(); days.put(p, m); }
        while (s < end) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(s);
            c.set(Calendar.HOUR_OF_DAY, 0); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0);
            c.add(Calendar.DAY_OF_MONTH, 1);
            long cut = Math.min(end, c.getTimeInMillis());
            String k = df.format(s);
            m.put(k, (m.containsKey(k) ? m.get(k) : 0L) + (cut - s));
            s = cut;
        }
    }
}
