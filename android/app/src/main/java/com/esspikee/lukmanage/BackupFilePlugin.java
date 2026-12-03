package com.esspikee.lukmanage;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.activity.result.ActivityResult;
import androidx.annotation.RequiresApi;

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
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            saveDocument(call, "text/markdown");
            return;
        }
        String filename = call.getString("filename");
        String contents = call.getString("contents");
        if (filename == null || contents == null) {
            call.reject("Missing filename or contents.");
            return;
        }
        execute(() -> saveToDownloads(call, filename, contents));
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private void saveToDownloads(PluginCall call, String filename, String contents) {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
        values.put(MediaStore.Downloads.MIME_TYPE, "text/markdown");
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("Could not create the downloaded report.");
            writeFile(uri, contents);
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            if (resolver.update(uri, values, null, null) == 0) throw new IOException("Could not publish the report.");
            call.resolve(new JSObject().put("saved", true).put("inDownloads", true));
        } catch (IOException | RuntimeException error) {
            if (uri != null) {
                try { resolver.delete(uri, null, null); } catch (RuntimeException cleanupError) {
                    error.addSuppressed(cleanupError);
                }
            }
            call.reject("Could not save the report in Downloads.", error);
        }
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
            try {
                writeFile(uri, contents);
            } catch (IOException | SecurityException error) {
                call.reject("Could not save the file.", error);
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }

    private void writeFile(Uri uri, String contents) throws IOException {
        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (output == null) throw new IOException("Could not open the selected file.");
            output.write(contents.getBytes(StandardCharsets.UTF_8));
        }
    }
}
