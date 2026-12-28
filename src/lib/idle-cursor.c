/* Hide only the virtual desktop's X cursor. Chrome still captures the
 * original cursor image when XFixesHideCursor hides it on the display. */
#include <X11/Xlib.h>
#include <time.h>
#include <unistd.h>

static long long millis(void)
{
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return now.tv_sec * 1000LL + now.tv_nsec / 1000000;
}

/* The game can replace its window between XQueryPointer and XMapRaised. */
static int disappeared;
static int window_gone(Display *d, XErrorEvent *error)
{
    (void)d;
    if (error->error_code != BadWindow) _exit(1);
    disappeared = 1;
    return 0;
}

int main(void)
{
    Display *d = XOpenDisplay(NULL);
    if (!d) return 1;
    XSetErrorHandler(window_gone);
    Window root = DefaultRootWindow(d), hidden = None;
    Pixmap blank = XCreateBitmapFromData(d, root, "\0", 1, 1);
    XColor color = {0};
    XSetWindowAttributes attrs = {
        .override_redirect = True,
        .cursor = XCreatePixmapCursor(d, blank, blank, &color, &color, 0, 0),
        .event_mask = LeaveWindowMask | StructureNotifyMask
    };
    const unsigned int buttons = Button1Mask | Button2Mask | Button3Mask | Button4Mask | Button5Mask;
    int last_x = -1, last_y = -1;
    long long deadline = 0;
    for (;;) {
        Window parent = root, child, screen;
        int x, y, local_x, local_y;
        unsigned int mask;
        if (!XQueryPointer(d, root, &screen, &child, &x, &y, &local_x, &local_y, &mask)) return 1;
        long long now = millis();
        if (disappeared || x != last_x || y != last_y || (mask & buttons)) {
            disappeared = 0;
            last_x = x;
            last_y = y;
            deadline = now + 5000;
        }
        while (XPending(d)) {
            XEvent event;
            XNextEvent(d, &event);
            if (event.xany.window == hidden && (event.type == LeaveNotify || event.type == DestroyNotify))
                deadline = now + 5000;
        }
        if (hidden && now < deadline) {
            XDestroyWindow(d, hidden);
            hidden = None;
        } else if (!hidden && now >= deadline) {
            /* A one-pixel child supplies a transparent cursor at rest. It
             * selects no button or motion events, so clicks propagate to the
             * original window and moving one pixel restores the game cursor. */
            while (child) {
                parent = child;
                if (!XQueryPointer(d, parent, &screen, &child, &x, &y, &local_x, &local_y, &mask)) break;
            }
            if (!disappeared && x == last_x && y == last_y && !(mask & buttons)) {
                hidden = XCreateWindow(d, parent, local_x, local_y, 1, 1, 0, 0, InputOnly,
                    CopyFromParent, CWOverrideRedirect | CWCursor | CWEventMask, &attrs);
                XMapRaised(d, hidden);
            }
        }
        XFlush(d);
        usleep(100000);
    }
}
