#define _GNU_SOURCE
#include <SDL/SDL_video.h>
#include <X11/Xlib.h>
#include <X11/extensions/Xinerama.h>
#include <X11/extensions/Xrandr.h>
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>

static int monitor_width, monitor_height;

static int fullscreen_head(Display *display, const XineramaScreenInfo *heads, int count)
{
    const char *requested = getenv("SDL_VIDEO_FULLSCREEN_DISPLAY");
    if (!requested) requested = getenv("SDL_VIDEO_FULLSCREEN_HEAD");
    if (requested) {
        char *end;
        long number = strtol(requested, &end, 10);
        if (end == requested || *end) return -1;
        for (int i = 0; i < count; i++)
            if (heads[i].screen_number == number) return i;
        return -1;
    }

    int major, minor, monitors = 0, selected = 0;
    if (!XRRQueryVersion(display, &major, &minor) || (major == 1 && minor < 5)) return selected;
    XRRMonitorInfo *layout = XRRGetMonitors(display, DefaultRootWindow(display), True, &monitors);
    for (int i = 0; layout && i < monitors; i++) {
        if (!layout[i].primary) continue;
        for (int j = 0; j < count; j++) {
            if (heads[j].x_org == layout[i].x && heads[j].y_org == layout[i].y &&
                heads[j].width == layout[i].width && heads[j].height == layout[i].height) selected = j;
        }
        break;
    }
    if (layout) XRRFreeMonitors(layout);
    return selected;
}

/* SDL 1.2 needs the Xinerama head number before it initializes video. */
__attribute__((constructor))
static void select_monitor(void)
{
    Display *display = XOpenDisplay(NULL);
    if (!display) return;
    int count = 0;
    XineramaScreenInfo *heads = XineramaIsActive(display) ? XineramaQueryScreens(display, &count) : NULL;
    int selected = heads && count > 1 ? fullscreen_head(display, heads, count) : -1;
    if (selected >= 0) {
        char number[16];
        snprintf(number, sizeof(number), "%d", heads[selected].screen_number);
        setenv("SDL_VIDEO_FULLSCREEN_DISPLAY", number, 1);
        monitor_width = heads[selected].width;
        monitor_height = heads[selected].height;
    }
    if (heads) XFree(heads);
    XCloseDisplay(display);
}

/* FCEUX uses SDL_GetVideoInfo for both software autoscaling and native OpenGL
 * size. SDL 1.2 reports the entire X desktop even with a fullscreen head set. */
const SDL_VideoInfo *SDL_GetVideoInfo(void)
{
    static const SDL_VideoInfo *(*get_info)(void);
    static SDL_VideoInfo info;
    if (!get_info) get_info = dlsym(RTLD_NEXT, "SDL_GetVideoInfo");
    const SDL_VideoInfo *original = get_info ? get_info() : NULL;
    if (!original || !monitor_width) return original;
    info = *original;
    info.current_w = monitor_width;
    info.current_h = monitor_height;
    return &info;
}
