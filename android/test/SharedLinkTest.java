package net.guystation;

/** Plain JVM checks for Android Share text. Run as part of the APK build. */
public final class SharedLinkTest {
    private static void check(String text, String expected) {
        String actual = SharedLink.extract(text);
        if (!java.util.Objects.equals(expected, actual)) {
            throw new AssertionError("Expected " + expected + ", got " + actual);
        }
    }

    public static void main(String[] args) {
        String shortLink = "https://youtu.be/abc_123-XYZ?si=test&t=12";
        String longLink = "https://www.youtube.com/watch?v=abc_123-XYZ&list=PL_999&index=5";
        check(shortLink, shortLink);
        check("Title — YouTube\n" + longLink + "\n", longLink);
        check("Watch this " + shortLink + " on YouTube", shortLink);
        check("https://youtube.com/shorts/test?x=y#fragment", "https://youtube.com/shorts/test?x=y#fragment");
        check("https://user@example.com/ " + shortLink, shortLink);
        check("javascript:alert(1)", null);
        check("content://com.example/video", null);
        check("no video here", null);
        check(null, null);
        if (!"https://example.org".equals(StationUrl.parse(" Example.ORG:443/ ")) ||
                !"https://example.org".equals(StationUrl.parse("https://example.org/app/android/")) ||
                !"https://example.org:8443".equals(StationUrl.parse("https://example.org:8443/app/android"))) {
            throw new AssertionError("Station URL normalization");
        }
        for (String bad : new String[]{"", "http://example.org", "https://example.org@evil.test",
                "https://example.org:91234", "file:///etc", "https://example.org/?x", "example.org/a",
                "https://bad\\@example.org", "https://example.org#link"}) {
            if (StationUrl.parse(bad) != null) throw new AssertionError("Accepted " + bad);
        }
    }
}
