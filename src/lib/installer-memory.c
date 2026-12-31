// InstallShield 6 can overflow its memory check on a modern PC. Limit
// Wine's reported RAM for these installers only. No resource limits or
// system settings change, and the installed game gets the original values.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <sys/sysinfo.h>

int sysinfo(struct sysinfo *info) {
    int (*original)(struct sysinfo *) = dlsym(RTLD_NEXT, "sysinfo");
    int result = original(info);
    if (result != 0 || info->mem_unit == 0) return result;
    unsigned long mb = 1024UL * 1024 / info->mem_unit;
    if (mb && info->totalram > 512 * mb) {
        info->totalram = 512 * mb;
        info->freeram = 360 * mb;
        info->bufferram = info->sharedram = 0;
        info->totalswap = info->freeswap = 256 * mb;
    }
    return result;
}
