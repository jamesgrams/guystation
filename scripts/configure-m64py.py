from PyQt5.QtCore import QSettings

# With embedded video, M64Py saves its window size as the game's resolution.
# Use M64Py's own settings store so Qt preserves other preferences and paths.
settings = QSettings("m64py", "m64py")
if str(settings.value("enable_vidext")) != "0":
    settings.setValue("enable_vidext", 0)
    settings.sync()
    if settings.status() != QSettings.NoError:
        raise SystemExit("Could not save M64Py's video setting in " + settings.fileName())
