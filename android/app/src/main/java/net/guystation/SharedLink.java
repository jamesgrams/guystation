package net.guystation;

import java.net.URI;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Android apps may supply a bare link, a title and a link, or a multiline caption. */
final class SharedLink {
    private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"\\p{Z}]+", Pattern.CASE_INSENSITIVE);

    static String extract(CharSequence text) {
        if (text == null || text.length() > 65536) return null;
        Matcher matches = LINK.matcher(text);
        while (matches.find()) {
            String value = matches.group().replaceFirst("[.,!;]+$", "");
            if (value.length() > 8192) continue;
            try {
                URI link = new URI(value);
                if (link.getHost() != null && link.getRawUserInfo() == null) return value;
            } catch (Exception invalid) {
                // Keep looking if another link follows a malformed URL.
            }
        }
        return null;
    }

    private SharedLink() {}
}
