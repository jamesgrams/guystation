/* Show an 8-bit Xvfb desktop on the TV without changing the TV's video mode.
 * The game can animate its palette without changing any framebuffer pixels. */
#include <SDL2/SDL.h>
#include <SDL2/SDL_syswm.h>
#include <X11/Xutil.h>
#include <X11/extensions/XTest.h>
#include <X11/extensions/Xfixes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static Display *guest;
static int width, height, button_count;
static Uint8 keys[256], buttons[256];
static XErrorHandler previous_error;

/* DirectDraw can free a palette between listing it and reading its colors. */
static int display_error(Display *d, XErrorEvent *e)
{
    if (d == guest && e->error_code == BadColor) return 0;
    return previous_error(d, e);
}

static void release_input(void)
{
    for (int i = 1; i < 256; i++) {
        if (keys[i]) XTestFakeKeyEvent(guest, i, False, CurrentTime);
        if (buttons[i]) XTestFakeButtonEvent(guest, i, False, CurrentTime);
        keys[i] = buttons[i] = 0;
    }
    XFlush(guest);
}

/* Both X servers use the same X11 keycodes. SDL scancodes are USB codes.
 * Use the native events for wheel buttons and synthetic Escape as well. */
static void forward(const XEvent *e, const SDL_Rect *view)
{
    if (e->type == KeyPress || e->type == KeyRelease) {
        KeyCode key = e->xkey.keycode;
        keys[key] = e->type == KeyPress;
        XTestFakeKeyEvent(guest, key, keys[key], CurrentTime);
    } else if (e->type == MotionNotify || e->type == ButtonPress || e->type == ButtonRelease) {
        int x = (e->type == MotionNotify ? e->xmotion.x : e->xbutton.x) - view->x;
        int y = (e->type == MotionNotify ? e->xmotion.y : e->xbutton.y) - view->y;
        if (e->type == ButtonPress && (x < 0 || y < 0 || x >= view->w || y >= view->h)) return;
        x = SDL_max(0, SDL_min(x * width / view->w, width - 1));
        y = SDL_max(0, SDL_min(y * height / view->h, height - 1));
        XTestFakeMotionEvent(guest, DefaultScreen(guest), x, y, CurrentTime);
        if (e->type != MotionNotify && e->xbutton.button && e->xbutton.button <= (unsigned)button_count) {
            unsigned button = e->xbutton.button;
            buttons[button] = e->type == ButtonPress;
            XTestFakeButtonEvent(guest, button, buttons[button], CurrentTime);
        }
    }
}

static void cursor(Uint32 *pixels, int stride)
{
    XFixesCursorImage *c = XFixesGetCursorImage(guest);
    if (!c) return;
    for (int y = 0; y < c->height; y++) {
        int dy = c->y - c->yhot + y;
        if (dy < 0 || dy >= height) continue;
        for (int x = 0; x < c->width; x++) {
            int dx = c->x - c->xhot + x;
            if (dx < 0 || dx >= width) continue;
            /* XFixes returns premultiplied ARGB, one unsigned long per pixel. */
            Uint32 src = c->pixels[y * c->width + x], inv = 255 - (src >> 24);
            Uint32 *dst = pixels + dy * stride + dx;
            Uint32 red = ((*dst >> 16) & 255) * inv / 255;
            Uint32 green = ((*dst >> 8) & 255) * inv / 255;
            Uint32 blue = (*dst & 255) * inv / 255;
            *dst = 0xff000000 | (src + (red << 16) + (green << 8) + blue);
        }
    }
    XFree(c);
}

static int frame(SDL_Texture *texture)
{
    Window root = DefaultRootWindow(guest);
    int count, pitch;
    Colormap *maps = XListInstalledColormaps(guest, root, &count);
    XColor colors[256];
    Uint32 rgb[256];
    for (int i = 0; i < 256; i++) colors[i].pixel = i;
    int ok = maps && count && XQueryColors(guest, maps[0], colors, 256);
    if (maps) XFree(maps);
    if (!ok && !XQueryColors(guest, DefaultColormap(guest, DefaultScreen(guest)), colors, 256)) return 0;
    for (int i = 0; i < 256; i++) {
        rgb[i] = 0xff000000 | ((colors[i].red >> 8) << 16) |
                 (colors[i].green & 0xff00) | (colors[i].blue >> 8);
    }
    XImage *image = XGetImage(guest, root, 0, 0, width, height, AllPlanes, ZPixmap);
    if (!image) return 0;
    void *buffer;
    if (image->bits_per_pixel != 8 || SDL_LockTexture(texture, NULL, &buffer, &pitch)) {
        XDestroyImage(image);
        return 0;
    }
    int stride = pitch / sizeof(Uint32);
    Uint32 *pixels = buffer;
    for (int y = 0; y < height; y++) {
        Uint8 *row = (Uint8 *)image->data + y * image->bytes_per_line;
        for (int x = 0; x < width; x++) pixels[y * stride + x] = rgb[row[x]];
    }
    XDestroyImage(image);
    cursor(pixels, stride);
    SDL_UnlockTexture(texture);
    return 1;
}

int main(int argc, char **argv)
{
    if (argc != 4) return 2;
    /* Open only Xvfb with the private cookie. SDL must use the original
     * host display and credentials, including for later GPU connections. */
    const char *auth = getenv("XAUTHORITY");
    char *saved = auth ? strdup(auth) : NULL;
    if ((auth && !saved) || setenv("XAUTHORITY", argv[2], 1)) return 1;
    guest = XOpenDisplay(argv[1]);
    if (saved ? setenv("XAUTHORITY", saved, 1) : unsetenv("XAUTHORITY")) return 1;
    free(saved);
    if (!guest) return 1;
    int screen = DefaultScreen(guest), event, error, major, minor;
    if (DefaultDepth(guest, screen) != 8 || DefaultVisual(guest, screen)->class != PseudoColor ||
        !XTestQueryExtension(guest, &event, &error, &major, &minor) ||
        !XFixesQueryExtension(guest, &event, &error)) return 1;
    width = DisplayWidth(guest, screen);
    height = DisplayHeight(guest, screen);
    Uint8 mapping[256];
    button_count = XGetPointerMapping(guest, mapping, sizeof(mapping));

    SDL_setenv("SDL_VIDEODRIVER", "x11", 1);
    SDL_SetHint(SDL_HINT_VIDEO_MINIMIZE_ON_FOCUS_LOSS, "0");
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "linear");
    if (SDL_Init(SDL_INIT_VIDEO)) return 1;
    SDL_Window *window = SDL_CreateWindow(argv[3], SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
        width, height, SDL_WINDOW_FULLSCREEN_DESKTOP);
    SDL_Renderer *renderer = window ? SDL_CreateRenderer(window, -1, 0) : NULL;
    SDL_Texture *texture = renderer ? SDL_CreateTexture(renderer, SDL_PIXELFORMAT_ARGB8888,
        SDL_TEXTUREACCESS_STREAMING, width, height) : NULL;
    if (!texture) {
        fprintf(stderr, "Could not open indexed display: %s\n", SDL_GetError());
        SDL_Quit();
        return 1;
    }
    SDL_ShowCursor(SDL_DISABLE);
    SDL_EventState(SDL_SYSWMEVENT, SDL_ENABLE);
    previous_error = XSetErrorHandler(display_error);
    int ready = 0, running = 1;
    while (running) {
        Uint64 start = SDL_GetPerformanceCounter();
        int w, h;
        SDL_GetWindowSize(window, &w, &h);
        SDL_Rect view = {0, 0, SDL_max(1, SDL_min(w, h * width / height)),
                               SDL_max(1, SDL_min(h, w * height / width))};
        view.x = (w - view.w) / 2;
        view.y = (h - view.h) / 2;
        SDL_Event e;
        while (SDL_PollEvent(&e)) {
            if (e.type == SDL_QUIT) running = 0;
            if (e.type == SDL_WINDOWEVENT && e.window.event == SDL_WINDOWEVENT_FOCUS_LOST) release_input();
            if (e.type == SDL_SYSWMEVENT && (SDL_GetWindowFlags(window) & SDL_WINDOW_INPUT_FOCUS))
                forward(&e.syswm.msg->msg.x11.event, &view);
        }
        if (!running) break;
        if (ready && (SDL_GetWindowFlags(window) & SDL_WINDOW_MINIMIZED)) {
            SDL_WaitEventTimeout(NULL, 100);
            continue;
        }
        if (!frame(texture) || SDL_RenderClear(renderer) || SDL_RenderCopy(renderer, texture, NULL, &view)) {
            running = -1;
            break;
        }
        SDL_RenderPresent(renderer);
        if (!ready) {
            puts("ready");
            fflush(stdout);
            ready = 1;
        }
        Uint64 elapsed = (SDL_GetPerformanceCounter() - start) * 1000 / SDL_GetPerformanceFrequency();
        if (elapsed < 16) SDL_Delay(16 - elapsed);
    }
    release_input();
    XSetErrorHandler(previous_error);
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_Quit();
    XCloseDisplay(guest);
    return running < 0;
}
