package net.guystation;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;

/** JVM check with android.jar on the classpath. No large file or phone required. */
public final class ChatAttachmentTest {
    private static final class Sink extends OutputStream {
        long count;
        @Override public void write(int value) { throw new AssertionError("Expected buffered writes"); }
        @Override public void write(byte[] data, int offset, int length) {
            if (length > 65536) throw new AssertionError("Unexpected buffer size");
            count += length;
        }
    }

    public static void main(String[] args) throws IOException {
        final long size = (5L << 30) + 17;
        InputStream source = new InputStream() {
            long remaining = size;
            @Override public int read() { throw new AssertionError("Expected buffered reads"); }
            @Override public int read(byte[] data, int offset, int length) {
                if (remaining == 0) return -1;
                int count = (int) Math.min(remaining, length);
                remaining -= count;
                return count;
            }
        };
        Sink sink = new Sink();
        ChatMessages.copy(source, sink, size);
        if (sink.count != size) throw new AssertionError("Large transfer was truncated");

        byte[] bytes = {0, 17, -1};
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ChatMessages.copy(new ByteArrayInputStream(bytes), out, -1);
        if (!Arrays.equals(bytes, out.toByteArray())) throw new AssertionError("Unknown length copy failed");
        for (long wrong : new long[]{2, 4, size}) {
            try {
                ChatMessages.copy(new ByteArrayInputStream(bytes), new Sink(), wrong);
                throw new AssertionError("Accepted incorrect file size");
            } catch (IOException expected) {}
        }
    }
}
