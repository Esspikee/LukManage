package com.esspikee.lukmanage;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {
    @PluginMethod
    public void saveJson(PluginCall call) {
        saveDocument(call, "application/json");
    }

    @PluginMethod
    public void saveMarkdown(PluginCall call) {
        saveDocument(call, "text/markdown");
    }

    private void saveDocument(PluginCall call, String mimeType) {
        String filename = call.getString("filename");
        if (filename == null || call.getString("contents") == null) {
            call.reject("Missing filename or contents.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(call, intent, "saveResult");
        } catch (ActivityNotFoundException error) {
            call.reject("Android could not open the save dialog.", error);
        }
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        Uri uri = result.getData() == null ? null : result.getData().getData();
        String contents = call.getString("contents");
        if (uri == null || contents == null) {
            call.reject("Android did not return a file.");
            return;
        }
        execute(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("Could not open the selected file.");
                output.write(contents.getBytes(StandardCharsets.UTF_8));
            } catch (IOException | SecurityException error) {
                call.reject("Could not save the file.", error);
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }
}
