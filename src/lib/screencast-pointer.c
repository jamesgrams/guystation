#define NAPI_VERSION 3
#include <node_api.h>
#include <X11/Xlib.h>
#include <X11/extensions/XTest.h>
#include <string.h>

static void close_display(void *display)
{
    XCloseDisplay(display);
}

static napi_value pair(napi_env env, const char *xkey, int x, const char *ykey, int y)
{
    napi_value result, value;
    napi_create_object(env, &result);
    napi_create_int32(env, x, &value);
    napi_set_named_property(env, result, xkey, value);
    napi_create_int32(env, y, &value);
    napi_set_named_property(env, result, ykey, value);
    return result;
}

static napi_value pointer_position(napi_env env, napi_callback_info info)
{
    void *data;
    napi_get_cb_info(env, info, NULL, NULL, NULL, &data);
    Display *display = data;
    Window root, child;
    int x, y, wx, wy;
    unsigned int buttons;
    if (!XQueryPointer(display, DefaultRootWindow(display), &root, &child, &x, &y, &wx, &wy, &buttons)) {
        napi_throw_error(env, NULL, "Could not read the X11 pointer position");
        return NULL;
    }
    return pair(env, "x", x, "y", y);
}

static napi_value screen_size(napi_env env, napi_callback_info info)
{
    void *data;
    napi_get_cb_info(env, info, NULL, NULL, NULL, &data);
    Display *display = data;
    // A game can change the screen resolution after the display was opened.
    XWindowAttributes bounds;
    if (!XGetWindowAttributes(display, DefaultRootWindow(display), &bounds)) {
        napi_throw_error(env, NULL, "Could not read the X11 screen size");
        return NULL;
    }
    return pair(env, "width", bounds.width, "height", bounds.height);
}

static Display *read_xy(napi_env env, napi_callback_info info, int32_t *x, int32_t *y)
{
    void *data;
    napi_value args[2];
    size_t count = 2;
    if (napi_get_cb_info(env, info, &count, args, NULL, &data) != napi_ok || count != 2 ||
        napi_get_value_int32(env, args[0], x) != napi_ok || napi_get_value_int32(env, args[1], y) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected two coordinates");
        return NULL;
    }
    return data;
}

static napi_value move_mouse(napi_env env, napi_callback_info info)
{
    int32_t x, y;
    Display *display = read_xy(env, info, &x, &y);
    if (!display) return NULL;
    XWarpPointer(display, None, DefaultRootWindow(display), 0, 0, 0, 0, x, y);
    XSync(display, False);
    return NULL;
}

static napi_value mouse_toggle(napi_env env, napi_callback_info info)
{
    void *data;
    napi_value args[2];
    size_t count = 2;
    char state[8], name[8];
    if (napi_get_cb_info(env, info, &count, args, NULL, &data) != napi_ok || count != 2 ||
        napi_get_value_string_utf8(env, args[0], state, sizeof(state), NULL) != napi_ok ||
        napi_get_value_string_utf8(env, args[1], name, sizeof(name), NULL) != napi_ok ||
        (strcmp(state, "down") && strcmp(state, "up"))) {
        napi_throw_type_error(env, NULL, "Expected a mouse button and state");
        return NULL;
    }
    unsigned int button = !strcmp(name, "left") ? 1 : !strcmp(name, "middle") ? 2 : !strcmp(name, "right") ? 3 : 0;
    if (!button) {
        napi_throw_type_error(env, NULL, "Unknown mouse button");
        return NULL;
    }
    XTestFakeButtonEvent(data, button, !strcmp(state, "down"), CurrentTime);
    XSync(data, False);
    return NULL;
}

static void scroll_axis(Display *display, int steps, unsigned int button)
{
    if (steps < 0) {
        steps = -steps;
        ++button;
    }
    for (int i = 0; i < steps; ++i) {
        XTestFakeButtonEvent(display, button, True, CurrentTime);
        XTestFakeButtonEvent(display, button, False, CurrentTime);
    }
}

static napi_value scroll_mouse(napi_env env, napi_callback_info info)
{
    int32_t x, y;
    Display *display = read_xy(env, info, &x, &y);
    if (!display) return NULL;
    if (x < -8 || x > 8 || y < -8 || y > 8) {
        napi_throw_range_error(env, NULL, "Too many wheel steps");
        return NULL;
    }
    scroll_axis(display, x, 6);
    scroll_axis(display, y, 4);
    XSync(display, False);
    return NULL;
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
    XWarpPointer(display, None, root, 0, 0, 0, 0, x, y);
    XSync(display, False);
    napi_get_boolean(env, true, &result);
    return result;
}

NAPI_MODULE_INIT()
{
    Display *display = XOpenDisplay(NULL);
    int event, error, major, minor;
    napi_property_descriptor methods[] = {
        {"moveRelativePointer", NULL, move_pointer, NULL, NULL, NULL, napi_default, display},
        {"getMousePos", NULL, pointer_position, NULL, NULL, NULL, napi_default, display},
        {"getScreenSize", NULL, screen_size, NULL, NULL, NULL, napi_default, display},
        {"moveMouse", NULL, move_mouse, NULL, NULL, NULL, napi_default, display},
        {"mouseToggle", NULL, mouse_toggle, NULL, NULL, NULL, napi_default, display},
        {"scrollMouse", NULL, scroll_mouse, NULL, NULL, NULL, napi_default, display}
    };
    if (!display || !XTestQueryExtension(display, &event, &error, &major, &minor) ||
        napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) != napi_ok ||
        napi_add_env_cleanup_hook(env, close_display, display) != napi_ok) {
        if (display) XCloseDisplay(display);
        napi_throw_error(env, NULL, "Could not initialize XTEST pointer input");
        return NULL;
    }
    return exports;
}
