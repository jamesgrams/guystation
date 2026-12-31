package net.guystation;

import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient.FileChooserParams;
import android.webkit.WebView;

import java.util.UUID;

/** Hand off a single Android Share grant to the Cast file input, never to an upload form. */
final class GalleryShare {
    private static final String MIME = "application/x-guystation-";
    private Uri item;
    private String token;
    private boolean video, pending;

    boolean receive(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String type = intent.getType();
        if (type == null || !(type.startsWith("image/") || type.startsWith("video/"))) return false;
        Object stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        Uri uri = stream instanceof Uri ? (Uri) stream : null;
        if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0)
            uri = intent.getClipData().getItemAt(0).getUri();
        if (uri == null || !"content".equals(uri.getScheme())) return false;
        item = uri;
        token = UUID.randomUUID().toString();
        video = type.startsWith("video/");
        pending = true;
        return true;
    }

    void open(WebView web) {
        if (!pending || item == null) return;
        pending = false;
        web.evaluateJavascript("(function show(n){if(!window.GuyStationMirror||!window.screenMirror||"
                + "window.makingRequest||!window.screenMirror.openGallery('" + token + "'," + video + ")){"
                + "if(n>0)setTimeout(()=>show(n-1),250);else if(window.createToast)"
                + "createToast('Close the active viewer and share again.');}})(40)", null);
    }

    boolean deliverFile(FileChooserParams params, ValueCallback<Uri[]> result) {
        for (String accept : params.getAcceptTypes()) {
            if (!accept.startsWith(MIME)) continue;
            if (item != null && accept.equals(MIME + token)) {
                Uri uri = item;
                clear();
                result.onReceiveValue(new Uri[]{uri});
            } else result.onReceiveValue(null);
            return true;
        }
        return false;
    }

    Intent picker(FileChooserParams params) {
        String accepts = String.join(",", params.getAcceptTypes());
        boolean gallery = accepts.contains("image/*") && accepts.contains("video/*");
        if (gallery || accepts.isEmpty() || accepts.equals("*/*")) {
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            if (gallery) picker.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            return picker;
        }
        return params.createIntent();
    }

    void clear() {
        token = null;
        pending = false;
        item = null;
    }
}
