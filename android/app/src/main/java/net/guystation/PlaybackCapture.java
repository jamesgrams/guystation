package net.guystation;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.projection.MediaProjection;
import android.os.SystemClock;

import org.webrtc.audio.JavaAudioDeviceModule;

import java.nio.ByteBuffer;

/** Android 10+ playback capture. No microphone or other input device is opened. */
final class PlaybackCapture implements JavaAudioDeviceModule.AudioBufferCallback {
    private static final int RATE = 48000;
    private static final int PCM = AudioFormat.ENCODING_PCM_16BIT;
    private static final int CHANNELS = AudioFormat.CHANNEL_IN_MONO;
    private final Runnable failed;
    private AudioRecord playback;
    private volatile boolean running;

    PlaybackCapture(Runnable failed) {
        this.failed = failed;
    }

    JavaAudioDeviceModule module(Context context) {
        JavaAudioDeviceModule module = JavaAudioDeviceModule.builder(context)
                .setInputSampleRate(RATE)
                .setUseStereoInput(false)
                .setAudioFormat(PCM)
                .setUseHardwareAcousticEchoCanceler(false)
                .setUseHardwareNoiseSuppressor(false)
                .setAudioBufferCallback(this)
                .createAudioDeviceModule();
        // Use WebRTC's external-buffer mode. Disable the default device BEFORE
        // passing the module to the factory, even if projection setup fails.
        module.setAudioRecordEnabled(false);
        return module;
    }

    void start(MediaProjection projection) {
        AudioPlaybackCaptureConfiguration config = new AudioPlaybackCaptureConfiguration.Builder(projection)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .build();
        int minimum = AudioRecord.getMinBufferSize(RATE, CHANNELS, PCM);
        if (minimum <= 0) throw new IllegalStateException("Playback format unavailable");
        playback = new AudioRecord.Builder()
                .setAudioPlaybackCaptureConfig(config)
                .setAudioFormat(new AudioFormat.Builder().setEncoding(PCM)
                        .setSampleRate(RATE).setChannelMask(CHANNELS).build())
                .setBufferSizeInBytes(Math.max(minimum * 2, RATE * 2 / 25))
                .build();
        playback.startRecording();
        if (playback.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING)
            throw new IllegalStateException("Playback capture unavailable");
        running = true;
    }

    // The pinned WebRTC module supplies a zero-filled, direct 10 ms buffer
    // with its native recorder disabled. A blocking read provides its clock.
    @Override public long onBuffer(ByteBuffer data, int format, int channels, int sampleRate, int bytes, long time) {
        data.clear();
        if (running) {
            try {
                if (format == PCM && sampleRate == RATE && channels == 1 &&
                        playback.read(data, data.capacity(), AudioRecord.READ_BLOCKING) > 0) {
                    return System.nanoTime();
                }
            } catch (RuntimeException unavailable) {
                // Android may revoke playback capture while video is still live.
            }
            if (running) {
                running = false;
                failed.run();
            }
        }
        // A failed or stopped recorder must not spin the WebRTC audio thread.
        SystemClock.sleep(10);
        return System.nanoTime();
    }

    void close() {
        running = false;
        if (playback != null) {
            try {
                if (playback.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) playback.stop();
            } finally {
                playback.release();
            }
        }
    }
}
