/* Observe Escape without grabbing it. Games keep their own keyboard focus. */
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <X11/extensions/XInput2.h>
#include <poll.h>
#include <unistd.h>

int main(void)
{
    Display *display = XOpenDisplay(NULL);
    int opcode, event_base, error_base, major = 2, minor = 1;
    if (!display || !XQueryExtension(display, "XInputExtension", &opcode, &event_base, &error_base) ||
        XIQueryVersion(display, &major, &minor) != Success) return 1;

    /* XI 2.1 reports raw events even when a fullscreen game grabs the keyboard.
     * Listen on master devices only so XTEST and physical presses arrive once. */
    unsigned char mask[XIMaskLen(XI_RawKeyRelease)] = {0};
    XISetMask(mask, XI_RawKeyPress);
    XISetMask(mask, XI_RawKeyRelease);
    XIEventMask selection = {XIAllMasterDevices, sizeof(mask), mask};
    if (XISelectEvents(display, DefaultRootWindow(display), &selection, 1) != Success) return 1;
    KeyCode escape = XKeysymToKeycode(display, XK_Escape);
    unsigned char down = 0;
    struct pollfd fds[] = {{ConnectionNumber(display), POLLIN, 0}, {STDIN_FILENO, POLLIN, 0}};

    for (;;) {
        if (!XPending(display)) {
            /* The parent owns the input pipe. EOF also covers an abrupt exit. */
            if (poll(fds, 2, -1) < 0) return 1;
            if (fds[1].revents) return 0;
            if (fds[0].revents & (POLLERR | POLLHUP | POLLNVAL)) return 1;
            continue;
        }
        XEvent event;
        XNextEvent(display, &event);
        if (event.type == MappingNotify) {
            XRefreshKeyboardMapping(&event.xmapping);
            escape = XKeysymToKeycode(display, XK_Escape);
        }
        XGenericEventCookie *cookie = &event.xcookie;
        if (event.type != GenericEvent || cookie->extension != opcode ||
            (cookie->evtype != XI_RawKeyPress && cookie->evtype != XI_RawKeyRelease) ||
            !XGetEventData(display, cookie)) continue;
        XIRawEvent *raw = cookie->data;
        unsigned char pressed = cookie->evtype == XI_RawKeyPress;
        if (raw->detail == escape && !(raw->flags & XIKeyRepeat) && pressed != down) {
            down = pressed;
            if (write(STDOUT_FILENO, &down, 1) != 1) return 1;
        }
        XFreeEventData(display, cookie);
    }
}
