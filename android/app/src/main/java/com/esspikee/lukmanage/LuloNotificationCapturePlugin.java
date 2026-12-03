package com.esspikee.lukmanage;

import android.content.Context;
import android.content.Intent;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "LuloNotificationCapture")
public class LuloNotificationCapturePlugin extends Plugin {
    @PluginMethod
    public void getPending(PluginCall call) {
        JSArray output = new JSArray();
        try {
            JSONArray stored = LuloNotificationStore.read(getContext());
            for (int index = 0; index < stored.length(); index += 1) {
                JSONObject item = stored.getJSONObject(index);
                JSObject next = new JSObject();
                next.put("id", item.getString("id"));
                next.put("receivedAt", item.getString("receivedAt"));
                next.put("sourceApp", item.getString("sourceApp"));
                next.put("text", item.getString("text"));
                next.put("title", item.getString("title"));
                output.put(next);
            }
        } catch (Exception ignored) {
            // A malformed native queue should not prevent the finance app opening.
        }
        JSObject result = new JSObject();
        result.put("notifications", output);
        call.resolve(result);
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        LuloNotificationStore.remove(getContext(), ids);
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName()));
        call.resolve(result);
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        getActivity().startActivity(intent);
        call.resolve();
    }
}
