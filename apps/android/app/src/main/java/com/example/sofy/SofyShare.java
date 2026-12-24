package com.example.sofy;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Size;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 别的 App 分享进来的字和图（「分享到 Sofy」）。字原样交给网页写进输入框，他自己点发送；
 * 图拷进 App 的缓存目录，网页按文件路径读出来，当照片放进待发的那排，和他自己选的照片一样。
 */
final class SofyShare {

    /** 一次最多带几张（和输入框、服务端一样）。 */
    static final int MAX_IMAGES = 4;
    /** 单张原样拷贝的上限，再大的不收（网页那头也会缩到长边 1280）。 */
    private static final long MAX_BYTES = 30L * 1024 * 1024;
    /** 浏览器内核认得的格式原样拷；别的（HEIC 之类）在这里先转成 JPEG，长边不超过这个数。 */
    private static final int TRANSCODE_LONGEST = 2048;
    private static final List<String> WEB_READABLE = Arrays.asList("image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp");

    /** 从 Intent 里读出来的那一份，还没拷。 */
    static final class Incoming {
        final String text;
        final List<Uri> images;
        final String type;

        Incoming(String text, List<Uri> images, String type) {
            this.text = text;
            this.images = images;
            this.type = type;
        }
    }

    private SofyShare() {}

    /**
     * 是分享进来的就读出字和图的地址（不碰文件，在主线程上调），不是就返回 null。
     * launch：这是 Activity 启动时带的那个 Intent（冷启动），不是 App 开着时新来的。
     */
    static Incoming read(Context context, Intent intent, boolean launch) {
        if (intent == null) return null;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return null;
        // 从最近任务里点回来，系统会把当初那个 Intent 再给一遍：已经处理过了，别再塞一次。
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;

        List<Uri> images = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri single = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (single != null) images.add(single);
        } else {
            ArrayList<Uri> many = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (many != null) images.addAll(many);
        }
        // 有的 App 只把图放在 ClipData 里。
        ClipData clip = intent.getClipData();
        if (images.isEmpty() && clip != null) {
            for (int index = 0; index < clip.getItemCount(); index++) {
                Uri uri = clip.getItemAt(index).getUri();
                if (uri != null) images.add(uri);
            }
        }
        String type = intent.getType();
        if (type == null || !type.startsWith("image/")) {
            // 只认 image/* 的图：别的类型的附件（文档、视频）这一版不收。
            images.clear();
        }
        List<Uri> safe = new ArrayList<>();
        for (Uri uri : images) if (isForeignContent(context, uri)) safe.add(uri);

        String text = joinText(intent);
        if (text.isEmpty() && safe.isEmpty()) return null;
        // 进程被收掉以后 Activity 重建，系统会再交一遍当初启动它的那个 Intent：和上一次处理过的一模一样就不再塞一次。
        String key = action + "|" + type + "|" + text + "|" + safe;
        SharedPreferences prefs = context.getSharedPreferences("sofy_share", Context.MODE_PRIVATE);
        if (launch && key.equals(prefs.getString("last", null))) return null;
        prefs.edit().putString("last", key).apply();
        return new Incoming(text, safe, type);
    }

    /**
     * 拷图（在后台线程上调），交给网页的那一份：
     * { text?, files: [{ path, name, type }], dropped: 超出 4 张没带的, failed: 读不出来的 }。
     */
    static JSObject collect(Context context, Incoming incoming) {
        JSObject result = new JSObject();
        if (!incoming.text.isEmpty()) result.put("text", incoming.text);
        JSArray files = new JSArray();
        int failed = 0;
        File folder = new File(context.getCacheDir(), "shared");
        clear(folder);
        if (!incoming.images.isEmpty() && (folder.isDirectory() || folder.mkdirs())) {
            ContentResolver resolver = context.getContentResolver();
            int count = Math.min(MAX_IMAGES, incoming.images.size());
            for (int index = 0; index < count; index++) {
                Uri uri = incoming.images.get(index);
                JSObject file = copy(resolver, uri, folder, index, incoming.type);
                if (file != null) files.put(file);
                else failed++;
            }
        }
        result.put("files", files);
        result.put("dropped", Math.max(0, incoming.images.size() - MAX_IMAGES));
        result.put("failed", failed);
        return result;
    }

    /** 拷一张进缓存目录；读不出来、太大的返回 null。 */
    private static JSObject copy(ContentResolver resolver, Uri uri, File folder, int index, String fallbackType) {
        String type = null;
        try {
            type = resolver.getType(uri);
        } catch (RuntimeException ignored) {
            // 有的 App 的 provider 不回类型：按分享时说的类型来。
        }
        if (type == null || !type.startsWith("image/")) type = "image/*".equals(fallbackType) ? "image/jpeg" : fallbackType;
        String name = displayName(resolver, uri, index);
        try {
            if (!WEB_READABLE.contains(type) && Build.VERSION.SDK_INT >= 28) {
                File target = new File(folder, index + "-" + stripExtension(name) + ".jpg");
                if (transcode(resolver, uri, target)) return describe(target, stripExtension(name) + ".jpg", "image/jpeg");
            }
            File target = new File(folder, index + "-" + name);
            if (!copyRaw(resolver, uri, target)) return null;
            return describe(target, name, type);
        } catch (Exception | OutOfMemoryError e) {
            return null;
        }
    }

    private static JSObject describe(File file, String name, String type) {
        JSObject object = new JSObject();
        object.put("path", file.getAbsolutePath());
        object.put("name", name);
        object.put("type", type);
        return object;
    }

    private static boolean copyRaw(ContentResolver resolver, Uri uri, File target) throws Exception {
        try (InputStream input = resolver.openInputStream(uri); OutputStream output = new FileOutputStream(target)) {
            if (input == null) return false;
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            int read;
            while ((read = input.read(buffer)) != -1) {
                total += read;
                if (total > MAX_BYTES) {
                    output.close();
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                    return false;
                }
                output.write(buffer, 0, read);
            }
            return total > 0;
        }
    }

    /** HEIC、AVIF 这类网页内核解不开的：系统解码（按 EXIF 摆正）、缩小、压成 JPEG。安卓 9 以下没有 ImageDecoder，原样拷。 */
    private static boolean transcode(ContentResolver resolver, Uri uri, File target) {
        if (Build.VERSION.SDK_INT < 28) return false;
        try {
            ImageDecoder.Source source = ImageDecoder.createSource(resolver, uri);
            Bitmap bitmap = ImageDecoder.decodeBitmap(source, (decoder, info, src) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                Size size = info.getSize();
                int longest = Math.max(size.getWidth(), size.getHeight());
                if (longest > TRANSCODE_LONGEST) {
                    float scale = (float) TRANSCODE_LONGEST / longest;
                    decoder.setTargetSize(Math.max(1, Math.round(size.getWidth() * scale)), Math.max(1, Math.round(size.getHeight() * scale)));
                }
            });
            try (OutputStream output = new FileOutputStream(target)) {
                return bitmap.compress(Bitmap.CompressFormat.JPEG, 90, output);
            } finally {
                bitmap.recycle();
            }
        } catch (Exception | OutOfMemoryError e) {
            return false;
        }
    }

    /** 文件名（相册给的名字），去掉路径里不能用的字；拿不到就编一个。 */
    private static String displayName(ContentResolver resolver, Uri uri, int index) {
        String name = null;
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
        } catch (RuntimeException ignored) {
            // 有的 provider 不支持查询：用编的名字。
        }
        if (name == null || name.trim().isEmpty()) name = "shared-" + (index + 1) + ".jpg";
        name = name.replaceAll("[\\\\/:*?\"<>|\\s]+", "_");
        return name.length() > 80 ? name.substring(name.length() - 80) : name;
    }

    private static String stripExtension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    /**
     * 只收别的 App 用 content:// 给的图。file:// 和指向自己 FileProvider 的地址不收：
     * 不然别的 App 能骗 Sofy 把它自己的私有文件当图读出来发出去。
     */
    private static boolean isForeignContent(Context context, Uri uri) {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) return false;
        String authority = uri.getAuthority();
        return authority != null && !authority.startsWith(context.getPackageName());
    }

    /** 分享的字：浏览器分享网页时标题在 SUBJECT、地址在 TEXT，两样都要；字太长的截一段。 */
    private static String joinText(Intent intent) {
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String body = text == null ? "" : text.toString().trim();
        String title = subject == null ? "" : subject.trim();
        String joined = title.isEmpty() || body.contains(title) ? body : body.isEmpty() ? title : title + "\n" + body;
        return joined.length() > 4000 ? joined.substring(0, 4000) : joined;
    }

    /** 上一次分享拷进来的图：网页已经读过了（读进待发那排就是内存里的 JPEG），清掉。 */
    private static void clear(File folder) {
        File[] old = folder.listFiles();
        if (old == null) return;
        //noinspection ResultOfMethodCallIgnored
        for (File file : old) file.delete();
    }
}
