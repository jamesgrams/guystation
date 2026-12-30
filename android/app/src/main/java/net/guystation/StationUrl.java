package net.guystation;

import java.net.URI;
import java.util.Locale;

/** WebView messages, widgets and updates share one exact HTTPS origin. */
final class StationUrl {
    static String parse(String entry) {
        if (entry == null || entry.length() > 2048) return null;
        String input = entry.trim();
        if (!input.contains("://")) input = "https://" + input;
        try {
            URI u = new URI(input).parseServerAuthority();
            String host = u.getHost();
            if (!"https".equalsIgnoreCase(u.getScheme()) || host == null || u.getRawUserInfo() != null
                    || u.getRawQuery() != null || u.getRawFragment() != null || host.contains("%")
                    || u.getPort() == 0 || u.getPort() > 65535 || u.getRawAuthority().endsWith(":")) return null;
            String path = u.getRawPath();
            if (!path.isEmpty() && !path.equals("/") && !path.equals("/app/android") && !path.equals("/app/android/")) return null;
            return "https://" + host.toLowerCase(Locale.ROOT)
                    + (u.getPort() == -1 || u.getPort() == 443 ? "" : ":" + u.getPort());
        } catch (Exception invalid) {
            return null;
        }
    }
    private StationUrl() {}
}
