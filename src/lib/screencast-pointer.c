#define NAPI_VERSION 3
#include <node_api.h>
#include <X11/Xlib.h>
#include <X11/extensions/XTest.h>

static void close_display(void *display)
{
    XCloseDisplay(display);
}

static napi_value move_pointer(napi_env env, napi_callback_info info)
{
    napi_value args[6], result;
    size_t count = 6;
    void *data;
    uint32_t target;
    int32_t x, y, left, top;
    bool align;
    if (napi_get_cb_info(env, info, &count, args, NULL, &data) != napi_ok || count != 6 ||
        napi_get_value_uint32(env, args[0], &target) != napi_ok ||
        napi_get_value_int32(env, args[1], &x) != napi_ok ||
        napi_get_value_int32(env, args[2], &y) != napi_ok ||
        napi_get_value_int32(env, args[3], &left) != napi_ok ||
        napi_get_value_int32(env, args[4], &top) != napi_ok ||
        napi_get_value_bool(env, args[5], &align) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected a screen position");
        return NULL;
    }

    Display *display = data;
    Window focus, root, child;
    int revert, px, py, wx, wy;
    unsigned int buttons;
    XGetInputFocus(display, &focus, &revert);
    if (focus != target || !XQueryPointer(display, DefaultRootWindow(display),
            &root, &child, &px, &py, &wx, &wy, &buttons)) {
        napi_get_boolean(env, false, &result);
        return result;
    }

    // ScummVM ignores warps and interprets absolute XTEST events as deltas.
    // On first use, align its private cursor with the top left of the game.
    if (align && !(buttons & (Button1Mask | Button2Mask | Button3Mask))) {
        int screen = DefaultScreen(display);
        XTestFakeRelativeMotionEvent(display, -DisplayWidth(display, screen),
                                     -DisplayHeight(display, screen), CurrentTime);
        px = left;
        py = top;
    }
    if (x != px || y != py)
        XTestFakeRelativeMotionEvent(display, x - px, y - py, CurrentTime);
    // Keep the desktop pointer exact despite acceleration or a monitor offset.
    // Finish before RobotJS sends a click from its separate X connection.
    XWarpPointer(display, None, root, 0, 0, 0, 0, x, y);
    XSync(display, False);
    napi_get_boolean(env, true, &result);
    return result;
}

NAPI_MODULE_INIT()
{
    Display *display = XOpenDisplay(NULL);
    int event, error, major, minor;
    napi_value move;
    if (!display || !XTestQueryExtension(display, &event, &error, &major, &minor) ||
        napi_create_function(env, "movePointer", NAPI_AUTO_LENGTH, move_pointer, display, &move) != napi_ok ||
        napi_add_env_cleanup_hook(env, close_display, display) != napi_ok) {
        if (display) XCloseDisplay(display);
        napi_throw_error(env, NULL, "Could not initialize XTEST pointer input");
        return NULL;
    }
    return move;
}
