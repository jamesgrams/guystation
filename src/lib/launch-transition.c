/* Keep the last menu frame on screen while a new game maps and resizes.
 * The pixmap stays on this X server. The overlay never takes focus or input. */
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <X11/extensions/Xcomposite.h>
#include <X11/extensions/shape.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static long long millis(void)
{
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return now.tv_sec * 1000LL + now.tv_nsec / 1000000;
}

static unsigned long property(Display *d, Window w, Atom key)
{
    Atom type;
    int format;
    unsigned long count, remaining, value = 0;
    unsigned char *data = NULL;
    if (XGetWindowProperty(d, w, key, 0, 1, False, AnyPropertyType, &type,
                           &format, &count, &remaining, &data) == Success && count && format == 32)
        value = *(unsigned long *)data;
    if (data) XFree(data);
    return value;
}

static int is_menu(Display *d, Window w)
{
    Atom type;
    int format;
    unsigned long count, remaining;
    unsigned char *name = NULL;
    /* Chrome uses UTF8_STRING even for WM_NAME. */
    XGetWindowProperty(d, w, XA_WM_NAME, 0, 16, False, AnyPropertyType, &type,
                       &format, &count, &remaining, &name);
    int match = name && format == 8 && !strncmp((char *)name, "GuyStation", 10);
    if (name) XFree(name);
    return match;
}

/* A compositor keeps the game's pixels available even behind the menu.
 * Read a thin strip from that backing pixmap, never from the obscured
 * window or the desktop. Leave uncomposited displays on the timing path. */
static int blank_frame(Display *d, Window w, int width, int height)
{
    Pixmap frame = XCompositeNameWindowPixmap(d, w);
    XImage *line = XGetImage(d, frame, 0, height / 2, width, 1, AllPlanes, ZPixmap);
    XFreePixmap(d, frame);
    if (!line) return 0;
    unsigned long first = XGetPixel(line, 0, 0) & 0xffffff;
    int blank = first == 0 || first == 0xffffff;
    for (int i = 1; blank && i < width; i += 4)
        blank = (XGetPixel(line, i, 0) & 0xffffff) == first;
    XDestroyImage(line);
    return blank;
}

int main(int argc, char **argv)
{
    if (argc < 2) return 1;
    alarm(4); /* Also release the surface if X stops answering. */
    Display *d = XOpenDisplay(NULL);
    int major, minor;
    if (!d || !XShapeQueryVersion(d, &major, &minor) || (major == 1 && minor < 1)) return 1;
    Window root = DefaultRootWindow(d), child;
    Atom active = XInternAtom(d, "_NET_ACTIVE_WINDOW", False);
    Atom windowType = XInternAtom(d, "_NET_WM_WINDOW_TYPE", False);
    Atom dialog = XInternAtom(d, "_NET_WM_WINDOW_TYPE_DIALOG", False);
    Window menu = property(d, root, active);
    unsigned long pid = strtoul(argv[1], NULL, 10);
    if (!menu || !pid || property(d, menu, XInternAtom(d, "_NET_WM_PID", False)) != pid ||
        !is_menu(d, menu)) return 1;

    XWindowAttributes bounds;
    int x, y;
    if (!XGetWindowAttributes(d, menu, &bounds) || bounds.map_state != IsViewable ||
        !XTranslateCoordinates(d, menu, root, 0, 0, &x, &y, &child)) return 1;

    /* Match Chrome's visual, which may be 32-bit even on a 24-bit desktop.
     * Supply the background before mapping so the overlay itself cannot flash. */
    Pixmap frame = XCreatePixmap(d, menu, bounds.width, bounds.height, bounds.depth);
    XGCValues copy = {.subwindow_mode = IncludeInferiors, .graphics_exposures = False};
    GC gc = XCreateGC(d, menu, GCSubwindowMode | GCGraphicsExposures, &copy);
    XCopyArea(d, menu, frame, gc, 0, 0, bounds.width, bounds.height, 0, 0);
    XSetWindowAttributes attrs = {
        .override_redirect = True, .background_pixmap = frame, .border_pixel = 0,
        .colormap = bounds.colormap, .event_mask = VisibilityChangeMask
    };
    Window cover = XCreateWindow(d, root, x, y, bounds.width, bounds.height, 0,
        bounds.depth, InputOutput, bounds.visual,
        CWOverrideRedirect | CWBackPixmap | CWBorderPixel | CWColormap | CWEventMask, &attrs);
    XShapeCombineRectangles(d, cover, ShapeInput, 0, 0, NULL, 0, ShapeSet, Unsorted);
    if (property(d, root, active) != menu) return 1;
    XMapRaised(d, cover);
    XSync(d, False);
    puts("ready");
    fflush(stdout);

    const int browser = argc > 2 && !strcmp(argv[2], "browser");
    char selection[48];
    snprintf(selection, sizeof(selection), "_NET_WM_CM_S%d", DefaultScreen(d));
    int event, error;
    const int composited = !browser && XGetSelectionOwner(d, XInternAtom(d, selection, False)) &&
        XCompositeQueryExtension(d, &event, &error);
    const long long deadline = millis() + 2600;
    struct pollfd fds[] = {{STDIN_FILENO, POLLIN, 0}, {ConnectionNumber(d), POLLIN, 0}};
    Window last = None;
    int width = 0, height = 0;
    long long changed = 0;
    while (millis() < deadline) {
        while (XPending(d)) {
            XEvent event;
            XNextEvent(d, &event);
            if (event.type == VisibilityNotify && event.xvisibility.state != VisibilityUnobscured)
                XRaiseWindow(d, cover);
        }
        Window current = property(d, root, active);
        if (current && current != menu) {
            Window parent;
            if (property(d, current, windowType) == dialog || XGetTransientForHint(d, current, &parent)) break;
            /* Browser navigation can reuse Chrome's original window. Node
             * releases it on first paint. Native windows settle independently. */
            if (!browser) {
                XWindowAttributes game;
                if (!XGetWindowAttributes(d, current, &game)) break;
                if (current != last || game.width != width || game.height != height) {
                    last = current;
                    width = game.width;
                    height = game.height;
                    changed = millis();
                }
                int large = width >= bounds.width && height >= bounds.height;
                long long settled = millis() - changed;
                if (settled >= (large ? 220 : 650) &&
                    (!composited || settled >= 1500 || !blank_frame(d, current, width, height))) break;
            }
        } else last = None;
        if (poll(fds, 2, 25) < 0 || fds[0].revents) break;
    }
    XCloseDisplay(d);
    return 0;
}
