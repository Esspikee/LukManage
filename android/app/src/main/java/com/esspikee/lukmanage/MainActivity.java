package com.esspikee.lukmanage;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.view.Window;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.ActionBar;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Force the no-title theme before Capacitor creates the web view. Some
        // Android builds otherwise retain the launch theme's title surface.
        setTheme(R.style.AppTheme_NoActionBar);
        supportRequestWindowFeature(Window.FEATURE_NO_TITLE);
        // Android 15+ uses edge-to-edge by default. Capacitor's SystemBars
        // configuration passes the matching safe-area values to the web app.
        EdgeToEdge.enable(this);
        registerPlugin(LuloNotificationCapturePlugin.class);
        registerPlugin(BackupFilePlugin.class);
        super.onCreate(savedInstanceState);
        ActionBar actionBar = getSupportActionBar();
        if (actionBar != null) actionBar.hide();
    }
}
