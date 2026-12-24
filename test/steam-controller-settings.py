import importlib.util
import io
import os
from contextlib import redirect_stdout
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


script = Path(__file__).resolve().parents[1] / "scripts" / "steam-controller-settings.py"
spec = importlib.util.spec_from_file_location("steam_settings", str(script))
settings = importlib.util.module_from_spec(spec)
spec.loader.exec_module(settings)


class SteamPreferences(unittest.TestCase):
    def test_preserves_sibling_settings_and_formatting(self):
        original = (b'"UserLocalConfigStore"\r\n{\r\n'
                    b'\t"Controller_CheckGuideButton" "1" // keep this comment\r\n'
                    b'\t"system" { "ControllerConnectNotificationToast" "true" '
                    b'"ControllerConnectNotificationSound" "0" "Other" "a } \\" quote" }\r\n'
                    b'\t"Game" { "ControllerConnectNotificationToast" "1" }\r\n}\r\n')
        expected = original.replace(b'"1" //', b'"0" //').replace(b'"true"', b'"0"')
        self.assertEqual(settings.controller_settings(original), expected)
        self.assertEqual(settings.controller_settings(expected), expected)

    def test_missing_sections(self):
        original = b'"UserLocalConfigStore"\r\n{\r\n\t"Friends" { "order" "12" }\r\n}\r\n'
        updated = settings.controller_settings(original)
        for key in (b"Controller_CheckGuideButton", b"ControllerConnectNotificationToast",
                    b"ControllerConnectNotificationSound"):
            self.assertEqual(updated.count(b'"' + key + b'"\t\t"0"'), 1)
        self.assertIn(b'\r\n\t"Friends" { "order" "12" }', updated)
        self.assertEqual(updated.replace(b"\r\n", b"").count(b"\n"), 0)
        self.assertEqual(settings.controller_settings(updated), updated)

    def test_closed_client_only_and_invalid_config_survives(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "localconfig.vdf"
            source = b'"UserLocalConfigStore" { "system" {} }'
            file.write_bytes(source)
            file.chmod(0o640)
            with patch.object(settings, "steam_running", return_value=True):
                self.assertFalse(settings.configure(file))
            self.assertEqual(file.read_bytes(), source)
            with patch.object(settings, "steam_running", side_effect=[False, True]):
                self.assertFalse(settings.configure(file))
            self.assertEqual(file.read_bytes(), source)
            self.assertEqual(list(file.parent.iterdir()), [file])
            with patch.object(settings, "steam_running", return_value=False):
                settings.configure(file)
                inode = file.stat().st_ino
                settings.configure(file)
            self.assertEqual(file.stat().st_ino, inode)
            self.assertEqual(file.stat().st_mode & 0o777, 0o640)
            self.assertEqual(file.stat().st_uid, os.getuid())
            for malformed in (b'"UserLocalConfigStore" { "system" {', b'"UserLocalConfigStore" { "system" "wrong" }',
                              b'"UserLocalConfigStore" { "Controller_CheckGuideButton" {} }'):
                file.write_bytes(malformed)
                with self.assertRaises(ValueError):
                    settings.configure(file)
                self.assertEqual(file.read_bytes(), malformed)

    def test_setup_before_login_and_next_cold_launch(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            native = home / ".local/share/Steam"
            snap = home / "snap/steam/common/.local/share/Steam"
            with patch.object(Path, "home", return_value=home), patch.object(os, "getuid", return_value=1000), \
                    patch.object(settings, "steam_running") as running, \
                    patch.object(settings, "configure", return_value=True) as configure:
                running.return_value = False
                output = io.StringIO()
                with redirect_stdout(output):
                    settings.main(setup=True)
                self.assertIn("Sign in to Steam", output.getvalue())
                configure.assert_not_called()

                accounts = []
                for steam, account in ((native, "11"), (snap, "22")):
                    profile = steam / "userdata" / account / "config/localconfig.vdf"
                    profile.parent.mkdir(parents=True)
                    profile.touch()
                    accounts.append(profile)
                (home / ".steam").mkdir()
                (home / ".steam/steam").symlink_to(native)
                running.return_value = True
                output = io.StringIO()
                with redirect_stdout(output):
                    settings.main(setup=True)
                self.assertIn("Steam is running", output.getvalue())
                configure.assert_not_called()

                running.return_value = False
                output = io.StringIO()
                with redirect_stdout(output):
                    settings.main()  # Normal GuyStation Steam launch after exiting the client.
                self.assertEqual(output.getvalue(), "")
                self.assertCountEqual([args[0][0] for args in configure.call_args_list], accounts)


if __name__ == "__main__":
    unittest.main()
