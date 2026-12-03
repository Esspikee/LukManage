package com.esspikee.lukmanage;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

public final class LuloNotificationStore {
    private static final String PREFS = "lulo_notification_capture";
    private static final String KEY = "pending";
    private static final int MAX_PENDING = 50;

    private LuloNotificationStore() {}

    public static synchronized JSONArray read(Context context) {
        try {
            String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]");
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    public static synchronized void add(Context context, JSONObject item) {
        JSONArray current = read(context);
        String id = item.optString("id");
        for (int index = 0; index < current.length(); index += 1) {
            JSONObject existing = current.optJSONObject(index);
            if (existing != null && id.equals(existing.optString("id"))) return;
        }
        current.put(item);
        while (current.length() > MAX_PENDING) {
            JSONArray trimmed = new JSONArray();
            for (int index = 1; index < current.length(); index += 1) trimmed.put(current.opt(index));
            current = trimmed;
        }
        save(context, current);
    }

    public static synchronized void remove(Context context, JSArray ids) {
        Set<String> acknowledged = new HashSet<>();
        for (int index = 0; index < ids.length(); index += 1) acknowledged.add(ids.optString(index));
        JSONArray current = read(context);
        JSONArray remaining = new JSONArray();
        for (int index = 0; index < current.length(); index += 1) {
            JSONObject item = current.optJSONObject(index);
            if (item != null && !acknowledged.contains(item.optString("id"))) remaining.put(item);
        }
        save(context, remaining);
    }

    private static void save(Context context, JSONArray entries) {
        SharedPreferences.Editor editor = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        editor.putString(KEY, entries.toString());
        editor.apply();
    }
}
