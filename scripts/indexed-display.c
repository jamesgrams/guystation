/* Scale a fixed-size Xvfb desktop without changing the host video mode.
 * An 8-bit game can animate its palette without changing framebuffer pixels. */
#include <SDL2/SDL.h>
#include <SDL2/SDL_syswm.h>
#include <X11/Xutil.h>
#include <X11/extensions/XTest.h>
#include <X11/extensions/Xfixes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static Display *guest;
static int width, height, button_count, indexed;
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

static void move_pointer(int x, int y, const SDL_Rect *view, const SDL_Rect *source)
{
    x = source->x + SDL_max(0, SDL_min(x * source->w / view->w, source->w - 1));
    y = source->y + SDL_max(0, SDL_min(y * source->h / view->h, source->h - 1));
    XTestFakeMotionEvent(guest, DefaultScreen(guest), x, y, CurrentTime);
}

/* Both X servers use the same X11 keycodes. SDL scancodes are USB codes.
 * Use the native events for wheel buttons and synthetic Escape as well. */
static void forward(const XEvent *e, const SDL_Rect *view, const SDL_Rect *source)
{
    if (e->type == KeyPress || e->type == KeyRelease) {
        KeyCode key = e->xkey.keycode;
        keys[key] = e->type == KeyPress;
        XTestFakeKeyEvent(guest, key, keys[key], CurrentTime);
    } else if (e->type == MotionNotify || e->type == ButtonPress || e->type == ButtonRelease) {
        int x = (e->type == MotionNotify ? e->xmotion.x : e->xbutton.x) - view->x;
        int y = (e->type == MotionNotify ? e->xmotion.y : e->xbutton.y) - view->y;
        if (e->type == ButtonPress && (x < 0 || y < 0 || x >= view->w || y >= view->h)) return;
        move_pointer(x, y, view, source);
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

static int palette(Window root, Uint32 *rgb)
{
    int count;
    Colormap *maps = XListInstalledColormaps(guest, root, &count);
    XColor colors[256];
    for (int i = 0; i < 256; i++) colors[i].pixel = i;
    int ok = maps && count && XQueryColors(guest, maps[0], colors, 256);
    if (maps) XFree(maps);
    if (!ok && !XQueryColors(guest, DefaultColormap(guest, DefaultScreen(guest)), colors, 256)) return 0;
    for (int i = 0; i < 256; i++) {
        rgb[i] = 0xff000000 | ((colors[i].red >> 8) << 16) |
                 (colors[i].green & 0xff00) | (colors[i].blue >> 8);
    }
    return 1;
}

/* Look for a persistent, centered picture surrounded by a solid matte.
 * Inspect the game before compositing the mouse. A dark scene or a fade
 * must not zoom further in, and a larger scene must reveal its edges. */
static void fit_picture(SDL_Rect *source, const Uint32 *pixels, int stride)
{
    static SDL_Rect candidate;
    static int matches;
    const Uint32 border = pixels[0];
    int left = width, top = height, right = 0, bottom = 0;
    for (int y = 0; y < height; y++) {
        const Uint32 *row = pixels + y * stride;
        int x = 0;
        while (x < width && row[x] == border) x++;
        if (x == width) continue;
        left = SDL_min(left, x);
        top = SDL_min(top, y);
        x = width;
        while (row[x - 1] == border) x--;
        right = SDL_max(right, x);
        bottom = y + 1;
        if (left == 0 && right == width) break;
    }
    if (left < source->x || top < source->y ||
        right > source->x + source->w || bottom > source->y + source->h)
        *source = (SDL_Rect){0, 0, width, height};

    if (source->w != width || right == 0 || left < 8 || top < 8 ||
        abs(width - right - left) > 3 || abs(height - bottom - top) > 3) {
        matches = 0;
        return;
    }
    /* Avoid zooming in on a centered message box or a splash logo.
     * Keep an extra pixel or two of matte for dark edges. */
    int x = SDL_min(left, width - right), y = SDL_min(top, height - bottom);
    SDL_Rect picture = {x, y, width - 2 * x, height - 2 * y};
    int w = picture.w, h = picture.h;
    if (w < 320 || h < 200 || (abs(3*w - 4*h) > 8 && abs(5*w - 8*h) > 16 &&
                               abs(9*w - 16*h) > 32)) {
        matches = 0;
        return;
    }
    if (!SDL_RectEquals(&picture, &candidate)) {
        candidate = picture;
        matches = 0;
    }
    if (++matches >= 4) *source = picture;
}

static int frame(SDL_Texture *texture, SDL_Rect *source)
{
    Window root = DefaultRootWindow(guest);
    Uint32 rgb[256];
    if (indexed && !palette(root, rgb)) return 0;
    XImage *image = XGetImage(guest, root, 0, 0, width, height, AllPlanes, ZPixmap);
    if (!image) return 0;
    void *buffer;
    int pitch;
    if (image->bits_per_pixel != (indexed ? 8 : 32) || SDL_LockTexture(texture, NULL, &buffer, &pitch)) {
        XDestroyImage(image);
        return 0;
    }
    int stride = pitch / sizeof(Uint32);
    Uint32 *pixels = buffer;
    for (int y = 0; y < height; y++) {
        Uint8 *row = (Uint8 *)image->data + y * image->bytes_per_line;
        Uint32 *dst = pixels + y * stride;
        if (indexed) {
            for (int x = 0; x < width; x++) dst[x] = rgb[row[x]];
        } else {
            // 24-bit Xvfb stores each pixel as 0xXXRRGGBB. Discard the padding.
            const Uint32 *src = (const Uint32 *)row;
            for (int x = 0; x < width; x++) dst[x] = 0xff000000 | src[x];
        }
    }
    XDestroyImage(image);
    static Uint32 last_check;
    Uint32 now = SDL_GetTicks();
    if (!indexed && now - last_check >= 100) {
        fit_picture(source, pixels, stride);
        last_check = now;
    }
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
    Visual *visual = DefaultVisual(guest, screen);
    indexed = DefaultDepth(guest, screen) == 8 && visual->class == PseudoColor;
    int truecolor = DefaultDepth(guest, screen) == 24 && visual->class == TrueColor &&
        visual->red_mask == 0xff0000 && visual->green_mask == 0xff00 && visual->blue_mask == 0xff;
    if ((!indexed && !truecolor) ||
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
        fprintf(stderr, "Could not open scaled display: %s\n", SDL_GetError());
        SDL_Quit();
        return 1;
    }
    SDL_ShowCursor(SDL_DISABLE);
    SDL_EventState(SDL_SYSWMEVENT, SDL_ENABLE);
    previous_error = XSetErrorHandler(display_error);
    int ready = 0, running = 1;
    SDL_Rect source = {0, 0, width, height}, view = source;
    while (running) {
        Uint64 start = SDL_GetPerformanceCounter();
        SDL_Event e;
        while (SDL_PollEvent(&e)) {
            if (e.type == SDL_QUIT) running = 0;
            if (e.type == SDL_WINDOWEVENT && e.window.event == SDL_WINDOWEVENT_FOCUS_LOST) release_input();
            if (e.type == SDL_SYSWMEVENT && (SDL_GetWindowFlags(window) & SDL_WINDOW_INPUT_FOCUS))
                forward(&e.syswm.msg->msg.x11.event, &view, &source);
        }
        if (!running) break;
        if (ready && (SDL_GetWindowFlags(window) & SDL_WINDOW_MINIMIZED)) {
            SDL_WaitEventTimeout(NULL, 100);
            continue;
        }
        SDL_Rect previous = source;
        if (!frame(texture, &source)) {
            running = -1;
            break;
        }
        int w, h;
        SDL_GetWindowSize(window, &w, &h);
        view.w = SDL_max(1, SDL_min(w, h * source.w / source.h));
        view.h = SDL_max(1, SDL_min(h, w * source.h / source.w));
        view.x = (w - view.w) / 2;
        view.y = (h - view.h) / 2;
        // Keep a stationary cursor over the same point on the host when
        // a larger menu opens or a bordered game scene first appears.
        if (!SDL_RectEquals(&previous, &source) && SDL_GetMouseFocus() == window) {
            int x, y;
            SDL_GetMouseState(&x, &y);
            move_pointer(x - view.x, y - view.y, &view, &source);
        }
        if (SDL_RenderClear(renderer) || SDL_RenderCopy(renderer, texture, &source, &view)) {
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
