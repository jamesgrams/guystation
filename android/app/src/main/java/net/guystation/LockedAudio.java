package net.guystation;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.webkit.CookieManager;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;

/** WebView suspends video in the background. An explicit lock-screen Play
 * resumes the soundtrack from the same position until the user returns. */
final class LockedAudio {
    private final MediaPlayer player = new MediaPlayer();
    private final AudioManager manager;
    private final AudioFocusRequest focus;
    private final JSONObject state;
    private final Consumer<JSONObject> report;
    private final String url;
    private boolean ready, closed, playing, wantsPlay = true;
    private long position;

    LockedAudio(Context context, JSONObject initial, Consumer<JSONObject> report, Runnable failed) {
        state = initial;
        url = state.optString("src");
        position = Math.max(0, (long)(state.optDouble("currentTime", 0) * 1000));
        this.report = report;
        manager = context.getSystemService(AudioManager.class);
        AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attributes)
                .setOnAudioFocusChangeListener(change -> { if (change < 0) command("pause"); }).build();
        player.setAudioAttributes(attributes);
        float level = (float) state.optDouble("volume", 1);
        player.setVolume(level, level);
        player.setOnPreparedListener(p -> {
            if (closed) return;
            ready = true;
            p.seekTo(position, MediaPlayer.SEEK_CLOSEST);
            command(wantsPlay ? "play" : "pause");
        });
        player.setOnErrorListener((p, what, extra) -> { if (!closed) failed.run(); return true; });
        player.setOnCompletionListener(p -> {
            if (closed) return;
            playing = wantsPlay = false;
            position = 0;
            manager.abandonAudioFocusRequest(focus);
            publish();
        });
    }

    void prepare() throws IOException {
        player.setDataSource(new StationFile(url));
        player.prepareAsync();
    }

    void command(String action) {
        if (closed) return;
        if ("play".equals(action)) wantsPlay = true;
        else if ("pause".equals(action)) wantsPlay = false;
        if (!ready) return;
        if ("forward".equals(action) || "rewind".equals(action)) {
            position = Math.max(0, Math.min(player.getDuration(),
                    player.getCurrentPosition() + ("forward".equals(action) ? 10000 : -10000)));
            player.seekTo(position, MediaPlayer.SEEK_CLOSEST);
        } else if (wantsPlay && !playing) {
            if (manager.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                player.start();
                playing = true;
            }
        } else if (!wantsPlay && playing) {
            player.pause();
            position = player.getCurrentPosition();
            playing = false;
            manager.abandonAudioFocusRequest(focus);
        }
        publish();
    }

    private void publish() {
        try {
            if (ready && playing) position = player.getCurrentPosition();
            state.put("paused", !playing).put("currentTime", position / 1000.0);
            report.accept(state);
        } catch (org.json.JSONException invalid) { report.accept(null); }
    }

    void close(boolean resume) {
        if (closed) return;
        closed = true;
        if (ready && playing) {
            position = player.getCurrentPosition();
            player.pause();
        }
        manager.abandonAudioFocusRequest(focus);
        // Closing a remote stream can wait on an outstanding HTTP read.
        MediaMonitor.requests.execute(player::release);
        if (resume) MediaMonitor.restore(url, position, playing || (!ready && wantsPlay));
    }

    /** Never pass station credentials to MediaPlayer redirect handling.
     * Serve only ranges of the selected station file over verified HTTPS. */
    private static final class StationFile extends MediaDataSource {
        private final String url;
        private InputStream stream;
        private HttpsURLConnection connection;
        private long offset, size = -1;
        // MediaPlayer alternates tiny reads from interleaved audio and video tracks.
        // Buffer those reads and retain the previous block for backward seeks.
        private final byte[][] blocks = new byte[2][256 * 1024];
        private final long[] starts = {-1, -1};
        private final int[] lengths = new int[2];
        private int latest;
        private boolean closed;

        StationFile(String url) { this.url = url; }

        private void open(long at) throws IOException {
            if (closed || !Station.trusted(url)) throw new IOException("Station changed");
            disconnect();
            connection = (HttpsURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("Range", "bytes=" + at + "-");
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) connection.setRequestProperty("Cookie", cookies);
            Station.authorize(connection);
            int code = connection.getResponseCode();
            if (code != 206 && !(at == 0 && code == 200)) throw new IOException("Media range unavailable");
            long length = connection.getContentLengthLong();
            size = length < 0 ? -1 : at + length;
            offset = at;
            stream = connection.getInputStream();
        }

        @Override public synchronized int readAt(long at, byte[] data, int start, int count) throws IOException {
            if (count == 0) return 0;
            if (closed || at < 0 || (size >= 0 && at >= size)) return -1;
            for (int i = 0; i < blocks.length; i++) {
                if (at >= starts[i] && at < starts[i] + lengths[i]) {
                    latest = i;
                    return copy(at, data, start, count);
                }
            }
            latest ^= 1;
            byte[] block = blocks[latest];
            long base = at - at % block.length;
            if (stream == null || offset != base) open(base);
            starts[latest] = base;
            lengths[latest] = 0;
            while (lengths[latest] < block.length && (size < 0 || offset < size)) {
                int n = stream.read(block, lengths[latest], block.length - lengths[latest]);
                if (n < 0) break;
                offset += n;
                lengths[latest] += n;
            }
            return copy(at, data, start, count);
        }

        private int copy(long at, byte[] data, int start, int count) {
            int index = (int) (at - starts[latest]);
            int n = Math.min(count, lengths[latest] - index);
            if (n <= 0) return -1;
            System.arraycopy(blocks[latest], index, data, start, n);
            return n;
        }

        @Override public synchronized long getSize() throws IOException {
            if (stream == null) open(0);
            return size;
        }

        private void disconnect() {
            if (stream != null) try { stream.close(); } catch (IOException ignored) {}
            if (connection != null) connection.disconnect();
            stream = null;
            connection = null;
        }

        @Override public synchronized void close() { closed = true; disconnect(); }
    }
}
