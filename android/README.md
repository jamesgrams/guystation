# GuyStation for Android

Version 1.1.1 runs on Android 8 or later. Keep Android System WebView up to date. The app keeps its own sign-in and browser preferences, separate from Chrome and the installed PWA.

The Android package is `net.guystation`. If you installed the earlier 1.0 build, Android treats this version as a separate app. Connect again and recreate any widgets before removing the old app.

## Install and connect

1. On your phone, open your trusted station’s `/app/android` page, for example `https://games.example.org/app/android`. Tap **Download APK**, open `GuyStation.apk` and approve the installation. Android may ask you to allow installs from your browser. If the page says no build is available, see [Build and host the APK](#build-and-host-the-apk).
2. The **GuyStation URL** field starts blank. Enter your station’s HTTPS address, for example `https://games.example.org`, or paste the download page address. Android must trust the station’s certificate.
3. If your station requires HTTP authentication, enter the optional username and password, then tap **Connect**. You can also leave both fields blank and sign in when prompted.

Credentials entered during setup are encrypted on this device using Android Keystore so the app and widgets can use them. At a later sign-in prompt, choose **Remember for app and widgets** to save them. Otherwise they last only for the current app process. If your home network skips authentication, open the app over cellular data to sign in before using widgets away from home.

To change the address or remove a saved password, open **Cocoa → More → Power Options → Android App**, edit the address or select **Forget saved sign-in**, then tap **Save**. Changing stations clears the previous sign-in and remote widget assignments. Pinned games stay tied to their original station.

## Home screen shortcuts and widgets

Long-press a game cover in Bookshelf view or a game row in Classic view. You can also select a game and tap the pin beside **Game** in Cocoa. Approve the shortcut if your launcher supports pinning. Shortcuts and Recent games use the current player’s library and follow this device’s **Remote Mode**, **Shadow Mode** and **Require Quit** settings. If you move or rename a game, pin it again.

Long-press an empty area of the Android home screen and choose **Widgets**.

* **Recent Games** shows four covers at a time. Page through the current player’s last 20 items and tap a cover to launch it. The widget refreshes when the app loads or updates the library. Tap its heading to reopen GuyStation if you’ve played elsewhere.
* **GuyStation Remote** lets you choose **GuyStation Media** or a saved TV. Add a widget for each remote. Tap its name to open the full remote or the settings icon to change the assignment. Pair TVs under **Cocoa → More → Remotes**. Your phone sends commands to GuyStation, which controls the TV.

## Use your phone as a controller

Open **Screencast** and choose **Controller Only** beside **Toggle Options** in the preview. If the touch controls are already open, tap **X** to reach the preview first. This keeps your touch layout and pauses sound and video on this device only. The TV and other viewers keep playing. Tap **X** to return to the preview. This also works in mobile browsers.

Under **Screencast → Toggle Options**, turn on **Touch haptics** for feedback on the on-screen controls in Screencast, Controller Only and Shadow Launch. You should feel a tap when you enable it. Android’s touch feedback setting must also be on.

## Lock screen media controls

Open the app while media is playing on the station or start a local **Media** item in the app. Android’s lock screen and media notification show the title and playback destination. Local playback takes priority. Use play and pause, skip between playlist items or jump ten seconds when the player supports it. Tap the notification to return to the local player or open the station’s media remote. Android’s notification and lock screen settings control what’s visible while the phone is locked.

If Android pauses a local video when you lock the phone, tap **Play** on the lock screen to listen to its audio. When you return to the app, the video resumes at that position. This works with files in **Media** that Android can play.

## Cast from your phone

Leave GuyStation open at the menu or in Messages on the receiving device. On the phone, open **Cocoa → More → Messages → Cast** and select the receiver under **Cast To**. Accept the invitation on the receiver when it arrives. Screen and gallery casting use a direct WebRTC connection. If the devices can’t connect, try the same Wi-Fi network.

### Screen and sound

Tap **Share Screen** and approve Android’s capture prompt for each session. Choose one app or the entire screen if Android offers the choice. Use **Stop Casting** to finish. Allow notifications to get a Stop button in the notification shade.

**Include Sound** is on by default on Android 10 and later. Android calls the required permission microphone access. GuyStation captures permitted app and game playback and never opens the microphone. Sound from other apps may be included even when you share a single app. Turn off **Include Sound** or decline the permission to share video only. Android 8 and 9 share video only. Apps can block audio capture, and protected video may appear black.

### Photos and videos

Choose **Cast Photo or Video** and pick one item. You can also open your gallery, select **Share → GuyStation**, choose a receiver and tap **Cast Shared Photo** or **Cast Shared Video**.

Keep GuyStation open in the foreground. The phone decodes the selected file and streams it directly without uploading a copy to the station or granting access to your whole gallery. Formats depend on Android System WebView. The stream is limited to 1920 pixels on the longer side and up to 30 frames per second. You can pause or seek on the phone. Casting ends when the video finishes.

### YouTube

In YouTube, tap **Share → GuyStation**. The station plays the link in picture-in-picture using the same game mute setting as the PWA. You can keep using your phone. This works independently of **Receive YouTube**, which enables YouTube’s own Cast button.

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
