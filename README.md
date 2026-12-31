![GuyStation Logo](https://raw.githubusercontent.com/jamesgrams/guystation/master/assets/logo.png)

[![Stargazers repo roster for @jamesgrams/guystation](https://reporoster.com/stars/jamesgrams/guystation)](https://github.com/jamesgrams/guystation/stargazers)
[![Forkers repo roster for @jamesgrams/guystation](https://reporoster.com/forks/jamesgrams/guystation)](https://github.com/jamesgrams/guystation/network/members)

# GuyStation
https://guystation.net

An Emulator Hub for Ubuntu. This is a small frontend for emulators designed to be easily installable and accessible. In addition to having several emulators, GuyStation's major highlights include the ability to stream games to and access the menu from any device on the same network, the ability create seperate save files for the same game (designed for Pokémon :)), a media player that lets you play music or videos on any device on the same network, and an internet browser that can be controlled remotely.

## Overview Video
[![GuyStation Overview Video](https://img.youtube.com/vi/Zykq1mJrGgM/0.jpg)](https://www.youtube.com/watch?v=Zykq1mJrGgM)

## Run
GuyStation is designed to run on Ubuntu (working on version 18.04) and to basically be the sole purpose of the machine. The steps to get it running are as follows:

### Quick
1. Download and run [this script](https://raw.githubusercontent.com/jamesgrams/guystation/master/scripts/setup.sh) on Ubuntu 18.04.
2. Restart your computer, and GuyStation should boot automatically.
3. Read the [Short Summary]('#short-summary') Section of [Emulator Specific Setup]('#emulator-specific-setup') and complete the few setup steps listed.
4. Connect and setup any controllers or other devices that you want to use to control the emulators. 
5. Add games and have fun! You should be able to access the GuyStation frontend on any device within the same network by going to the IP that GuyStation displays in your browser.

### Full Build
1. Clone this repository into your home directory
2. `cd` into this repository
3. Run `./scripts/setup.sh complete` (don't run as root).
4. Read the [Short Summary]('#short-summary') Section of [Emulator Specific Setup]('#emulator-specific-setup') and complete the few setup steps listed.
5. Optionally get an register a Twitch developer application for GuyStation and set the `GUYSTATION_IGDB_CLIENT_ID` and `GUYSTATION_IGDB_CLIENT_SECRET` environment variables. See the Extras section for more info.
6. Restart your computer, and GuyStation should boot automatically.
7. Connect and setup any controllers or other devices that you want to use to control the emulators. 
8. Add games and have fun! You should be able to access the GuyStation frontend on any device within the same network by going to the IP that GuyStation displays in your browser.

Quick and Full Build both install Steam and configure its controller settings. Follow the [Steam sign-in steps](#steam) on each station that will play Steam games.

On an existing installation, run these commands after updating, then restart GuyStation.

```sh
cd ~/guystation
sudo apt install unar libx11-dev libxi-dev libxtst-dev libxext-dev libxcomposite-dev libxinerama-dev libxrandr-dev
sudo apt install udev cdparanoia lsdvd handbrake-cli ffmpeg gcc-multilib
sudo apt install --no-install-recommends fluidsynth timgm6mb-soundfont
if [ -d node_modules/.guystation ] && [ ! -w node_modules/.guystation ]; then
    sudo chown "$(id -u):$(id -g)" node_modules/.guystation
fi
npm install
sh scripts/install-youtube.sh
```

Use `npm install` to keep the local Switch 2 and Shadow Launch files in `node_modules/.guystation`. GuyStation uses the installed Google Chrome. To use `--chromium`, install Chromium or set `CHROMIUM_BIN` to its executable.

Open **More → Power Options** and choose a **Device**. It starts on the window you're using. **Enter Fullscreen** and **Exit Fullscreen** control the selected window. Some browsers require a tap on **Enter Fullscreen** on that device. If you entered fullscreen with **F11**, use **F11** again to leave it.

## Supported Systems
* DOS
* Game Boy
* Game Boy Color
* Game Boy Advance
* NES
* Nintendo DS
* Nintendo 3DS
* Nintendo 64
* Nintendo GameCube
* Wii
* PC
* PlayStation 1
* PlayStation 2
* PSP
* Sega Genesis
* SNES
* Steam (installed games and demos)

## Extras

* **Screensaver** — After five minutes on an idle menu, Cocoa drives a train carrying covers and screenshots from your library. Press a controller button or key, move the mouse, or tap to return to the same selection. Open **More → Power Options → Settings → Browser → Screensaver** to preview it, change the delay, or turn it off for this browser.
* **Bookshelf view** is the default. Move left or right through a shelf and up or down between systems. Scrolling or swiping vertically selects the next or previous system and centers its shelf. Each shelf opens at its saved game and keeps your place when you switch systems. On a touchscreen, drag across the covers or flick to scroll farther. When scrolling stops, the nearest cover snaps into place. Swipe past the first or last cover to wrap to the other end of the shelf. Tap the highlighted game to launch it, or tap a highlighted folder to expand or collapse it. Clicking or tapping a different cover highlights it and shows its title, current save, and playtime where available. Enter or A opens the selected item. A lighter background groups each open folder’s contents. Nested folders use progressively lighter shades. When artwork is missing, a cartoon animal or website icon rides in a train that matches the cover background. The system, title, and folder path keep each cover consistent in search and Recent. To use the carousel, enable **Classic View** under **More → Power Options → Settings**. Each browser remembers its view and open folders.
* **GuyStation Media remote** — Open **More → Remotes → GuyStation Media** on another device. The arrows and **OK** send arrow keys and Enter to the station’s menu, active game, Browser tab, or media player. Tap the keyboard icon to send individual keys. To enter text in a menu or Browser field, focus the field and choose **Text**, then **Send**. When you minimize media, the arrows navigate the menu and the playback and volume buttons still control the player.
    * To control another GuyStation page, choose **+ → GuyStation Media**, name the remote, and enter that device’s IP address. The same form on the receiving device shows its address as seen by GuyStation. Each address gets one remote, and every connected GuyStation page at that address responds. Keep the page open and close its Remotes dialog. The keyboard and Air Mouse work inside the page. Separate browser tabs opened to other websites are outside its control.
    * If multiple devices share a proxy address, use the direct LAN address of GuyStation on the receiving devices. If you run a trusted reverse proxy on another host, you can set `GUYSTATION_REMOTE_PROXY` to its IP address when starting GuyStation so it uses the client address that proxy appends to `X-Forwarded-For`.
    * For **Air Mouse**, open GuyStation over HTTPS on your phone and allow motion access when prompted. Point the top of the phone toward the TV and turn your wrist to move the pointer. Tap the pad to click or hold a finger on it while you reposition your phone. You can also swipe on the pad, including over HTTP or without a gyroscope. Choose **Exit Air Mouse** to bring back the arrows.
* **TV remotes** — Turn the TV on, open Cocoa’s menu and click the remote icon under **More**. Choose the TV type and enter its local IP address. Use **+** for another TV. The GuyStation server stores pairing details and sends all commands to the TV. Your phone only needs to reach GuyStation. All browsers share the remote list, and each remembers its last remote and controller wake setting.
    * **Roku TV** — Enable **Control by mobile apps** under **Settings → System → Advanced system settings** and **Fast TV Start** under **System → Power**.
    * **Samsung TV (Tizen)** — Enter the TV’s local IP address while it’s on and choose **Allow** on the TV. Under **Network → Expert Settings**, enable **IP Remote** if available and **Power On with Mobile** for wake. If wake fails, check the MAC address under **Edit Remote**. Choose **Pair Again** if permission was revoked. Older models that require a PIN aren’t supported.
    * **Samsung The Frame** — Leave Art Mode and pair as above. For full power control on supported models, open **Edit Remote → Pair Power** and accept the second prompt on the TV. Use **TV / Art** to switch between artwork and TV while the panel is on. To resume the last input, turn off **Start with Smart Hub Home** under the TV’s **Start Screen Options**. Without power pairing, **Power Off** may switch to artwork. Save the TV's MAC address for wake from deep standby.
    * **LG webOS** — Accept the prompt on the TV. Enable **Turn On via Wi-Fi** under **General → Mobile TV On** or **TV On With Mobile**. Some models use **Wake on LAN** instead. If the TV stays offline, check that **Edit Remote** shows the MAC address of the TV’s active Wi-Fi or Ethernet connection. GuyStation retries wake on both common UDP ports. On Linux it also sends wake packets directly to the saved MAC address, even if the sleeping TV no longer answers address lookups. This uses Python 3 and requires raw socket access. Some models need Ethernet for network wake.
    * **Sony BRAVIA** — Enable IP control with a pre-shared key, enter that key in GuyStation and enable **Remote Start**.
    * Under **Power Options → Settings → Browser**, choose a remote for **Wake TV on Controller Press** and click **Update**. With GuyStation open, a button press on any gamepad connected to that browser can wake the TV. On the server, connecting a Bluetooth controller also counts so the first press can wake both devices. Choose **Off** to disable it. Wake-on-LAN requires the TV and GuyStation server to share a subnet.
    * **Power Off TV When All Controllers Disconnect** lets each browser choose a TV to turn off after its last local controller disconnects. It defaults to **Off** and works independently of the wake setting. A quick reconnect cancels the power-off.
    * With **Remote Mode** enabled on a connected device, press **Select + R** (Minus + right shoulder) together on one controller to turn off the TV. The shortcut uses the disconnect TV if set, otherwise it uses the wake TV. It works without AntiMicro and leaves automatic shutoff disabled if you chose **Off**.
* **Recent** is the first shelf on every device. It shows the last 20 items launched across all systems, including websites and media opened on a connected device. Launching an item again moves it to the top. Search shows each item in its original system, and changing the menu sort keeps Recent in launch order.
* **Players** — Select the profile icon in the top-right corner to add or switch players. With a controller, press **X**, then **Y**, and choose **Players**. **Default** keeps your existing saves and playtime. Each player has separate GuyStation save slots, screenshots, playtime, media positions, Recent and Favorites. Steam, PC and DOS still manage their own saves.
    * Each browser follows the player on GuyStation until you choose **Switch Player** or **Keep on This Device**. Your choice survives restarts. Choose **Follow GuyStation** to use the server’s player again. Samba stations share the storage station’s players.
    * You can play on the TV and use Shadow Launch under a different profile at the same time. A running game keeps the saves and playtime of the player who launched it, even when another device joins or resumes it. Quit the TV game before changing the TV's player.
    * In **Add Player** or **Edit Player**, use **Choose Icon** to pick a train animal or restore the default icon. **Upload Photo** previews a square crop and saves only the thumbnail with the profile.
    * Select an item and press the star under **Game** to add or remove it from **Favorites**. The shelf appears with your first favorite.
    * Set a **Parent PIN**, then use **Edit Player** to choose which systems appear and can launch. Leaving a restricted player or editing players requires the PIN. These are GuyStation menu controls. Keep the server on a trusted network.
* **Save History** — GuyStation keeps up to 10 distinct versions of each emulator save slot, checking at launch and exit on the TV and in Shadow Launch. Quit the game, open **Save → Change Save**, choose the slot, then select **Save History** to restore a version. Restoring backs up your current progress, keeps screenshots and clears the slot's Quick Resume. Deleting a slot also deletes its history.
* **Quick Resume** — For TV games on GBA (`.gba`), SNES (`.smc`, `.sfc`) and N64 (`.n64`, `.v64`, `.z64`), press **Home** and choose **Save → Quick Resume → Suspend Game**. GuyStation verifies the state before quitting. You can suspend several games and pick one from the same menu to **Resume**. Each active save keeps one snapshot until you replace or discard it. Existing emulator states or custom shortcuts can prevent suspension.
* **Per-game controls** — Select a game and open **More → Joypad Configuration → EZ Config**. Choose the controller port, **Game Profile** and optional **Wii Extension**, then press **Save for Game**. Your choice applies on the next TV or Shadow launch for that player in this browser. Choose **Default** to use your usual settings again.
* Internet Browser - you can remotely control a browser running on your GuyStation
    * You can control remotely by opening the menu and clicking the globe icon under "More".
    * Note: It is recommended to close the Browser controls when not using them (this will turn off streaming and help with speeds).
    * You can add games to the browser. If you add a URL, the opening that game will open the URL. If you select a file, it should be a JSON file with a key for `siteUrl` with a url as the value. In addition, you can optionally include a `script` key with an array of strings. Each string should contain JavaScipt that will be run three seconds apart on the page once it is opened (if they fail, they will be run again up to four times). For example:
        ```
        {
            "siteUrl": "https://google.com",
            "script": [
                "document.querySelector('input').click()",
                "document.querySelector('input').value = 'Test'"
            ]
        }
        ```
    * The file `helper/browser-scripts/stream.json` can be added as a browser game. Opening it in GuyStation will take you to a page that will stream connected user media. You can use this if you have a capture device on your GuyStation machine. You will be able to play HDMI/AV content such as another video game system through GuyStation and thus stream that to another device if you like.
        * **Switch 2 controller forwarding** advertises one Pro Controller per connected gamepad, up to one per configured outgoing Bluetooth Classic adapter. Your Wii U pads can share the normal GuyStation Bluetooth adapter. For the first pairing, open **Stream** on the server and **Controllers → Change Grip/Order** on the Switch 2. Each player presses **L + R** on their own pad, including pads forwarded by a screencast client. On later visits, use **L + R** in Stream with the console awake. If it does not reconnect, open **Change Grip/Order** again. Tap **Home** once for the Switch HOME menu, hold it for quick settings, or double-tap within half a second to return everyone to GuyStation. Closing Stream releases the outgoing adapters.
        * Setup requires x86-64 Ubuntu with KVM. The tested spare adapter is a CSR `0a12:0001`. Identify the spare and normal USB ports with `ls -l /sys/class/bluetooth` before and after plugging in the spare. Install `bluez python3-dbus build-essential pkg-config libdbus-1-dev libgirepository1.0-dev libcairo2-dev kmod cpio ubuntu-keyring` and Python 3.11 with development headers and venv support, or use [uv](https://docs.astral.sh/uv/getting-started/installation/) available to `sudo` to supply Python. From the GuyStation directory run `sudo sh scripts/setup-switch2.sh SWITCH_USB_PORT NORMAL_USB_PORT` (for example `1-1.2 3-4`). To upgrade an older controller setup, rerun the same command and pair once to save the console. Keep the adapters in their configured ports.
        * For multiplayer, append the USB ports of any additional outgoing adapters after the normal port, e.g. `sudo sh scripts/setup-switch2.sh FIRST_SWITCH_PORT NORMAL_PORT SECOND_SWITCH_PORT`. Each outgoing adapter needs its own Bluetooth address.
    * The file `helper/browser-scripts/stream-remote.json` can be used as a browser game to pull up a stream on another guystation. Just be sure to set the url to the right IP address. Make sure the regular stream is called `Stream` if you use this script.
    * Set up Browser controls in EZ Config. Click a text field with **A**, then press **X** to open GuyStation’s keyboard. Use the D-pad or left stick to move, **A** to type, **X** to delete, **Y** for a space and **L/R** to move the cursor. **Start** applies the text and **B** cancels. Choose **Enter** to submit a search or form. With no field selected, **X** lets you search the web or open an address.
    * To type from another device, open **More → Browser Control**, click a field in the preview, enter your text under **Text** and choose **Send Text**.
    * If you paste a URL into the Search bar, GuyStation will open that URL.
* Media - you can play media files or stream them to any device using the GuyStation web interface. Playback starts fullscreen on the server and desktop browsers. Phones and tablets start inline.
    * To copy a disc you have permission to use, insert it in GuyStation, open **Add Game**, select **Media** and click **Take From Disc**. Choose a DVD title or CD track by number and duration. Edit the name and click **Add Game**. Repeat for other tracks. To replace a track or retry a failed copy, choose **Update Game → Take From Disc**. GuyStation saves DVD video as MP4 and audio as lossless FLAC. Use an unencrypted DVD-Video disc.
    * Leave the disc in until the progress on the shelf finishes. You can keep using GuyStation or close the browser. **Delete Game** cancels the import and deletes the item. In Samba mode, use the drive on the station that stores the games.
    * You add a media file just like a game. Upload the audio/video file as the ROM file.
    * You can access media remotely by opening the menu and clicking the CD icon under "More".
    * You can also create playlists by selecting the playlist type when adding a game to media and selecting tracks that you want to include.
    * Note: if you accidently move a game under media, your save files are safe! Just move the game to the correct console, and your save files will be there.
    * To import a video you have permission to download, choose **Media → Add Game** and paste a direct file link or a single YouTube video link into **Rom URL**. GuyStation saves the file without the source URL. YouTube imports require `yt-dlp`, Deno and FFmpeg, installed by setup or by running `sh scripts/install-youtube.sh` on an existing station.
* Screenshots - you can view the screenshots for a game (or folder) by opening the menu and clicking the CD icon under "More".
* Streaming - you can stream the screen to any web capable device. GuyStation automatically requests low-latency playback.
    * **Launch On** — Hold a cover, title, **Launch** or **Shadow Launch** for half a second and choose a screen. **Use Device Launch** works like opening the game on that screen, even while another game is running. The destination’s **Require Quit** setting still applies. Remote Mode opens eligible Browser and Media items locally and takes priority over Shadow Mode. For a specific launch method, choose **Screencast** or **Shadow Launch**. The TV launches directly. Each screen uses its own player, EZ Config autoloads and controller count.
    * **Home On** — Hold Cocoa’s **Home** button and choose a screen to return to its menu. Choosing **GuyStation** pauses the game on the server. Choosing a Screencast viewer disconnects that viewer. On a Shadow game, the usual Player 1 and guest rules below apply. For local Browser tabs, pair GuyStation Remote Extension 0.1.4 or later. Rename screens in **Messages → Cast**.
    * **Running Management** — Hold Cocoa’s **Stop** button or open **More → Power Options → Running Management** to see games running on GuyStation, Shadow games, local Media and linked Remote Mode Browser tabs. Choose **Resume** to continue a paused Shadow game on this screen. Choose **Open** to return to the game on GuyStation or to join or take over an active Shadow game. **Quit** ends one item on the named screen. **Quit All Shadow Games** only ends Shadow games. When using a controller, highlight either Cocoa button and hold **A**.
    * **Shadow Launch** lets different devices play different games while someone plays on the TV. Select a game on a remote device and click the moon in Cocoa's **Game** menu. A moon marks each Shadow game, and a gamepad marks the TV game.
        * **Playing together** — Connect the gamepads to each device showing the game. Under **Joypad Configuration → Virtual Controller Configuration**, set **Virtual Controllers** to **Auto** or choose a count and press **Save Virtual**. Start the game on one device. On each other device, select the same game, click the moon and choose **Join**.
            * For two people sharing a TV and a friend playing remotely, set the TV's browser to **2** and the friend's browser to **1**. The TV gets Players 1 and 2. Your friend gets Player 3.
            * Each device can request up to four controllers. All devices share the game's player limit. Shadow assigns free slots without moving existing players and shows your player numbers in the viewer. Each Shadow game has its own slots, independent of regular Screencast and other Shadow games.
            * NES, SNES, Nintendo 64, GameCube and Wii support up to four players in compatible games. Genesis, PlayStation and PlayStation 2 support two. Other Shadow systems support one.
            * **Auto** picks up new gamepads during play and holds their slots if they disconnect. A fixed count reserves that many available slots even if fewer gamepads are connected. **0** disables physical gamepads. The keyboard and touch controls always use the device's first slot.
            * On a guest device, **Home** or **Leave Game** frees all of that device's slots. On the device with Player 1, **Home** or closing the Shadow window pauses the game and disconnects guests. Guests can join again once someone resumes. If Player 1 loses the connection during play, there's a five-minute window to reconnect or resume from another device.
        * Choose **Resume** to take over as Player 1. This disconnects the previous players. Anyone can select the game and click the moon to **Resume** or **Quit Shadow** for everyone, including from the TV.
        * When opening another game, choose **Keep & Launch** to leave the previous game paused or **Quit & Launch** to end it for everyone. **Require Quit** makes you quit manually before switching.
        * Anyone can open **Running Management** from the Shadow resume and game switching dialogs, even after refreshing the page.
        * To launch in Shadow by default, turn on **Shadow Mode** under **Power Options → Settings → Browser** or **Screencast → Toggle Options**. In the menu, press **Escape** or controller **Home** to highlight the most recent game this browser launched or resumed that's still running. Double-tap within half a second or hold for 2.5 seconds to open **Running Management**. **Remote Mode** still opens eligible Browser and Media items locally first. Use the rocket to launch on GuyStation.
        * Shadow Launch uses the launching browser's **EZ Config** profiles for each player, including per-game settings and Wii attachments. Joining or resuming keeps those mappings. Shadow also copies compatible graphics, audio and gameplay settings at launch. Quit and relaunch the game to pick up changes.
        * Keyboard controls fall back to the server's **Virtual Keyboard** profile. By default, the arrows move the left stick, **I/J/K/L** control the D-pad, **T/F/G/H** move the right stick, and **1/2** are the triggers. On systems with only a D-pad, both the arrows and **I/J/K/L** work.
        * There's no fixed limit on Shadow games. Each emulator can only run one game at a time across the TV and all Shadow games, even when paused. GameCube and Wii share Dolphin. Browser and Media can run several different titles at once. The local Stream page uses the regular launcher.
        * **PC and DOS** can run alongside each other. Windows games use the station's Wine installation and saved discs. DOSBox and portable games can write saves in their own game folder. Some older Windows games need a regular launch for MIDI music.
            * These systems use the keyboard and mouse directly. On a controller, move the pointer with the left stick and click with **A** or **B**. The D-pad sends arrow keys, **Start** sends Enter, **Select** sends Escape, **X** sends Space and **Y** sends Ctrl. Press **Escape** once in the game or twice within half a second to return Home.
        * Your game uses its selected save. The remote controller, audio and video stay separate from the TV. Stick directions use keyboard bindings. Browser shares the station's Chrome profile and sign-ins in a separate window. Links open in that window, so sites that require pop-ups may behave differently. Browser Shadow Launch and Browser PiP on other screens use a bundled Chrome helper that captures only the chosen tab. Use a current Chrome or Chromium with local extensions allowed. GuyStation loads the helper automatically.
        * Steam support is experimental and works on one screen at a time. Games bundled with Linux ScummVM and the Linux version of Undertale run directly with their local saves. Steam Input, achievements and Steam Cloud sync are unavailable during Shadow Launch. Use the rocket for other Steam games.
            * In ScummVM, move the pointer with the left stick, click with **A**, and press **Select** to skip an intro. **Start** opens the ScummVM menu. In games that use the **L** and **S** keys, the left shoulder opens Load and the right shoulder opens Save.
        * For existing installations, install `bubblewrap` on the server with `sudo apt install bubblewrap`. Shadow Launch also uses the packages in **Screen sharing without a monitor**.
        * GameCube, Wii, Nintendo 64, DS, 3DS, PSP, PS2, PC and DOSBox can use the server's GPU through [VirtualGL](https://github.com/VirtualGL/virtualgl/releases/tag/3.1.5). DOSBox uses the GPU for display and scaling. Setup includes VirtualGL on 64-bit x86 systems. On an older station, run `sh scripts/install-shadow-graphics.sh` from the GuyStation directory and restart GuyStation. This also installs the 32-bit support needed for PS2 and Windows games. If the graphics check fails, Shadow Launch uses software rendering.
    * Open GuyStation's IP address on the device you want to stream to and click the monitor icon under **More**. On desktop, GuyStation requests **Fullscreen** the first time. The monitor button selects **Fit to window**, which keeps the video's proportions. The four-arrow button selects **Stretch to window**, which stretches the video to fill the window. Press Escape to leave fullscreen or click **X** to return to the preview. Each browser remembers the last desktop view separately for Screencast and Shadow Launch.
    * Keyboard input, gamepad input, mouse clicks, and mouse wheel scrolling are forwarded to GuyStation while streaming. Scroll over the video to scroll the host window under the pointer. Escape can leave fullscreen on the viewer. When forwarded to GuyStation, it returns Home or uses the menu’s usual shortcuts while keeping the server window in its current mode.
        * For regular **Screencast**, each browser can connect up to four virtual controllers to the TV. For two players on separate devices, set **Virtual Controllers** to **1** on each. For two gamepads on the same device, choose **2** or **Auto**. The emulator's controller settings and other controllers already connected to the TV can affect player order.
            * **Auto** connects up to four controllers as the browser detects them, including during a screencast. On touch devices it keeps at least one port for the on-screen controls.
                * If a connected controller hasn't appeared yet, press a button on it with GuyStation focused. For emulators that only detect controllers at startup, do this before launching the game.
        * In **Virtual Controller Configuration**, **Virtual Controllers** sets how many gamepads this browser connects. **Controller** selects which local gamepad's buttons and axes you're editing. For example, if you join a Shadow game as Player 3 with one gamepad, edit **Controller 1**. Press **Save Virtual** before switching to another controller. This browser remembers each mapping for both Screencast and Shadow Launch.
        * In regular **Screencast**, all viewers share the server keyboard. Two people playing by keyboard need separate key bindings in the emulator. In **Shadow Launch**, each browser's keyboard controls its first assigned player, so people on different devices can use the same keys. The **Controller** dropdown has no effect on keyboard input.
    * On mobile, you can add keyboard and gamepad buttons to the fullscreen touch layout. The gamepad choices are listed in button order. For example, **A** maps to button 0.
        * Choose **Right Click** in the button dropdown. Hold it while tapping or dragging on the video with another finger to use the right mouse button. This works in both Screencast and Shadow Launch.
        * Tap **Escape** once to return Home from most games, including the local **Stream** page. In **Windows (Wine), DOS, and Steam**, the first tap goes to the game. Tap twice within half a second to return Home.
        * To play on the TV with your phone as a controller, choose **Controller Only** beside **Toggle Options** in the Screencast preview. If touch controls are already open, tap **X** first. The app and mobile browsers use your existing touch layout and pause audio and video for your device only. Tap **X** to return to the preview.
        * The keyboard choices include Home, End, Page Up, Page Down, Insert, Delete, Print Screen (`PrtSc`), and the numeric keypad. Use `NumLk` to switch the host keypad between digits and navigation.
        * **Speed Up** appears in the Screencast and Shadow Launch previews for supported games. On desktop, enable **Settings → Browser → Speed Overlay** to keep the button on the video in Fit, Stretch and Fullscreen for both viewers. To add it to the mobile fullscreen layout, tap the pencil, then tap an empty spot with the **+** tool selected. Switch to the keyboard tool, choose **Speed Up** for the new button and tap the checkmark.
        * Tap the fast-forward button to toggle turbo. NES cycles through 1×, 2× and 4×, and Genesis also offers 3×. Actual speed depends on the game and hardware. The button stays hidden during play when no compatible shortcut is available. Only Player 1 controls Shadow speed. Going Home or disconnecting the screencast that enabled it restores normal speed.
        * To move the video or a button, tap the pencil, then tap the tool beside it until it shows four arrows. Drag the video or button into place and tap the checkmark. This browser remembers the layout for each screen size.
        * On mobile, enable **Touch Haptics** in the Screencast or Shadow Launch preview. Tap **X** to return to the preview from the touch controls. You can also use **Power Options → Settings → Browser → Touch Haptics** and tap **Update**. This preference applies only to this browser.
    * Additionally, GuyStation comes with an EZ config profile for this virtual controller. Autoloading this profile on clients where you will use the virtual controller will simplify controller mappings. If you map button 2 on your controller to button 0 on the GuyStation virtual controller, pressing button 0 will result in an A press, as indicated in the virtual controller configuration. Otherwise, it might not.
    * Enable **Remote Mode** under **Power Options → Settings → Browser** or **Screencast → Toggle Options**. Each browser remembers Remote Mode and Shadow Mode separately. For public Browser links and Media items, click to open on your device or press **Space** to launch on GuyStation and watch the screencast. Local Browser links such as **Stream** keep their regular controls. Click to launch on GuyStation or press **Space** to open on your device. The rocket launches on GuyStation and the CD opens on your device.
    * To close a local Remote Mode item and return to the menu, hold the controller’s Home button for 2.5 seconds or tap it twice within half a second. Browser items need the paired GuyStation Remote Extension for this shortcut. You can also use Escape. In native fullscreen, Chromium may use its first tap to leave fullscreen, so hold Escape or double-tap once back in the window.
    * With both modes on, eligible Browser and Media items still open locally and other supported games use Shadow Launch. For games launched on the TV, Remote Mode automatically opens a screencast on non-touch clients. A screencast opened by Remote Mode closes when you quit the game.
    * Once you are streaming GuyStation, you can also opt to forward the stream to an RTMP ingest endpoint as well (e.g. Twitch). Simply enter the url in RTMP URL text box, visible after clicking "Toggle Options". Then, click "Start RTMP".
    * GuyStation has the option to automatically update your Twitch Stream Name and Category.
        * There are a few things you need to do to allow Twitch to access your account. First, you need to set up an application on Twitch's developer site (See below for more on this and how to get your client ID).
        * Next, you need to visit this URL in your browser: `https://id.twitch.tv/oauth2/authorize?client_id=<your client id>&scope=user:edit:broadcast&response_type=code&redirect_uri=http://localhost` replacing `<your client id>` appropriately. This will allow GuyStation access to your Twitch.
        * After clicking allow, you will be redirected to a page with a URL similar to `http://localhost/?code=dsagfsdgasgfgs&scope=user%3Aedit%3Abroadcast`.
        * Copy the value for code in the url (in the above example, it is `dsagfsdgasgfgs`).
        * Next, you need to set the set the environment variables `GUYSTATION_IGDB_CLIENT_ID, GUYSTATION_IGDB_CLIENT_SECRET, and GUYSTATION_TWITCH_CODE` in `/etc/environment`. The first two are described in more detail below. The last variable, `GUYSTATION_TWITCH_CODE` should be the value of the code you copied.
        * After this, you need to restart GuyStation. GuyStation will now be able to communicate with Twitch.
        * To remove this functionality, delete the file `~/guystation/twitch.json`, delete the `GUYSTATION_TWITCH_CODE` environment variable, and restart.
    * You can also set a custom Twitch Stream name and game under "Toggle Options" using the Twitch name and game inputs and "Set Info" button.
        * To go back to having GuyStation autoset the name, simply submit with a blank value.
* In **More → Power Options**, **Restart GuyStation** restarts the server when **GuyStation** is selected. For any other device, it reloads that browser page. **Update GuyStation** and **Reboot Machine** appear only when you select the server.
* In **Settings**, the **Browser** preferences apply to the current browser and the **System** preferences apply to the whole station. Choose **Update** to save your changes.
    * **Require Quit** asks you to quit before switching games. It applies separately to the TV and Shadow Launch. You can still resume a game or use Remote Mode to open a Browser link or play Media on your own device. The setting is off by default, and each browser remembers its own choice.
    * Use **Windowed** to open GuyStation in a window.
    * Check **Dedicated Menu Window** to open the server menu in its own window. Browser games and links from that menu follow the **Windowed** setting. Leave **Dedicated Menu Window** unchecked for the original Chrome menu and its PiP tab. Click **Update** and restart GuyStation to switch. GuyStation remembers your choice after a reboot.
    * You can set a game to automatically open when the webcam input changes here too. This is useful if you have a capture card and want to start GuyStation stream. If a game is started with motion detection, it will automatically close after 5 minutes of idle motion as well.
* GuyStation has IGDB integration to display information about games. To display information, you must first generate a client ID and secret by creating an application on Twitch's developer site (Twitch owns IGDB). For information on how to do this, see [here](https://api-docs.igdb.com/#about). Then, you must set the environment variables, GUYSTATION_IGDB_CLIENT_ID and GUYSTATION_IGDB_CLIENT_SECRET, to these values. The easiest way to do this is to add the lines `GUYSTATION_IGDB_CLIENT_ID=<client id>` and `GUYSTATION_IGDB_CLIENT_SECRET=<client secret>` to `/etc/environment`. After a system reboot, GuyStation should start fetching game metadata. It matches titles and alternate names on the game’s platform, favors official releases over similarly named ROM hacks, and uses cover art, release dates and rating counts to help choose between matches.
* For movie and series posters, set `GUYSTATION_TMDB_READ_TOKEN` in the server's `/etc/environment` to your [TMDB API Read Access Token](https://www.themoviedb.org/settings/api) and reboot. **Media** searches by the item's name only when the file contains video longer than 10 minutes. Audio files, including those with embedded cover art, are skipped. A year in parentheses, such as `The Lion King (2019)`, narrows the match. **Browser** checks for a supported streaming title link or YouTube search first. Exact titles take priority, and Browser favors a series when a link could be either a show or a movie. For same-title productions, GuyStation ranks usable artwork, release dates, audience vote counts, synopses, and TMDB popularity. GuyStation skips tied matches. The server caches the results for its clients. For ordinary websites, it sends only the public hostname to Google’s favicon service and caches the available icon. Website icons work without a TMDB token.
* **PC** uses Wine. Add an EXE or MSI and launch it to install the game. GuyStation looks for new and updated programs under `drive_c`, including publisher folders outside Program Files. It checks Start Menu and desktop shortcuts and favors the game over demos and setup utilities.
    * For older WinG and palette-based GDI games, GuyStation detects a centered picture with a solid border and enlarges it while preserving its proportions. Mouse clicks follow the picture in both regular play and Shadow Launch.
    * GuyStation starts FluidSynth for games that use MIDI. For supported disc games it detects resolution switches, audio buffering needs and CD data paths from the installed program and saved disc. If necessary, `"wineAudioLatencyMs": 60` and `"wineUseDesktopSize": true` in the game's `metadata.json` override the automatic choices. Only enable the size option for games that accept `/width` and `/height`.
    * For a Windows CD or DVD, choose **Add Game → PC → Take From Disc**. To refresh an existing copy, choose **Update Game → Take From Disc**. This keeps the name, folder, saves and play history. Once a new game finishes copying, remove the disc and launch the game to run its installer. GuyStation presents the saved files and volume label to Wine as a CD drive on every launch. ISO 9660 and Joliet data discs are supported. Games that check physical copy protection or play separate CD audio tracks may still require the original disc.
    * Some older games use a separate fullscreen display to keep the TV at its normal resolution. Setup installs Xephyr and 32-bit VirtualGL for GPU acceleration. If the GPU check fails, the game uses software rendering.
    * GuyStation gives 16-bit Windows disc installers a separate Windows 95 Wine prefix on each station. Setup builds optional WineHQ 8.0.1 modules for a scaled 640×480 display in 256-color games and for games that stream audio with the Miles Sound System. GuyStation selects them automatically. On an existing installation with that version, run `sudo apt install xvfb openbox libsdl2-dev libxtst-dev libxfixes-dev gcc-mingw-w64-i686 patch xz-utils`, then `sh scripts/build-native.sh` and `sh scripts/install-wine-legacy.sh` from the GuyStation directory.
    * Some older InstallShield setup programs report “Not enough memory” on modern PCs. GuyStation reports 512 MB to these installers. The installed game uses the usual memory settings.
    * If it picks the wrong executable, select a different one under **Update Game** or enter its absolute Linux path in **Rom URL**. PC games manage their own saves and controls.
    * For a multi-file PC or DOS game, upload a ZIP or enter its direct download link. GuyStation keeps the companion files together, including nested folders. Choose another executable in **Update Game** if needed. DOS games can also start from COM and BAT files.
* Picture-in-Picture Mode
    * Open **More → Picture in Picture** and choose **PiP To**. **GuyStation** is the default. You can also select **This Device** on a client or another screen with GuyStation open. Rename devices under **Messages → Cast**.
    * Paste a video page URL and click **Apply**. For a highlighted Browser game, **Use Browser** starts the saved page and its playback script. For a Media file, choose **Use Media → Apply**.
    * **Share → GuyStation** opens Picture in Picture with the shared link filled in. Choose **PiP To**, select which audio to mute and tap **Apply**. Use the expand button to toggle fullscreen. If you have another viewer or form open, the link waits until you return to the menu.
    * On a client, the video floats over the menu, Shadow Launch, Screencast, Media or a live Cast. You can keep playing in fullscreen or fit-to-window mode. If the browser blocks autoplay, tap the player to start. Drag the floating player to move it. **Pop Out** opens the browser’s own PiP window where supported. Reopen Picture in Picture on the sender to pause, play, expand, mute or stop the video. Keep both devices connected.
    * Media files play directly on the receiver. Browser pages use the station’s Chrome sign-in. Sites that require manual interaction or block video capture may only work on the TV. For Prime Video on the TV, sign in first and press **Play** or **Resume** in the browser window if prompted.
    * To change the audio, leave the URL blank, choose **Mute Game** or **Mute Video**, and click **Apply**. **Stop** restores audio. On the TV you can also mute the game this way without starting a video.
* Messages
    * Open **Cocoa → More → Messages** (the envelope) to chat. Web links open in a new tab.
    * Hold **Walkie Talkie** to speak live to connected listeners. Release to stop. One person can speak at a time for up to a minute. GuyStation doesn’t record the audio. To talk, use HTTPS, localhost or the Android app and allow microphone access. Incoming speech plays automatically. To mute it on this browser, uncheck **Power Options → Settings → Browser → Receive Walkie Talkie** and select **Update**. Some browsers require one interaction with the page before allowing audio.
    * Choose **Attach File**, add an optional message and press **Send**. Keep the page open while it uploads. GuyStation sends large files in chunks and checks the station’s available disk space. Select a filename in chat to download it.
    * Messages and files stay on the station across restarts. Choose **Earlier Messages** at the top of chat to go back further. Anyone can choose **Clear History** and confirm to delete the entire conversation and its files for everyone. Copies you’ve downloaded stay on your device.
    * Choose **Cast** to mirror a screen, window or tab to another device with the same GuyStation open. Choose what to share on the sender. When the video is ready, GuyStation switches the receiving screen to the mirror automatically. This pauses a game on the receiving TV or leaves the current viewer on a client. To keep playing while watching a video, use **Picture in Picture**. Rename a browser under **This Device**. A supported desktop browser on HTTPS or localhost can share with optional sound. Mobile browsers can receive a mirror.
    * The [GuyStation Android app](android/README.md) can mirror your screen with optional sound, cast a photo or video, and open YouTube links in picture-in-picture with **Share → GuyStation**. It also adds game shortcuts, lock screen media controls, and widgets for **Recent Games**, **Favorites** and **GuyStation Remote**. Use the gear on each game widget to choose its launch mode. Download the app from your station’s `/app/android` page.
    * To tell several windows apart, open **More → Remotes** or **Power Options** on the receiving screen. The four characters after **This Device** match the code beside its name in Cast, PiP and Launch On. The main code stays in this browser until you clear site data. Additional windows get separate codes that survive a refresh. Use the same GuyStation address and browser profile to keep your code.
    * Either device can stop the mirror.
    * For YouTube, turn on **Messages → Cast → Receive YouTube** once on the TV. Anyone on the same local network can then open YouTube while GuyStation is idle. In the YouTube app on iPhone or Android, tap **Cast → GuyStation**. The TV streams the video directly. On iPhone, allow YouTube access to the local network.
        * If GuyStation doesn’t appear, choose **Open YouTube on GuyStation**. At the sign-in screen you can choose **More options → Watch as guest**. In YouTube’s settings, find **Add a device** or **Link with TV code**. Enter the code under **Cast → Link with TV code** on your phone. This uses YouTube’s TV pairing (DIAL) and doesn’t enable Chromecast or AirPlay for other apps.
* Voice Control
    * You can control GuyStation with your voice by saying "Bumblebee" and then a command.
    * When the microphone finishes listening, GuyStation reads back what it heard through the host speakers. The installer includes Speech Dispatcher and its eSpeak NG voice. On an older installation, you can add them with `sudo apt install speech-dispatcher speech-dispatcher-espeak-ng`.
    * Commands include "play/watch/listen <game>", "stop/quit", "go home", "fullscreen", or "search <term>".
        * "You can also say "play/watch/listen <game> fullscreen" to start a video in fullscreen without having to use two commands.
    * The microphone used will be the one on the GuyStation machine, not your device.
        * The reason for this is that the web speech API is not allowed over http unless using localhost.

## Recommendations
Here are some recommendedations to make your experience better on Ubuntu.
1. Disable screen lock and blank screen timeout in settings
2. Use a Bluetooth adapater and install Bluetooth Manager (`sudo apt-get install blueman`)
    * This is good for initially pariring your controller.
3. For Wii/Wii U Controllers use xwiimote (`sudo apt-get install xwiimote`)
    * In addition, I recommend the Mayflash Wii U Pro Controller Adapter for third party Wii U Pro controllers. I had an afterglow controller that would not work with a regular bluetooth adapter, but it worked great with this. Note that you will need one adapter per controller.
4. For Switch Pro Controllers, they will work out of the box (without a specific driver) with Bluetooth (You have to press the sync button to connect).
    * In March 2019, Google released Switch Pro Controller support for Chrome. However, this locks any other program from using the controller (when `navigator.getGamepads()` is called). So, you will need to use a version of Chrome released before this date if you want to use a Switch Pro Controller. For Chrome 70 and 71, you will need to enable the "Experimental Web Platform features" flag in `chrome://flags` to get screensharing to work.
    * You may need to fix the axes on the Switch Controller. To do so, you can follow [this guide](https://joaorb64.github.io/2018/02/14/Configuring-a-Nintendo-Switch-Pro-Controller-on-Linux.html). I also recommend creating a udev rule to do this every time the controller connects. There are rules that you can use posted in the comments of the guide.
5. To map controller buttons to keyboard keys, use [Antimicro](https://github.com/AntiMicro/antimicro).
    * To build on Ubuntu, in addition to following the instructions in the project's README, you will need the following libraries:
        * `sudo apt-get install libqt4-dev libqt4-dev-bin libqt4-opengl-dev libqtwebkit-dev qt4-linguist-tools qt4-qmake`
    * The configuration for my Wii U Pro Controller can be found in the `/helper` directory.
    * Please note, that Anticicro uses different profiles for different controllers, and as such, you'll need to set one up for the GuyStation virtual controller if you so desire (this controller is available during screencasts).
    * If you are having trouble with Antimicro, I recommend using [AntimicroX](https://github.com/juliagoda/antimicroX). A fork of Antimicro that has been kept up to date and works mostly the same.
6. I sync my saves with Google Drive (Get on Ubuntu with google-drive-ocamlfuse - you'll have to mount as root), so I can play the same game on GuyStation and GBA4iOS (Currently, the Tela fork Beta supports Google Drive). To do this, with GuyStation closed, create a symbolic link from the save file (in the Google Drive mount) to a save file in the GuyStation tree (or the folder containing the save file). See the tree below for more details.
    * Note: the Tela fork will only download your save file if there is no save on your device. As such, you'll only want to turn on Sync when you want to download or upload your save, and you should delete the game from your iPhone before you download. Then, when you turn on sync, Tela will detect the game isn't there and re-download the game and the save.
    * After uploading from Tela, you will have to remount Google Drive or just restart the computer to get the symbolic links to work, since Google Drive will append a suffix to the name to indicate there was a change from another device. There is a helper script located in `/helper/remount_drive.sh` that you can use as a starting point to do this. You might want to map it to a keyboard shortcut and then map some controller keys to that shortcut.
    * To work with Delta and dropbox, all you'll need to do is reimport the save file from Dropbox on Delta after saving on GuyStation. Saving on Delta will automatically update GuyStation. You can use [dbxfs](https://github.com/rianhunter/dbxfs) to mount dropbox and create an autostart entry to mount dropbox on startup. Delta saves are hashed, so you may need to test a little to get the right save.
7. Use unclutter (`sudo apt-get install unclutter` and `unclutter -idle 2 -root`) to hide the mouse after 2 seconds. The settings for unclutter to be run on startup can be found in `/etc/defaults/unclutter`.
8. For Bluetooth Wii U Pro Controllers, the optional helper matches LEDs 1–4 to Linux joystick devices `js0`–`js3`. If `js0` disconnects, a controller still listed as `js1` keeps LED 2. Press **Minus + R** together to disconnect that controller. A controller also disconnects after five minutes with its buttons released and sticks centered.
    * Pair and trust each controller once in Bluetooth Manager using the red **SYNC** button, then connect it while its lights are flashing. After that, tap **A** to reconnect to the station it was paired with.
    * On Ubuntu, run the following from `~/guystation` as your desktop user (the LED rule uses the `plugdev` group):

      ```sh
      sudo apt-get install bluez python3-evdev python3-dbus python3-gi
      sudo install -m 644 helper/80-guystation-wii-u-pro.rules /etc/udev/rules.d/
      sudo udevadm control --reload-rules
      install -Dm644 helper/autostart/controller_connect.desktop "$HOME/.config/autostart/controller_connect.desktop"
      ```

    * Log in again and reconnect the pads, or run `helper/controller_connect.sh` in a terminal to start the helper immediately. Home and screenshot mappings in AntiMicro still work. For a manual disconnect, `helper/controller_disconnect.sh BLUETOOTH_ADDRESS` selects one connected Pro Controller.
9. Disable `apport`, so you don't have to deal with crash menu popups.
10. Several of the programs mentioned above are good to have run on startup. To do this, create a file in `~/.config/autostart/` - the setup script should already set one up for guystation itself.
    * The `/helper/autostart` directory contains example scripts for antimicro (with hidden GUI), google-drice-ocamlfuse, and the controller_connect script.
11. There is a script called `backup_saves.sh` in the `helper` directory that you can edit to copy your savedata to another location on your computer. Personally, I run the script each night in cron and copy the data to my mounted Google Drive.
12. Turn off notifications. You can do this in Ubuntu settings.
13. Disable auto-checking and notifications of new Ubuntu versions in Update Manager. This will prevent update popups.
14. Set the default input/output audio device on login. You can do this by doing the following. Find your output/input device by running `pactl list short sinks` or `pactl list short sources`, respectively. Create an entry in `~/.config/autostart/` similar to `~/.config/autostart/guystation.desktop` to run the command `pactl set-default-sink '<device name>'` or `pactl set-default-source '<device name>'`, respectively. You may have to comment out the line `load-module module-switch-on-connect` in `/etc/pulse/default.pa` as well.
15. On remote Chromium devices, install the [GuyStation Remote Extension](https://github.com/jamesgrams/guystation-remote-extension). Open your GuyStation menu and click the extension icon once to pair it. This enables the Home shortcut for local Remote Mode Browser items. For Browser items with custom launch scripts, also enable **Allow User Scripts** in the extension’s details on Chromium 138 or later. The [Gamepad to Keyboard Mapper](https://github.com/jamesgrams/gamepad-to-keyboard-mapper) can map a controller button to Escape on devices without AntiMicro.
16. Disable the "is ready" popups with `gsettings set org.gnome.desktop.wm.preferences auto-raise 'true'`

## Emulator Specific Setup
To configure controllers in an emulator, select its shelf in Bookshelf view, then click its system name or icon to open the emulator without a game. In Classic view, click the selected system’s icon.

Open **More → Joypad Configuration** to use **EZ Config**. Pick a profile, player and systems, then choose **Apply EZ Config**. To create a profile, select **New Profile**, expand **Controller Inputs**, assign the buttons, enter a name and choose **Save Profile**. The buttons correspond to their positions on a Nintendo Wii U Pro Controller.

If you use a saved **Virtual Remote Keyboard** profile, check **Down** and **Right** under **Controller Inputs**. Some saved mappings assign **K** to both directions.

### Short Summary

You can use EZ Controller Configuration to set up all the emulator's main controls and screenshot key (must be a keyboard key). Beyond that, you may need to change the resolution of Mupen64Plus and set the controller ports you want enabled to have "Plugged" be checked, you will need to provide a bios for PCSX2 and perhaps play with its settings to work well on your machine, and you will need to set the Auto-save SRAM setting to a low number on SNES9x. You may also need to start Citra, BlastEm, and Dolphin once, before EZ config will work. EZ config will update the config file, but you will likely want to launch these emulators without and EZ config, so they can set all their default values. This is essential for screenshots to save as pngs in BlastEm in particular. Taking a look at the known issues section will help too!

Note: EZ controller configuration will save the button mapping and nunchuk/classic controller option (not which controller port) to the server when a profile is saved. The autoload will set the controls for the controller port specified in the "Player" dropdown menu. Additionally, the autoload function will check for any updates to the button mapping on the server prior to setting the controls. EZ config will also set the controller number to use properly (e.g. if a keyboard is player one and a controller player 2, player 2 will use Joypad 1, but if both players are using controllers, player 2 will use Joypad 2). For N64, any joystick binding on a port selects gamepad input. Editing that port’s bindings preserves its device number while it still uses a gamepad. For the other emulators that select one input device per port, the last control set determines the device. Leave a control blank in the EZ Config form to clear its mapping. Citra and DeSmuME save an explicit unbound value. Other emulators can restore a built-in default when a mapping is removed.

### VBA-M (Game Boy Advance)
EZ Config supports F1–F12, Pause, and Scroll Lock as game buttons. When you apply EZ Config, GuyStation removes conflicting VBA-M keyboard shortcuts for the keys you assign. For example, mapping `2` to A disables the `2` window-size shortcut. Reapply an existing profile to fix its bindings. You can restore a removed shortcut in VBA-M's shortcut editor.

This emulator doesn't change the default screenshot key to be Ctrl+S like most others, mainly because you can set the screenshot key to a joystick button and because you can't set multiple simulataneous keys for a button (it would just have to be S). Feel free to set it accordingly when you set up your controller.
Personally, I use the same controller button that I have mappend to Ctrl+S in Antimicro, so the same button takes screenshots in all emulators.

### Desmume (Nintendo DS)
This version of Desmume allows the screenshot key to be mapped.

### Mupen64Plus (Nintendo 64)
You may need to change the Video Plugin for Mupen64Plus. It defaults to `mupen64plus-video-rice.so`, and I changed it to `mupen64plus-video-glide64.so` to work properly on my machine. You can change it in the mupen64 configuration file created after the first time you start Mupen64Plus in `~/.config/mupen64plus/mupen64plus.cfg`.
* I also had to edit the controller configuration. Mupen64Plus is good at autodetecting controllers, but I had to change the Analog Peak, since the analog stick was too sensitive. If you do this, be sure to set the "mode" for the controller to 0, so your settings do not get overwritten.
* You will also want to make sure controllers that you want to recognize as plugged in, are set to plugged in (Settings > Plugins > Input Configure > Check Plugged). This can be done in m64py or the config file.
* This version of Mupen64Plus changes the quit key to F15 rather than Escape (since Escape takes you home) and sets the screenshot key to Ctrl+S by default. Changing the screenshot key to "S" in any settings will actually change it to Ctrl+S.
* GuyStation uses M64Py to edit N64 settings and launches games with Mupen64Plus. The installer and the N64 settings launcher turn off **Enable Video Extension** in M64Py so resizing the editor keeps your game resolution intact. To change the game resolution, use M64Py’s video settings. On an older installation, open the N64 system from the GuyStation menu once before using `m64py` from the command line.
* The best resolution that I have found is 720x576 with aspect set to 2 (stretch). This runs in fullscreen, full-speed, with proper sound. The aspect ratio is an important factor. If it is too high (for me, 1920x1080), games can be very slow, and some games stuggled with sound through HDMI with an aspect ratio of 640x480 in my experience.
    * Regardless, make sure your monitor/tv supports the resolution!
* You can start screen sharing from the menu or during an N64 game. The stream follows the game and menu resolutions as you switch between them.

### Dolphin (Gamecube/Wii)
The version of Dolphin used changes the default screenshot key to Ctrl+S, and the quit key to Delete+F12. This version also labels all game controllers loaded with evdev as `Gamepad`. This allows you to use the same controller configuration for multiple gamepads. I have found the easiest way to connect Wiimotes is to do the following:
* Change the Dolphin controller settings to use a real Wiimote
* DO NOT connect/pair the wiimote to your system using Bluetooth Manager
* Every time you start a Wii game, press the red sync button on your Wiimote to connect.
 * I have found that sometimes it takes several tries to work. Dolphin will disconnect the Bluetooth controller you are using for GuyStation (paired with Bluetooth Manager) when you start it, but you can connect it again easily by pressing a button. I use this controller to go back to GuyStation home if necessary as the Wiimote is completely taken over by Dolphin. The reason I find this is best is because the buttons on the Wiimote don't have much support compared to typical gamepads on Ubuntu (For example, the D-Pad doesn't work). I have also found the Wiimote often successfully connects to Dolphin (with a press of the sync button) right after connecting the seperate controller (the one paired with Bluetooth Manager that connects through `controller_connect.sh` - also just needs a button press).

### PCSX-Reloaded (PlayStation 1)

GuyStation setup installs PCSX-Reloaded and its dependencies. On an older station, run `sh scripts/install-ps1.sh` from your GuyStation folder, then restart GuyStation.

Many games work with the built-in BIOS. If yours needs an original BIOS, put your BIOS dump in `~/.pcsxr/bios/` and click the PS1 icon to select it in the emulator settings.

For BIN/CUE games, zip the CUE sheet with all its tracks. For multi-disc games, put all discs and an M3U playlist in one ZIP. Press F9 then F10 when the game asks for the next disc.

GuyStation prepares a temporary copy of 2048-byte sector images for PCSX-Reloaded. Allow about 15% more free space than the size of those images. The copies are removed when you quit.

### PCSX2 (PS2)
The version of PCSX2 changes the default screenshot key to Ctrl+S. It also changes the default suspend/resume key from Escape to Ctrl+R. In addition, you will have to run PCSX2 once to get it set up first (you can do that by running `/home/*/pcsx2/bin/PCSX2` in the command line). The main configuration you will have to make is providing PS2 BIOS. You can look more into how this can be acheived online.
The configuration options for PCSX2 are extensive. You might want to play around with them to try to get as little lag as possible.

### Citra (3DS)
The version of Citra changes the default screenshot key to Ctrl+S, the default toggle status bar key to Ctrl+P, and the default exit full screen key to F12. In addition, this version removes the prompt that asks you for a screenshot file name and simply uses the current timestamp as the name. When Citra first starts up, it will ask if you want to send data to the Citra team for debugging. Finally, there are some points within games where you might have to do something that usually would interact with shared 3DS data such as select a Mii. Citra handles this nicely and shows a dialog box. You'll likely have to use a mouse to navigate these, however. Additionally, this version of Citra does not include controller GUIDs in the input mapping. Therefore, you can use any controller to send an input. This is set up so you can switch between your regular controller and the GuyStation virtual controller easily.

### PPSSPP (PSP)
Make sure set to set a key for taking screenshots if you want to (probably Ctrl+S). By default, PPSSPP uses Escape to pause the game meaning returning to the menu will pause the game. Feel free to change this if you do not want this to occur.

GuyStation defaults PPSSPP 2.0 to a 4096-frame audio buffer for all PSP games. If your profile already sets `AudioBufferSize` under `[Sound]` in `ppsspp.ini`, GuyStation uses your setting.

### Snes9X (SNES)
No keys are mapped by default, so it is recommended that you map "Take Screenshot" to "S" when you are setting up your controller. This version also removes functionality for the Escape key. Finally, it is recommended that you use the "PulseAudio" sound driver (I had some trouble with the default PortAudio driver on my machine). To save games properly, please set the "Auto-save SRAM" setting to a low number (1-2). Otherwise, you game will not save, since GuyStation does not use the conventional method to save games.

### FCEUX (NES)
This version of FCEUX changes the default screenshot key to Ctrl+S.
With fullscreen resolution set to automatic, GuyStation uses the primary monitor for NES games. It checks the monitor layout each time FCEUX starts.
Additionally, if you change the screenshot key, it will always include the Ctrl modifier.

### Sega Genesis (BlastEm)
This version of BlastEm changes the default screenshot key to S. Additionally, it removes the default mapping of escape to quitting the emulator.

### Steam

Quick and Full Build run the Steam installer as your desktop user. It uses your existing native Steam client or installs Canonical’s Steam Snap on amd64. On an existing GuyStation, exit Steam and run `bash scripts/install-steam.sh` from the GuyStation folder to apply the same setup. [Steam for Linux requirements](https://github.com/ValveSoftware/steam-for-linux#hardware-and-software-requirements)

1. On the GuyStation that will run the games, open **Steam** from Ubuntu’s applications menu as your usual desktop user. For the Snap, you can also run `snap run steam` in a desktop terminal. Let Steam finish its first update.
2. Sign in to your Steam account and complete Steam Guard if prompted. Select **Remember me** if you want Steam to stay signed in after a reboot.
3. In Steam’s **Library**, choose a game and click **Install**. When the download finishes, choose **Steam → Exit** once. Open the game or the Steam Library from GuyStation.

Setup sets these three preferences to `0` for each signed-in Steam account on the station.

| Steam preference | What changes |
| --- | --- |
| `Controller_CheckGuideButton` | Turns off Steam’s shortcut that brings Steam to the front when you press Home/Guide. |
| `ControllerConnectNotificationToast` | Hides Steam’s pop-up when a controller connects or disconnects. |
| `ControllerConnectNotificationSound` | Mutes the Steam sound for those controller notifications. |

Setup applies the preferences while Steam is closed. If Steam is running during setup, or you sign in to a new account later, GuyStation applies them the next time it starts Steam after you exit the client.

On older Ubuntu 18.04 stations, Steam’s first update may report “Couldn't set up the Steam Runtime.” Close the error, run `bash scripts/install-steam.sh` again from the GuyStation folder, then reopen Steam.

The read-only shelf includes installed Steam games and demos. In Samba mode, each station still lists its own Steam library. Select a cover to play, or click the selected Steam system icon to open the desktop Library. Manage installations in Steam. Steam and the game handle controllers and saves. You can open GuyStation’s game and save forms from this shelf. Their system lists omit Steam. Double-tap **Escape** or a controller button mapped to it to return Home. GuyStation pauses the game and stops counting playtime while Steam stays open. Select the game again to resume. Online sessions can time out while paused.

## Backwards Compatibility
Some emulators have Backwards compability. From what I understand, VisualBoyAdvance-M supports Game Boy Color and Game Boy Games (like the Game Boy Advance). Use the PlayStation 1 menu for PCSX-Reloaded and the PlayStation 2 menu for PCSX2. Dolphin could be thought of as a Wii emulator with backwards compability for the GameCube (like the Wii), however they are two seperate menu options since the Wii requires some extra commands due to the structure it uses for save games. Citra does not support DS games.

## Controls
Press **Escape** to return Home from a game. In **Windows (Wine), DOS, and Steam**, one press goes to the game. Tap twice within half a second to return Home. This also applies to a controller button mapped to Escape. Once on the menu, Escape selects the running game. Hold it for 2.5 seconds or double-tap it again to quit the TV game. With **Shadow Mode** on, this shortcut opens **Running Management**.

Use the D-pad, left stick or arrow keys to move around the library. **A**, **Start** or **Enter** launches a game or toggles a folder. On a remote device, double-tap or hold for five seconds to open a screencast. **Space** is a shortcut to open remote media.

* **X** opens Cocoa’s menu. Move the highlight with the D-pad or left stick. The menu wraps around, so pressing **Left** on **Launch Game** takes you to **Power Options**. Press **L/R** to jump between Game, Save and More, and **A** to choose an action. **B** backs out one step. Press **Y** in Cocoa’s menu to change the sort order, manage players or open the selected system.
* In the library, **B** clears a search or returns to the parent folder. **Y** opens Search. On the on-screen keyboard, use **A** to type, **X** to delete, **Y** for a space, **L/R** to move the cursor, **Start** to finish and **B** to cancel.
* In a dialog, use **A** to toggle a checkbox or edit a field. Use **Left/Right** to change a setting. Press **A** on a dropdown to browse choices, then **A** to apply or **B** to cancel. Use a mouse, touchscreen or keyboard for the browser’s file picker.
* In EZ Config, press **A** on a binding before pressing the button you want to assign. Use **X** to clear a binding or **Y** to choose a keyboard key. Screenshot takes a keyboard key.
* The triggers cycle through saves. Double-tap the right shoulder within half a second for the next autoload profile or the left shoulder for the previous one. You can change the menu bindings in EZ Config under **local menu**.
* During media playback, **A** or **Start** toggles play and pause, **Select** toggles fullscreen and the triggers change tracks.

In Bookshelf view, clicking or tapping a different cover selects both its shelf and the item. The neighboring covers stay partly visible so you can click your way along the row. Click the selected game’s cover or title to launch it, the selected folder to expand or collapse it, or the active system’s name or icon to open its emulator. Clicking an inactive system’s name or icon selects its shelf. In Classic view, clicking an item selects it. Clicking the selected game launches it, clicking the selected folder toggles it, and clicking the selected system opens its emulator. In either view, click a folder name in the displayed path to jump to that folder and see its contents. On mobile, swipe to move through the menu.

On a remote device, double-clicking or double-tapping a game or emulator launched on the server opens the screencast in your last-used view. In Remote Mode, click, Enter, A, or Start opens a public Browser link or Media item on your device. Space launches it on GuyStation and opens the screencast. For Browser links to GuyStation or another local network address, click, Enter, A, or Start launches on GuyStation and Space opens the link on your device.

During a screencast, you can add **Vol -**, **Vol +**, and **Mute** to the touch controls to adjust the GuyStation host's volume. A physical keyboard's volume keys also work when the browser receives them. On a headless host, each volume press changes the shared audio level by five percentage points.

You will want to use Antimicro to map home (or some other button) to the escape key. I also map the right analog stick press to Ctrl+S in Antrimicro to use for screenshots (See above for what emulators you need to update the settings in). Beyond that, you can see my helper scripts mentioned above. I use a mapped keyboard shortcut for remounting Google Drive. The Wii U Pro helper reads the disconnect chord directly from each controller. You should manually configure the emulators to have the control scheme you want for your controllers.

## Technical Notes
GuyStation launches a Node.js server along with a Chromium browser (via Puppeteer) that automatically navigates to a web page that allows you to interact with the server. This same page can be accessed by going to the IP address listed on the page in any web capable device.

## Samba Guide
It's possible to set up multiple GuyStations and set up one to share the `systems` directory over Samba, and have the other one mount it. To do this, add the following to `/etc/samba/smb.conf` on the server:
```
[systems]
path = /home/james/guystation/systems
valid users = root
writable = yes
force user = root
force group = root
#veto files = /*current*/
```
On the client, install (`sudo apt-get`) samba and cifs-utils. Then, update `/etc/fstab` to have the following entry, replacing the values within angle brackets appropriately:
```
//192.168.1.2/systems   /home/<your_home_name>/guystation/systems  cifs    sfu,rw,username=root,password=<root_password>,vers=1.0       00
```
There are a few important things to note with this. You won't be able to change saves on the client machine. This is simply because you can't update symlinks on a mounted drive. Additionally, you can't use colons or pipes in your game or save names. Samba doesn't like files that have these names, so it is best to avoid them. However, you can tell GuyStation to send save change requests that wouldn't work typically to the GuyStation that you are mounting by starting the client GuyStation with the command `node src/index.js --smb <server GuyStation ip>`. You'll want to update `~/.local/share/applications/guystation.desktop` and `~/.config/autostart/guystation.desktop` if you do this (you may want to un-symlink them).
Note: Since PC games are installed outside of the systems directory, you'll have to install them on all computers in your cluster. GuyStation will detect you need to reinstall the program and run the installer. However, you need to make sure it installs to the same place as your other computers (including the users home directory name). Unfonrtunately, saves will not be shared here either simply by sharing the systems directory.
Additionally, since 3DS and Wii have some extra files needed that are created by the emulator when a game is first booted up, GuyStation will watch for this on a Samba mount, and restart the game after ensuring your save has not been written over. When these new files are created, games often write over previous save files.

When you launch a shared game, the client checks the server for an updated ROM filename. If the file takes a moment to appear on the mount, GuyStation retries for up to two seconds. Emulator commands and EZ Config use the player account on the client. If the catalog service is unavailable, the client can read the mounted files and leaves the server’s save links in place.

## Screen sharing without a monitor

GuyStation can run on a machine with no GPU, monitor, or graphical login. It uses Xvfb for a 1280×720 desktop, Mesa for software rendering, and a private PulseAudio device for game sound. On an existing Ubuntu installation, run these commands from the updated GuyStation repository, locally or over SSH.

```sh
sudo apt install xvfb xauth x11-utils x11-xserver-utils openbox wmctrl libgl1-mesa-dri dbus pulseaudio pulseaudio-utils
sudo npm start -- --headless
```

Open GuyStation on another device and select the monitor icon to share the menu or a running game. Ordinary `npm start` also selects the virtual desktop when its X11 display has no active output. The virtual microphone carries game sound, so voice-command listening is off in this mode. DS, PS2 and DOSBox also check for a working GPU through VirtualGL when running without a monitor. Software rendering remains available on machines without a GPU.

For a dedicated host that boots to a console, you can add `@reboot cd "$HOME/guystation" && sudo -n npm start -- --headless` to the GuyStation user's crontab (`crontab -e`). This uses the same passwordless sudo setup as GuyStation's desktop launcher.

Headless mode uses the invoking user's home for emulator settings. When a root service has no login session, GuyStation checks which user's home contains the installation. For a shared installation, you can select the account explicitly, for example with `sudo GUYSTATION_USER=alex npm start -- --headless`.

## Public Internet Guide
Since GuyStation runs as a website, it can be connected to from anywhere, should you decide to forward the necessary ports (80, 8080, 3000) on your router. However, you will likely want to add login credentials to access your GuyStation. In addition, many of the APIs GuyStation uses, including the WebRTC API, require the use of HTTPs when run over the public internet. As such, here is some information to help you get the set up.
1. Setup a server running apache2 on your network and forward ports 80, 8080, and 3000 to this server on your router. The rest of the steps will be on this server and will assume a debian-based (e.g. Ubuntu, Raspbian) operating system.
    * You will want to enable the following apache2 mods: `proxy proxy_http rewrite ssl` (e.g. `a2enmod proxy`)
2. Purchase/obtain a domain name, and point this domain to your public IP address (DNS A record). The will create the URL you will use to access GuyStation.
    * You may want to look into DynamicDNS to keep your domain pointed to your IP address, even if your internet provider changes your IP address.
        * This may result in adding a cron job.
3. Ensure `/etc/apache2/ports.conf` contains the lines `Listen 80`, `Listen 8080`, `Listen 3000`, and `Listen 443`.
4. Create a user with `sudo htpasswd -c /etc/apache2/.htpasswds/guystation <YOUR USERNAME>`
5. You will need to set up an ssl certificate - cerbot will be your best bet. You can find instructions on their website. You may have to set up a temporary web server to get the certificate before we can point to GuyStation.
5. Add a file under `/etc/apache2/sites-available` called `<YOUR DOMAIN>.conf` - let the contents of this file be that of `helper/public.conf`.
    * You will need to replace `<YOUR DOMAIN>` with your domain and `<YOUR GUYSTATION IP>` with your local guystation IP address (e.g. 192.168.1.4).
6. Run `a2ensite <YOUR DOMAIN>.conf` to enable the site.
7. Restart apache 2 (`service apache2 restart`).

## File Structure for Systems Directory
* `systems`
    * `<system>` (d)
        * `games` (d)
            * `<gamefolder>` (d) (optional, multiple allowed)
                * `<game>` (d)
                    * `<ROM>`
                    * `saves` (d)
                        * `<save>` (d)
                            * `<save file>`
                            * `screenshots` (d)
                                * `<screenshot>`
                        * `current` (d) - symlink to the current save directory
                    * `metadata.json`
                * `<playlist>` (d) (only for media)
                    * `<symlink to game directory> (this symlink's name will be - n 0s depending on its position in the playlist + seperator + parents.join(seperator) + seperator + game name - where the parents and the game are the parents and name of the game this symlink is to)
        * `metadata.json`

## Upgrading to Ubuntu 20.04
GuyStation will run if you upgrade to Ubuntu 20.04 from 18.04, but you will need to take the following actions.
1. Add `Defaults env_keep += "HOME"` to the sudoers file (Run `visudo` to edit) (This will enable the 18.04 behavior of `~` referencing the sudo user's home directory rather than root's)
2. Add to config /etc/pulse/client.conf: `auto-connect-localhost = yes` (This will allow sound to be shared across users - root & otherwise - & when using `xhost`)
3. Add to config /etc/pulse/default.pa: `load-module module-native-protocol-tcp listen=127.0.0.1 auth-ip-acl=127.0.0.1 auth-anonymous=1`
4. Reboot

## Additional Information
Multiple monitor support may be limited. GuyStation will aim to use the primary monitor.

## Known Issues
* Citra and Mupen64 flicker when hiding the screenshare message. As such, the message is not hidden when these emulators are in use and screenshare is started. It is made transparent, and click event are ignored on it.
* A program restart is required if you change the screen resolution or add, change primary, or remove monitors.
* The resolution is incorrect for a PIP video for N64.
* Updating GuyStation may give new and updated files root ownership, which may not be correct.
* PC game extra files aren't deleted on update to a new rom.
* Updating a game files doesn't update save names, so the saves likely won't be read. This is by design, because if you upload a different game, you don't want it reading old files. It does create an inconvenience in some circumstances, however.
* EZ Config Issues
    * The bundled PCSX2 OnePAD plugin supports EZ Config keyboard bindings for players one and two.
    * NGC EZ configuration will set the device to the Dolphin internal name for a virtual keyboard when a control is set to a keyboard key (with the exception of the screenshot control) as Dolphin requires a device name with controls. It will set the device to gamepad when a control is set to a gamepad button/axis a gamepad. The custom version of Dolphin will recognize devices as game controllers if the evdev device name matches one of a set of keywords (gamepad, joystick, controller, joypad). Other devices are recognized as keyboards. This system isn't perfect.
    * EZ Config distinguishes left and right Shift, Ctrl, Alt, and Meta (Windows/Command). Citra, VBA-M, and the bundled PPSSPP Qt frontend use the same binding for either side of Shift, Ctrl, and Alt. Citra also treats both Meta keys alike.
    * PSP maps button names to PSP controls rather than numbers. Names can be different per controller, which can be nice. However, you have to have the mapping (number to name) for the controller listed for it to work properly. PPSSPP itself can do a little better at guessing button names, I believe with the help of the generic controller mapping of the controller plugged in, but we can't get this with the HTML5 Gamepad API. The best we can do is apply a default which likely won't be accurate. Add a controller mapping to `~/ppsspp/assets/gamecontrollerdb.txt` if your controller is not recognized.
    * BlastEm and the bundled PPSSPP Qt frontend cannot bind Print Screen, Num Lock, or Meta. BlastEm supports F1–F12. PPSSPP Qt reserves or ignores F1–F12, Pause, and Scroll Lock for gameplay bindings. With Num Lock on, it treats keypad digits as the corresponding number-row keys. It also skips keypad multiply and plus.
    * Citra screenshot hotkeys cannot use Shift, Ctrl, Alt, or Meta on their own. PCSX2 hotkeys cannot use those keys or Pause, Scroll Lock, or Caps Lock. VBA-M cannot use Caps Lock or Meta as momentary game buttons through EZ Config.
    * Some emulators have limited support for D-pad axes. EZ Config uses the button when a controller reports a direction as both a button and an axis. Controllers that report only an axis keep the axis binding.
    * The same button/key/axis cannot be mapped to multiple buttons on the Sega Genesis.


## Credits and Special Thanks

Game cover artwork comes from [IGDB](https://www.igdb.com/). Movie and series posters come from [The Movie Database (TMDB)](https://www.themoviedb.org/).

Steam covers come from the local Steam library. The Steam shelf icon comes from [Font Awesome Free](https://fontawesome.com/license/free).

This product uses the TMDB API but is not endorsed or certified by TMDB.

* Game Boy Advance and DS Lite icons: [David Pérez](https://thenounproject.com/david730/)
* Nintendo 64 icon: [Guilherme Simoes](https://thenounproject.com/uberux/)
* Gamecube icon: [Aaron Benjamin](https://thenounproject.com/aaron.benjamin/)
* PS1 controller icon adapted from Kenney’s CC0 [Input Prompts](https://kenney.nl/assets/input-prompts).
* PS2 icon: [Icon-Library.net](https://icon-library.net/icon/playstation-controller-icon-5.html)
* 3DS icon: [Sweet Design, Man](https://www.iconfinder.com/sweetdesignman)
* WiiMote icon: [Jon Koop](https://www.iconfinder.com/Koop_Designs)
* Internet icon: [flaticon.com](https://www.flaticon.com/)
* PSP icon: [Guilherme Simoes](https://icons-for-free.com/icons-author-Guilherme+Simoes/)
* SNES icon: [Icon-Library.net](https://icon-library.net/icon/nintendo-controller-icon-14.html)
* NES icon: [Icon-Library.net](https://icon-library.net/icon/nes-icon-22.html)
* Sega Genesis icon: [GetDrawings.com](http://getdrawings.com/get-icon#sega-icon-16.png)
* Keyboard icon: [Yorlmar Campos](https://thenounproject.com/Yorlmar%20Campos/)
* Windows icon: [icons8](https://www.iconsdb.com/black-icons/os-windows-icon.html)
* DOS icon: [icons8](https://www.iconsdb.com/black-icons/dos-icon.html)
* Stream icon: [Andrejs Kirma](https://thenounproject.com/term/stream/1102358/)
* Game Boy Advance emulator: [VisualBoyAdvance-m](https://vba-m.com/)
* DS emulator: [DeSmuMe](http://desmume.org/)
* Nintendo 64 emulator: [Mupen64Plus](https://mupen64plus.org/)
* Gamecube/Wii emulator: [Dolphin](https://dolphin-emu.org/)
* PlayStation 1 emulator from [PCSX-Reloaded](https://github.com/pcsxr/PCSX-Reloaded), licensed under [GPL 2 or later](systems/ps1/COPYING).
* PS2 emulator: [PCSX2](https://pcsx2.net/)
* 3DS emulator: [Citra](https://citra-emu.org/)
* PSP emulator: [PPSSPP](https://www.ppsspp.org/)
* SNES emulator: [Snes9X](http://www.snes9x.com/)
* NES emulator: [FCEUX](http://www.fceux.com/)
* Sega Genesis emaultor: [BlastEm](https://www.retrodev.com/blastem/)
* PC player: [Wine](https://www.winehq.org/)
* DOS player: [DOSBox](https://www.dosbox.com)
* Menu icons: [Font Awesome](https://fontawesome.com/)
* Blinker font: [Juergen Huber](https://fonts.google.com/specimen/Blinker)
* Toy Train font: [West Winds Fonts](https://www.dafont.com/west-wind-fonts.d361)
* The many contributors to the Node packages used in this project
