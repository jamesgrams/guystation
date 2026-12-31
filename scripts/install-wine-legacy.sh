#!/bin/sh
# Build private Win16 display and audio compatibility modules. The WineHQ
# binaries and the user's normal Wine prefix are never replaced.
set -eu
cd "$(dirname "$0")/.."
output="$PWD/node_modules/.guystation/win16"
wine=/opt/wine-stable
libs="$wine/lib/wine/i386-windows"
if [ ! -x "$wine/bin/winebuild" ] || [ "$("$wine/bin/winebuild" --version)" != "winebuild version 8.0.1" ] ||
   [ ! -f "$libs/libwinecrt0.a" ]; then
    echo "The optional Win16 modules require WineHQ 8.0.1 with 32-bit support." >&2
    exit 1
fi
if ! command -v i686-w64-mingw32-gcc >/dev/null; then
    echo "Install gcc-mingw-w64-i686 to build the Win16 modules." >&2
    exit 1
fi

mkdir -p "$output"
work=$(mktemp -d "$output/.build-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' \
    https://dl.winehq.org/wine/source/8.0/wine-8.0.1.tar.xz -o wine.tar.xz
echo '22035f3836b4f9c3b1940ad90f9b9e3c1be09234236d2a80d893180535c75b7d  wine.tar.xz' | sha256sum -c -
tar -xJf wine.tar.xz --strip-components=1 wine-8.0.1/include \
    wine-8.0.1/dlls/gdi.exe16 wine-8.0.1/dlls/user.exe16 \
    wine-8.0.1/dlls/mmsystem.dll16 wine-8.0.1/dlls/winmm

# A Windows 95 palette reserves 20 static system colors. Some old titles also
# ask for the current cursor before the first window has installed one.
patch -s -p1 <<'PATCH'
--- a/dlls/gdi.exe16/gdi.c
+++ b/dlls/gdi.exe16/gdi.c
@@ -1473,5 +1473,6 @@
     INT16 ret = GetDeviceCaps( HDC_32(hdc), cap );
     /* some apps don't expect -1 and think it's a B&W screen */
-    if ((cap == NUMCOLORS) && (ret == -1)) ret = 2048;
+    if ((cap == NUMCOLORS) && (ret == -1))
+        ret = GetDeviceCaps( HDC_32(hdc), BITSPIXEL ) == 8 ? 20 : 2048;
     return ret;
 }
--- a/dlls/user.exe16/user.c
+++ b/dlls/user.exe16/user.c
@@ -1592,4 +1592,5 @@
 HCURSOR16 WINAPI GetCursor16(void)
 {
-  return get_icon_16( GetCursor() );
+    HCURSOR16 cursor = get_icon_16( GetCursor() );
+    return cursor ? cursor : LoadCursor16( 0, (LPCSTR)IDC_ARROW );
 }
PATCH

# Use Wine's Win16 specs and import libraries with a normal MinGW PE stub.
# A Wine builtin marker would cause the loader to skip the private copy.
build_module() {
    name=$1
    shift
    module="$name.exe16"
    "$wine/bin/wrc" -m16 -Iinclude -o "$name.res" "dlls/$module/version.rc"
    "$wine/bin/winegcc" -b i686-w64-mingw32 -shared -m16 -O2 -s -fno-strict-aliasing \
        -Wl,--no-insert-timestamp -Wb,--main-module,"${name}32.dll",--heap,65520,-r,"$name.res" \
        -D__WINESRC__ -Iinclude -Iinclude/msvcrt -L"$libs" -o "$module" \
        "dlls/$module/$module.spec" "dlls/$module/"*.c "$@" -lgdi32 -lwin32u
    i686-w64-mingw32-objdump -p "$module" | grep -q '__wine_spec_dos_header'
    if grep -aqF 'Wine builtin DLL' "$module"; then
        echo "Unexpected Wine builtin marker in $module." >&2
        exit 1
    fi
}
build_module gdi -luser32 -ladvapi32
build_module user -lmpr -luser32
mv -f gdi.exe16 user.exe16 "$output/"

# Miles streams into queued waveOut buffers in place. Copying 100 ms ahead
# can pick up silence before the next ~50 ms block is filled. Limit only the
# read-ahead, leaving the output device's own buffer and capture unchanged.
patch -s -p1 <<'PATCH'
--- a/dlls/winmm/waveform.c
+++ b/dlls/winmm/waveform.c
@@ -1668,6 +1668,7 @@
     /* determine which is larger between the available buffer size and
      * the amount of data left in the queue */
-    avail_frames = bufsize - pad;
+    bufsize = min(bufsize, device->samples_per_sec * 40 / 1000);
+    avail_frames = bufsize > pad ? bufsize - pad : 0;

     queue = device->playing;
     ofs = device->ofs_bytes;
PATCH

# Use Wine's matching COM interfaces and multimedia resources. Link only the
# private Win16 bridge to gswinmm, leaving Wine's normal winmm.dll in place.
for name in audioclient audiopolicy mmdeviceapi objidlbase wtypes objidl unknwn oaidl oleidl \
            ocidl propidl propsys servprov shobjidl urlmon inspectable msxml structuredquerycondition; do
    "$wine/bin/widl" -m32 -Iinclude -h -o "include/$name.h" "include/$name.idl"
done
for name in winmm winmm_res; do
    "$wine/bin/wrc" -m32 -Iinclude -o "$name.res" "dlls/winmm/$name.rc"
done
compile_audio() {
    "$wine/bin/winegcc" -b i686-w64-mingw32 -shared -O2 -s -fno-strict-aliasing \
        -Wl,--no-insert-timestamp -D__WINESRC__ -Iinclude -Iinclude/msvcrt -L. -L"$libs" "$@"
}
compile_audio -o gswinmm.dll dlls/winmm/winmm.spec dlls/winmm/*.c winmm.res winmm_res.res \
    -luuid -luser32 -ladvapi32 -lole32 -lmsacm32 -ldinput8 -lntdll
"$wine/bin/winebuild" -b i686-w64-mingw32 --implib -F gswinmm.dll -o libgswinmm.a -E dlls/winmm/winmm.spec
compile_audio -m16 -Wb,--main-module,winmm.dll -o mmsystem.dll16 \
    dlls/mmsystem.dll16/mmsystem.dll16.spec dlls/mmsystem.dll16/*.c -lgswinmm -luser32 -lntdll
i686-w64-mingw32-objdump -p mmsystem.dll16 | grep -qi 'DLL Name: gswinmm.dll'
mkdir -p "$output/audio"
mv -f gswinmm.dll mmsystem.dll16 "$output/audio/"
