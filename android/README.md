# GuyStation for Android

Version 1.4.2 runs on Android 8 or later. Keep Android System WebView up to date. The app keeps its own sign-in and browser preferences, separate from Chrome and the installed PWA.

The Android package is `net.guystation`. If you installed the earlier 1.0 build, Android treats this version as a separate app. Connect again and recreate any widgets before removing the old app.

## Install and connect

1. On your phone, open your trusted station’s `/app/android` page, for example `https://games.example.org/app/android`. Tap **Download APK**, open `GuyStation.apk` and approve the installation. Android may ask you to allow installs from your browser. If the page says no build is available, see [Build and host the APK](#build-and-host-the-apk).
2. The **GuyStation URL** field starts blank. Enter your station’s HTTPS address, for example `https://games.example.org`, or paste the download page address. Android must trust the station’s certificate.
3. If your station requires HTTP authentication, enter the optional username and password, then tap **Connect**. You can also leave both fields blank and sign in when prompted.

Credentials entered during setup are encrypted on this device using Android Keystore so the app and widgets can use them. At a later sign-in prompt, choose **Remember for app and widgets** to save them. Otherwise they last only for the current app process. If your home network skips authentication, open the app over cellular data to sign in before using widgets away from home.

To change the address or remove a saved password, open **Cocoa → More → Power Options → Android App**, edit the address or select **Forget saved sign-in**, then tap **Save**. Changing stations clears the previous sign-in and remote widget assignments. Pinned games stay tied to their original station.

## Home screen shortcuts and widgets

Long-press a game cover in Bookshelf view, a game row in Classic view, **Launch** or **Shadow Launch**. Choose **Pin Shortcut** in **Launch On** to add the game to your home screen. Older stations open the shortcut prompt directly when you hold a cover or row. You can also select a game and tap the pin beside **Game** in Cocoa. Approve the shortcut if your launcher supports pinning. Shortcuts use the current player’s library and follow this device’s **Remote Mode**, **Shadow Mode** and **Require Quit** settings. If you move or rename a game, pin it again.

Long-press an empty area of the Android home screen and choose **Widgets**.

* **Recent Games** shows the current player’s last 20 items, newest first.
* **Favorites** shows all the current player’s favorites alphabetically, including games they haven’t played yet.
* **GuyStation Remote** lets you choose the built-in **GuyStation Media** remote, a saved media remote for another device’s IP address, or a saved TV. Add remotes under **Cocoa → More → Remotes** and add a widget for each one. Tap the widget’s name to open the full remote or its settings icon to change the assignment.

Both game widgets show four covers per page. Tap a cover to launch it or the heading to open GuyStation. The widgets refresh when the app loads or updates the library.

Choose a launch mode when you add a game widget, or tap its gear to change it later. Each copy has its own setting. Existing widgets default to **Use App Settings**.

* **Use App Settings** follows this device’s Remote Mode and Shadow Mode. Remote Mode opens eligible websites and media on the phone first. Other supported games use Shadow Mode if enabled. For games that launch on the TV, Remote Mode opens Screencast automatically. Local links such as Stream keep their usual behavior.
* **Regular** launches on the TV.
* **Shadow** opens a Shadow game. If the game doesn’t support Shadow Launch, the app tells you and leaves the TV alone.

## Use your phone as a controller

Open **Screencast** and choose **Controller Only** beside **Toggle Options** in the preview. If the touch controls are already open, tap **X** to reach the preview first. This keeps your touch layout and pauses sound and video on this device only. The TV and other viewers keep playing. Tap **X** to return to the preview. This also works in mobile browsers.

Open **Power Options → Settings → Browser**, enable **Touch Haptics** and tap **Update**. You can also change it directly in the Screencast or Shadow Launch preview. From the touch controls, tap **X** to see the preview. You should feel two pulses when you enable it and one tap for each button press. If you see the test message but feel nothing, check **Sound & vibration** in Android settings. Turn on touch feedback and raise its strength, then switch **Touch Haptics** off and back on in the app to test again.

## Lock screen media controls

Open the app while media is playing on the station or start a local **Media** item in the app. Android’s lock screen and media notification show the title and playback destination. Local playback takes priority. Use play and pause, skip between playlist items or jump ten seconds when the player supports it. Tap the notification to return to the local player or open the station’s media remote. Android’s notification and lock screen settings control what’s visible while the phone is locked.

If Android pauses a local video when you lock the phone, tap **Play** on the lock screen to listen to its audio. When you return to the app, the video resumes at that position. This works with files in **Media** that Android can play.

## Messages

Open **Cocoa → More → Messages** and hold **Walkie Talkie** to speak to connected listeners. If Android asks for microphone access, allow it, then hold again. Start talking when the button turns red. Release to stop. Incoming speech plays automatically. To turn it off on this device, uncheck **Power Options → Settings → Browser → Receive Walkie Talkie** and tap **Update**.

If you previously denied access, open **Android Settings → Apps → GuyStation → Permissions → Microphone** and allow access while using the app. Check that **Microphone access** is also enabled in Android’s Quick Settings.

Tap **Attach File**, choose a file and tap **Send**. Tap a shared filename to choose where to save it. Keep GuyStation open while transferring large files.

Messages and attachments stay on the station across restarts. Anyone can use **Clear History** to remove them for everyone. Copies already saved on your phone stay there.

## Cast from your phone

Leave GuyStation open at the menu or in Messages on the receiving device. On the phone, open **Cocoa → More → Messages → Cast** and select the receiver under **Cast To**. The receiver starts automatically. Check **This Device** under **Remotes** or **Power Options** to match the four-character code. The app remembers its code across restarts for the same GuyStation address. Screen and gallery casting use a direct WebRTC connection. If the devices can’t connect, try the same Wi-Fi network.

### Screen and sound

Tap **Share Screen** and approve Android’s capture prompt for each session. Choose one app or the entire screen if Android offers the choice. Use **Stop Casting** to finish. Allow notifications to get a Stop button in the notification shade.

**Include Sound** is on by default on Android 10 and later. Android calls the required permission microphone access. Screen casting captures permitted app and game playback without opening the microphone. Sound from other apps may be included even when you share a single app. Turn off **Include Sound** or decline the permission to share video only. Android 8 and 9 share video only. Apps can block audio capture, and protected video may appear black.

### Photos and videos

Choose **Cast Photo or Video** and pick one item. You can also open your gallery, select **Share → GuyStation**, choose a receiver and tap **Cast Shared Photo** or **Cast Shared Video**.

Keep GuyStation open in the foreground. The phone decodes the selected file and streams it directly without uploading a copy to the station or granting access to your whole gallery. Formats depend on Android System WebView. The stream is limited to 1920 pixels on the longer side and up to 30 frames per second. You can pause or seek on the phone. Casting ends when the video finishes.

### YouTube

In YouTube, tap **Share → GuyStation**. Picture in Picture opens with the link filled in. Choose a destination under **PiP To**, set the audio options and tap **Apply** to begin playback. Use the expand button for fullscreen. If you’re in a viewer or editing a form, return to the menu to see the shared link. This works independently of **Receive YouTube**, which enables YouTube’s own Cast button.

## App updates

**Automatic Updates** is off by default. Enable it during setup or under **Cocoa → More → Power Options → Android App** to check your station once a day while the app is open. Choose **Check for Updates** there for a manual check.

Confirm the download when a new version is available. The app checks the file size, SHA-256 checksum, package name, version and signing certificate before asking Android to install it. Android may ask you to allow installs from GuyStation. You approve each installation.

## Build and host the APK

On Linux x86-64, install JDK 17, Bash, curl, OpenSSL, zip and unzip. Run the following command from the repository root.

```sh
./android/build.sh
```

The script tests station URLs and shared links, downloads pinned Android SDK and WebRTC packages, verifies their checksums and builds a signed universal APK. It automatically creates `android/build/GuyStation.apk` and `android/build/GuyStation.json`. To host the release on another station, copy both files together into `android/build/` in that station’s GuyStation checkout. The `/app/android` page offers the download once the APK matches the size and checksum in the JSON file.

Back up `guystation.p12` and `password` from `~/.local/share/guystation-android/` privately. Android requires the same signing key for in-place updates. Increase `android:versionCode` and update `android:versionName` in `android/app/src/main/AndroidManifest.xml` before building a new release. Set `GS_ANDROID_SIGNING` or `GS_ANDROID_CACHE` to override the signing or download directories. The defaults respect XDG data and cache locations.

The app bundles WebRTC. See the [WebRTC license](app/src/main/assets/WebRTC-LICENSE.txt) and [SDK license](app/src/main/assets/WebRTC-SDK-LICENSE.txt).
