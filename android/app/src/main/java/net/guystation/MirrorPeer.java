package net.guystation;

import android.content.Context;
import android.content.Intent;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.media.projection.MediaProjection;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import android.view.Display;

import org.json.JSONException;
import org.json.JSONObject;
import org.webrtc.AudioSource;
import org.webrtc.AudioTrack;
import org.webrtc.DataChannel;
import org.webrtc.DefaultVideoDecoderFactory;
import org.webrtc.DefaultVideoEncoderFactory;
import org.webrtc.EglBase;
import org.webrtc.IceCandidate;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.RtpTransceiver;
import org.webrtc.ScreenCapturerAndroid;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.SurfaceTextureHelper;
import org.webrtc.VideoSource;
import org.webrtc.VideoTrack;
import org.webrtc.audio.JavaAudioDeviceModule;

import java.util.ArrayList;
import java.util.Collections;

/** One send-only projection. Raw screen pixels never enter the WebView. */
final class MirrorPeer implements PeerConnection.Observer, DisplayManager.DisplayListener {
    interface Events {
        void send(String type, String signal);
    }
    private static final String TAG = "GuyStationMirror";
    private static boolean initialized;
    private final Context context;
    private final Events events;
    private final DisplayManager displays;
    private final HandlerThread thread = new HandlerThread("GuyStationCast");
    private final Handler rtc;
    private final ArrayList<IceCandidate> pending = new ArrayList<>();
    private EglBase egl;
    private PeerConnectionFactory factory;
    private PeerConnection peer;
    private VideoSource source;
    private SurfaceTextureHelper texture;
    private ScreenCapturerAndroid capture;
    private VideoTrack track;
    private PlaybackCapture playback;
    private AudioSource audioSource;
    private AudioTrack audioTrack;
    private boolean answered;
    private volatile boolean closed;
    private int width, height;

    MirrorPeer(Context context, Events events) {
        this.context = context;
        this.events = events;
        displays = context.getSystemService(DisplayManager.class);
        thread.start();
        rtc = new Handler(thread.getLooper());
    }

    private static synchronized void initialize(Context context) {
        if (initialized) return;
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context)
                .createInitializationOptions());
        initialized = true;
    }

    // WebRTC callbacks run on native threads. Mutate the peer and release all
    // resources in one queue, never inside a WebRTC callback.
    private void post(Runnable task) {
        if (closed) return;
        rtc.post(() -> {
            if (closed) return;
            try {
                task.run();
            } catch (RuntimeException | LinkageError error) {
                Log.w(TAG, "Cast operation failed", error);
                events.send("failed", null);
            }
        });
    }

    void start(Intent permission, boolean includeAudio) {
        post(() -> {
            initialize(context);
            egl = EglBase.create();
            PeerConnectionFactory.Builder builder = PeerConnectionFactory.builder()
                    .setVideoEncoderFactory(new DefaultVideoEncoderFactory(egl.getEglBaseContext(), true, true))
                    .setVideoDecoderFactory(new DefaultVideoDecoderFactory(egl.getEglBaseContext()));
            JavaAudioDeviceModule module = null;
            if (includeAudio && Build.VERSION.SDK_INT >= 29) {
                try {
                    playback = new PlaybackCapture(() -> events.send("audio-unavailable", null));
                    module = playback.module(context);
                    builder.setAudioDeviceModule(module);
                } catch (RuntimeException | LinkageError error) {
                    playback = null;
                    events.send("audio-unavailable", null);
                }
            }
            try {
                factory = builder.createPeerConnectionFactory();
            } finally {
                if (module != null) module.release();
            }
            PeerConnection.IceServer stun = PeerConnection.IceServer.builder("stun:stun.l.google.com:19302")
                    .createIceServer();
            PeerConnection.RTCConfiguration config = new PeerConnection.RTCConfiguration(Collections.singletonList(stun));
            config.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
            peer = factory.createPeerConnection(config, this);
            if (peer == null) throw new IllegalStateException("Cannot create WebRTC peer");

            source = factory.createVideoSource(true);
            texture = SurfaceTextureHelper.create("GuyStationCapture", egl.getEglBaseContext());
            if (texture == null) throw new IllegalStateException("Cannot create screen surface");
            capture = new ScreenCapturerAndroid(permission, new MediaProjection.Callback() {
                @Override public void onStop() {
                    events.send("ended", null);
                }
                @Override public void onCapturedContentResize(int w, int h) {
                    post(() -> resize(w, h));
                }
            });
            capture.initialize(texture, context, source.getCapturerObserver());
            if (closed) return;
            // API 34+ reports the size of a single shared app as well as a full screen.
            if (Build.VERSION.SDK_INT < 34) displays.registerDisplayListener(this, rtc);
            displaySize();
            capture.startCapture(width, height, 30);
            track = factory.createVideoTrack("gs-screen", source);
            peer.addTransceiver(track, new RtpTransceiver.RtpTransceiverInit(
                    RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, Collections.singletonList("guystation")));
            if (playback != null) startAudio();
            peer.createOffer(new DescriptionObserver() {
                @Override public void onCreateSuccess(SessionDescription offer) {
                    post(() -> peer.setLocalDescription(new DescriptionObserver() {
                        @Override public void onSetSuccess() {
                            try {
                                signalOut("description", new JSONObject().put("type", "offer").put("sdp", offer.description));
                            } catch (JSONException error) {
                                events.send("failed", null);
                            }
                        }
                    }, offer));
                }
            }, new MediaConstraints());
        });
    }

    private void startAudio() {
        try {
            // Reuse the screen's projection. Android 14+ tokens are single-use.
            playback.start(capture.getMediaProjection());
            MediaConstraints constraints = new MediaConstraints();
            for (String option : new String[]{"googAutoGainControl", "googNoiseSuppression", "googEchoCancellation", "googHighpassFilter"}) {
                constraints.mandatory.add(new MediaConstraints.KeyValuePair(option, "false"));
            }
            audioSource = factory.createAudioSource(constraints);
            audioTrack = factory.createAudioTrack("gs-playback", audioSource);
            peer.addTransceiver(audioTrack, new RtpTransceiver.RtpTransceiverInit(
                    RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, Collections.singletonList("guystation")));
        } catch (RuntimeException | LinkageError unavailable) {
            release(playback::close);
            playback = null;
            events.send("audio-unavailable", null);
        }
    }

    private void displaySize() {
        Point size = new Point();
        Display display = displays.getDisplay(Display.DEFAULT_DISPLAY);
        if (display == null) throw new IllegalStateException("No device display");
        display.getRealSize(size);
        resize(size.x, size.y);
    }

    private void resize(int w, int h) {
        if (w <= 0 || h <= 0) return;
        double scale = Math.min(1, Math.min(1920.0 / Math.max(w, h), 1080.0 / Math.min(w, h)));
        int x = Math.max(2, (int) (w * scale) & ~1);
        int y = Math.max(2, (int) (h * scale) & ~1);
        if (x == width && y == height) return;
        boolean running = width != 0;
        width = x;
        height = y;
        source.adaptOutputFormat(width, height, 30);
        if (running) capture.changeCaptureFormat(width, height, 30);
    }

    @Override public void onDisplayChanged(int id) {
        if (id == Display.DEFAULT_DISPLAY) post(this::displaySize);
    }
    @Override public void onDisplayAdded(int id) {}
    @Override public void onDisplayRemoved(int id) {}

    void signal(JSONObject message) {
        post(() -> {
            JSONObject description = message.optJSONObject("description");
            JSONObject ice = message.optJSONObject("candidate");
            if (description != null && "answer".equals(description.optString("type"))) {
                peer.setRemoteDescription(new DescriptionObserver() {
                    @Override public void onSetSuccess() {
                        post(() -> {
                            answered = true;
                            for (IceCandidate candidate : pending) peer.addIceCandidate(candidate);
                            pending.clear();
                        });
                    }
                }, new SessionDescription(SessionDescription.Type.ANSWER, description.optString("sdp")));
            } else if (ice != null && !ice.optString("candidate").isEmpty()) {
                IceCandidate candidate = new IceCandidate(ice.optString("sdpMid", "0"),
                        ice.optInt("sdpMLineIndex", 0), ice.optString("candidate"));
                if (answered) peer.addIceCandidate(candidate);
                else if (pending.size() < 128) pending.add(candidate);
            }
        });
    }

    private class DescriptionObserver implements SdpObserver {
        @Override public void onCreateSuccess(SessionDescription description) {}
        @Override public void onSetSuccess() {}
        @Override public void onCreateFailure(String error) { events.send("failed", null); }
        @Override public void onSetFailure(String error) { events.send("failed", null); }
    }

    private void signalOut(String field, JSONObject data) throws JSONException {
        if (!closed) events.send("signal", new JSONObject().put(field, data).toString());
    }
    @Override public void onIceCandidate(IceCandidate candidate) {
        try {
            signalOut("candidate", new JSONObject().put("candidate", candidate.sdp)
                    .put("sdpMid", candidate.sdpMid).put("sdpMLineIndex", candidate.sdpMLineIndex));
        } catch (JSONException error) {
            events.send("failed", null);
        }
    }

    @Override public void onConnectionChange(PeerConnection.PeerConnectionState state) {
        if (closed) return;
        switch (state) {
            case CONNECTED: events.send("connected", null); break;
            case DISCONNECTED: events.send("disconnected", null); break;
            case FAILED:
            case CLOSED: events.send("failed", null); break;
            default: break;
        }
    }
    @Override public void onSignalingChange(PeerConnection.SignalingState state) {}
    @Override public void onIceConnectionChange(PeerConnection.IceConnectionState state) {}
    @Override public void onIceConnectionReceivingChange(boolean receiving) {}
    @Override public void onIceGatheringChange(PeerConnection.IceGatheringState state) {}
    @Override public void onIceCandidatesRemoved(IceCandidate[] candidates) {}
    @Override public void onAddStream(MediaStream stream) {}
    @Override public void onRemoveStream(MediaStream stream) {}
    @Override public void onDataChannel(DataChannel channel) {}
    @Override public void onRenegotiationNeeded() {}

    private static void release(Runnable dispose) {
        try { dispose.run(); }
        catch (RuntimeException | LinkageError error) { Log.w(TAG, "Cast cleanup failed", error); }
    }

    void close() {
        closed = true;
        rtc.post(() -> {
            displays.unregisterDisplayListener(this);
            if (playback != null) release(playback::close);
            if (capture != null) {
                if (capture.getMediaProjection() != null) release(capture::stopCapture);
                release(capture::dispose);
            }
            if (peer != null) release(peer::dispose);
            if (audioTrack != null) release(audioTrack::dispose);
            if (audioSource != null) release(audioSource::dispose);
            if (track != null) release(track::dispose);
            if (source != null) release(source::dispose);
            if (texture != null) release(texture::dispose);
            if (factory != null) release(factory::dispose);
            if (egl != null) release(egl::release);
            thread.quitSafely();
        });
    }
}
