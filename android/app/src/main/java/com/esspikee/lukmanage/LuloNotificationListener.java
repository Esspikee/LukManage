package com.esspikee.lukmanage;

import android.app.Notification;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

import org.json.JSONObject;

import java.text.Normalizer;

public class LuloNotificationListener extends NotificationListenerService {
    private static final String LULO_PACKAGE = "co.com.lulobank.production";
    @Override
    public void onNotificationPosted(StatusBarNotification statusBarNotification) {
        capture(statusBarNotification);
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        // Notification access may be granted after a purchase notification has
        // already appeared. Capture matching notifications that are still in
        // the shade so the user does not need to wait for another transaction.
        try {
            for (StatusBarNotification notification : getActiveNotifications()) {
                capture(notification);
            }
        } catch (Exception ignored) {
            // Active-notification access is optional; live notifications still work.
        }
    }

    private void capture(StatusBarNotification statusBarNotification) {
        if (statusBarNotification == null) return;
        Notification notification = statusBarNotification.getNotification();
        if (notification == null || notification.extras == null) return;

        if (!LULO_PACKAGE.equals(statusBarNotification.getPackageName())) return;

        String sourceApp = "Lulo";
        String title = stringExtra(notification, Notification.EXTRA_TITLE);
        String text = stringExtra(notification, Notification.EXTRA_BIG_TEXT);
        if (TextUtils.isEmpty(text)) text = stringExtra(notification, Notification.EXTRA_TEXT);
        if (!isApprovedTransaction(title, text)) return;

        try {
            JSONObject item = new JSONObject();
            item.put("id", statusBarNotification.getPackageName() + ":" + statusBarNotification.getPostTime() + ":" + normalize(title + " " + text));
            item.put("receivedAt", new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", java.util.Locale.US).format(new java.util.Date(statusBarNotification.getPostTime())));
            item.put("sourceApp", sourceApp);
            item.put("title", title);
            item.put("text", text);
            LuloNotificationStore.add(this, item);
        } catch (Exception ignored) {
            // Notification capture is best-effort and must never interrupt the bank app.
        }
    }

    private String stringExtra(Notification notification, String key) {
        CharSequence value = notification.extras.getCharSequence(key);
        return value == null ? "" : value.toString();
    }

    private boolean isApprovedTransaction(String title, String text) {
        String normalizedTitle = normalize(title);
        String normalizedText = normalize(text);
        boolean hasAmount = (text == null ? "" : text).matches(".*\\$\\s*[0-9][0-9.,]*.*");
        if (!hasAmount) return false;
        return "envio con bre-b exitoso".equals(normalizedTitle)
            || "recibiste plata por bre-b".equals(normalizedTitle)
            || ("compra realizada".equals(normalizedTitle) && normalizedText.contains("tarjeta de credito"));
    }

    private String normalize(String value) {
        return Normalizer.normalize(value == null ? "" : value, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .toLowerCase(java.util.Locale.ROOT)
            .replaceAll("[^a-z0-9\\s-]", "")
            .replaceAll("\\s+", " ")
            .trim();
    }
}
