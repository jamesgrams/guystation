import copy
from importlib.machinery import SourceFileLoader
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch


guard = SourceFileLoader("switch2_local", str(Path(__file__).resolve().parents[1] /
                                              "scripts/switch2-local.py")).load_module()


def radio(port, name, address):
    return {"id": {"port": port, "vendor": "0001", "product": "0002", "address": address},
            "name": name, "powered": True, "busy": False}


class Radios:
    def __init__(self):
        self.target = radio("1-1.2", "hci1", "01:02:03:04:05:06")
        self.host = radio("3-4", "hci0", "07:08:09:0A:0B:0C")
        self.radios = {"1-1.2": self.target, "3-4": self.host}
        self.writes = []

    def snapshot(self):
        return copy.deepcopy(self.radios)

    def check_controller(self, unused):
        return True

    def power(self, expected, value, keep=None):
        current = guard.identify(self.radios, expected)
        if keep is not None:
            assert guard.identify(self.radios, keep)["powered"]
        if current["powered"] != value:
            self.writes.append((current["id"]["port"], value))
            current["powered"] = value


class BusError(Exception):
    def get_dbus_name(self):
        return self.args[0]


class ControllerRadioTest(unittest.TestCase):
    def setUp(self):
        self.r = Radios()
        self.config = {"target": self.r.target["id"].copy(), "keep": self.r.host["id"].copy()}

    def usb_fixture(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        bus = Path(temp.name)
        driver = bus / "drivers/btusb"
        driver.mkdir(parents=True)
        (driver / "bind").touch()
        for port, radio in self.r.radios.items():
            usb = bus / "devices" / port
            usb.mkdir(parents=True)
            (usb / "idVendor").write_text(radio["id"]["vendor"])
            (usb / "idProduct").write_text(radio["id"]["product"])
            for number in (0, 1):
                interface = usb / "{}:1.{}".format(port, number)
                interface.mkdir()
                (interface / "bInterfaceNumber").write_text("0" + str(number))
                (interface / "bInterfaceClass").write_text("e0")
        return bus, driver

    def test_recover_orphaned_target_on_start_and_after_guest_returns(self):
        bus, driver = self.usb_fixture()
        target = self.r.target
        port = target["id"]["port"]
        self.r.radios.pop(port)
        bind = driver / "bind"
        interface = bus / "devices" / port / (port + ":1.0")
        bind_events = []
        def enumerate_host(_):
            if not (interface / "driver").exists():
                self.assertEqual(bind.read_text(), interface.name)
                bind_events.append(interface.name)
                bind.write_text("")
                (interface / "driver").symlink_to(driver)
            self.r.radios[port] = target
        def launch(selected):
            self.assertEqual(selected, target)
            self.r.radios.pop(port)
            (interface / "driver").unlink()
            return Mock(returncode=0, poll=Mock(return_value=0))
        recover = guard.reattach_target
        with patch.object(guard, "reattach_target", side_effect=lambda radios, config: recover(radios, config, bus)), \
                patch.object(guard.time, "sleep", side_effect=enumerate_host):
            guard.supervise(self.r, self.config, launch, lambda: False)
        self.assertEqual(bind_events, [interface.name, interface.name])
        self.assertEqual(self.r.writes, [(port, False), (port, True)])
        self.assertTrue(self.r.host["powered"] and target["powered"])

    def test_rebind_rejects_other_hardware_and_never_steals_a_driver(self):
        bus, driver = self.usb_fixture()
        available = self.r.snapshot()
        target = available.pop("1-1.2")
        interface = bus / "devices/1-1.2/1-1.2:1.0"
        other_driver = bus / "drivers/usbfs"
        other_driver.mkdir()
        (interface / "driver").symlink_to(other_driver)
        with self.assertRaisesRegex(RuntimeError, "another driver"):
            guard.reattach_target(available, self.config, bus)
        (interface / "driver").unlink()
        with self.assertRaisesRegex(RuntimeError, "has changed"):
            guard.reattach_target({}, self.config, bus)
        for override in ({"port": "3-4"}, {"address": self.config["keep"]["address"]},
                         {"port": "../devices/3-4"}, {"product": "ffff"}):
            config = dict(self.config, target=dict(target["id"], **override))
            with self.assertRaises(RuntimeError):
                guard.reattach_target(available, config, bus)
        (interface / "driver").symlink_to(driver)
        guard.reattach_target(available, self.config, bus)
        self.assertEqual((driver / "bind").read_text(), "")

    def test_power_and_restore_selected_radio_only(self):
        seen = []

        def launch(target):
            self.assertFalse(self.r.target["powered"])
            self.assertTrue(self.r.host["powered"])
            seen.append(target["name"])
            return Mock(returncode=0, poll=Mock(return_value=0))

        for powered in (True, False):
            self.r.target["powered"] = powered
            guard.supervise(self.r, self.config, launch, lambda: False)
            self.assertEqual(self.r.target["powered"], powered)
        self.assertEqual(seen, ["hci1", "hci1"])
        self.assertEqual(self.r.writes, [("1-1.2", False), ("1-1.2", True)])

    def bluez(self):
        probe = guard.Radios.__new__(guard.Radios)
        probe.bus = Mock()
        probe.dbus = Mock(DBusException=BusError, Boolean=bool)
        probe.pending_power = None
        probe.snapshot = self.r.snapshot
        probe.check_controller = self.r.check_controller
        props = probe.dbus.Interface.return_value
        props.Get.return_value = self.config["target"]["address"]
        return probe, props

    def test_late_power_off_is_reconciled_and_restored(self):
        # The first delay completes within initial reconciliation; the second
        # leaves a stale Powered=True snapshot when cleanup starts.
        for delay in (0.3, guard.POWER_SETTLE_TIMEOUT + 0.3):
            with self.subTest(delay=delay):
                probe, props = self.bluez()
                elapsed = 0.0
                off_pending = False
                def advance(seconds):
                    nonlocal elapsed, off_pending
                    elapsed += seconds
                    if off_pending and elapsed >= delay:
                        self.r.target["powered"] = False
                        off_pending = False
                def power(interface, key, on, timeout):
                    nonlocal off_pending
                    if not on:
                        off_pending = True
                        raise BusError("org.freedesktop.DBus.Error.NoReply")
                    self.assertFalse(self.r.target["powered"])
                    self.r.target["powered"] = True
                props.Set.side_effect = power
                launch = Mock(return_value=Mock(returncode=0, poll=Mock(return_value=0)))
                with patch.object(guard.time, "monotonic", side_effect=lambda: elapsed), \
                        patch.object(guard.time, "sleep", side_effect=advance):
                    if delay < guard.POWER_SETTLE_TIMEOUT:
                        guard.supervise(probe, self.config, launch, lambda: False)
                        launch.assert_called_once()
                    else:
                        with self.assertRaisesRegex(RuntimeError, "did not confirm"):
                            guard.supervise(probe, self.config, launch, lambda: False)
                        launch.assert_not_called()
                self.assertTrue(self.r.target["powered"])
                self.assertTrue(self.r.host["powered"])
                self.assertIsNone(probe.pending_power)
                self.assertEqual([call[0][2] for call in props.Set.call_args_list], [False, True])
                for call in probe.bus.get_object.call_args_list:
                    self.assertEqual(call[0], ("org.bluez", "/org/bluez/hci1"))

    def test_definitive_power_error_does_not_wait_or_send_a_restore(self):
        probe, props = self.bluez()
        props.Set.side_effect = BusError("org.freedesktop.DBus.Error.AccessDenied")
        with patch.object(guard.time, "sleep") as wait:
            with self.assertRaisesRegex(BusError, "AccessDenied"):
                guard.supervise(probe, self.config, Mock(), lambda: False)
        wait.assert_not_called()
        props.Set.assert_called_once()
        self.assertTrue(self.r.target["powered"])

    def test_unanswered_power_off_does_not_report_radio_restored(self):
        probe, props = self.bluez()
        props.Set.side_effect = BusError("org.freedesktop.DBus.Error.NoReply")
        launch = Mock()
        with patch.object(guard.time, "monotonic", side_effect=range(100)), \
                patch.object(guard.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "Could not restore"):
                guard.supervise(probe, self.config, launch, lambda: False)
        self.assertEqual(probe.pending_power, (self.config["target"], False))
        props.Set.assert_called_once()
        launch.assert_not_called()

    def test_replacement_during_pending_power_change_receives_no_writes(self):
        probe, props = self.bluez()
        def replace(*args, **kwargs):
            self.r.target["id"]["address"] = "another radio"
            raise BusError("org.freedesktop.DBus.Error.NoReply")
        props.Set.side_effect = replace
        with self.assertRaisesRegex(RuntimeError, "has changed"):
            probe.power(self.config["target"], False, keep=self.config["keep"])
        with self.assertRaisesRegex(RuntimeError, "has changed"):
            probe.power(self.config["target"], True)
        props.Set.assert_called_once()

    def test_invalid_target_does_not_change_power(self):
        launch = Mock()
        for issue in ("busy", "wrong radio", "normal radio off", "normal radio selected"):
            self.setUp()
            if issue == "busy":
                self.r.target["busy"] = True
            elif issue == "wrong radio":
                self.r.target["id"]["product"] = "9999"
            elif issue == "normal radio off":
                self.r.host["powered"] = False
            else:
                self.config["target"] = self.config["keep"]
            with self.assertRaises(RuntimeError):
                guard.supervise(self.r, self.config, launch, lambda: False)
            self.assertFalse(self.r.writes)
        launch.assert_not_called()

    def test_losing_host_stops_worker_and_restores_target(self):
        child = Mock(returncode=None, poll=Mock(return_value=None))
        def launch(target):
            self.r.host["powered"] = False
            return child
        with self.assertRaisesRegex(RuntimeError, "lost power"):
            guard.supervise(self.r, self.config, launch, lambda: False)
        child.terminate.assert_called_once_with()
        self.assertFalse(self.r.host["powered"])
        self.assertTrue(self.r.target["powered"])

    def test_index_changes_and_bad_runtime(self):
        self.r.target["name"] = "hci7"
        def launch(target):
            self.assertEqual(target["name"], "hci7")
            raise OSError("Runtime missing")
        with self.assertRaises(OSError):
            guard.supervise(self.r, self.config, launch, lambda: False)
        self.assertTrue(self.r.target["powered"])

    def test_ignores_replacement_at_original_port_when_restoring(self):
        def launch(target):
            self.r.target["id"]["address"] = "new address"
            return Mock(returncode=0, poll=Mock(return_value=0))
        with patch.object(guard.time, "monotonic", side_effect=[0, 0, 6]):
            with self.assertRaisesRegex(RuntimeError, "Could not restore"):
                guard.supervise(self.r, self.config, launch, lambda: False)
        self.assertEqual(self.r.writes, [("1-1.2", False)])

    def test_retry_incomplete_management_info_before_claiming(self):
        probe = guard.Radios.__new__(guard.Radios)
        good = "addr 01:02:03:04:05:06 version 6\nsupported settings: powered br/edr\n"
        snapshots = iter(["hci1:\n", "addr 00:00:00:00:00:00 version 0\nsupported settings:\n", good])
        def management(radio, action):
            self.assertTrue(self.r.target["powered"], "Queried firmware after powering the adapter off")
            return next(snapshots) if action == "info" else ""
        probe.management = management
        self.r.check_controller = probe.check_controller
        child = Mock(returncode=0, poll=Mock(return_value=0))
        launch = Mock(return_value=child)
        with patch.object(guard.time, "sleep") as wait:
            guard.supervise(self.r, self.config, launch, lambda: False)
        self.assertEqual(wait.call_count, 2)
        self.assertEqual(launch.call_count, 1)
        self.assertEqual(self.r.writes, [("1-1.2", False), ("1-1.2", True)])

    def test_recheck_identity_and_busy_during_recovery(self):
        for key in ("busy", "port"):
            self.setUp()
            def waiting(target):
                if key == "busy":
                    self.r.target["busy"] = True
                else:
                    self.r.target["id"]["port"] = "1-2"
                return False
            self.r.check_controller = waiting
            with patch.object(guard.time, "sleep") as wait:
                with self.assertRaisesRegex(RuntimeError, "discovering|has changed"):
                    guard.checked(self.r, self.config)
            self.assertEqual(wait.call_count, 1)
            self.assertFalse(self.r.writes)

    def test_wrong_management_address_is_terminal(self):
        probe = guard.Radios.__new__(guard.Radios)
        probe.management = Mock(return_value="addr 02:02:03:04:05:06 version 6\n")
        self.r.check_controller = probe.check_controller
        with patch.object(guard.time, "sleep") as wait:
            with self.assertRaisesRegex(RuntimeError, "does not match"):
                guard.checked(self.r, self.config)
        wait.assert_not_called()

    def test_unready_adapter_times_out_without_writes(self):
        self.r.check_controller = Mock(return_value=False)
        with patch.object(guard.time, "monotonic", side_effect=[0, 7]):
            with self.assertRaisesRegex(RuntimeError, "did not report ready"):
                guard.checked(self.r, self.config)
        self.assertFalse(self.r.writes)

    def test_configuration_protects_original(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / "adapter.json"
            guard.configure(self.r, "1-1.2", "3-4", config)
            self.assertEqual(json.loads(config.read_text()), self.config)
            with self.assertRaisesRegex(RuntimeError, "cannot be reassigned"):
                guard.configure(self.r, "3-4", "1-1.2", config)
            self.assertFalse(self.r.writes)

    def multiple_radios(self, filename):
        self.extra = radio("3-7", "hci2", "12:34:56:78:9A:BC")
        self.r.radios["3-7"] = self.extra
        guard.configure(self.r, "1-1.2", "3-4", filename, ["3-7"])
        return json.loads(filename.read_text())

    def test_independent_reservations_and_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            filename = Path(tmp) / "adapter.json"
            config = self.multiple_radios(filename)
            self.assertEqual(config, dict(self.config, extraTargets=[self.extra["id"]]))
            def reserve():
                return guard.reserve_radio(self.r, config, filename, lambda: False)
            with reserve() as (first, _):
                self.assertEqual(first, self.config)
                # QEMU has claimed this adapter. Another worker must skip the
                # lock before trying to reattach or even inspect its firmware.
                del self.r.radios["1-1.2"]
                with patch.object(guard, "reattach_target", side_effect=AssertionError("active USB radio")):
                    with reserve() as (second, target):
                        self.assertEqual(second["target"], self.extra["id"])
                        with self.assertRaisesRegex(RuntimeError, "in use"), reserve():
                            self.fail("Third session acquired a busy adapter")
                        child = Mock(returncode=0, poll=Mock(return_value=0))
                        guard.supervise(self.r, second, lambda target: child, lambda: False, target)
                    with reserve() as (again, _):
                        self.assertEqual(again, second)
                self.r.radios["1-1.2"] = self.r.target
            with reserve() as (again, _):
                self.assertEqual(again, self.config)
            self.assertEqual(self.r.writes, [("3-7", False), ("3-7", True)])

    def test_missing_busy_or_replaced_slot_is_skipped(self):
        with tempfile.TemporaryDirectory() as tmp:
            filename = Path(tmp) / "adapter.json"
            config = self.multiple_radios(filename)
            self.r.target["busy"] = True
            with guard.reserve_radio(self.r, config, filename, lambda: False) as (selected, _):
                self.assertEqual(selected["target"], self.extra["id"])
            self.r.target["busy"] = False
            self.r.target["id"]["address"] = "12:34:56:78:9A:BB"
            with guard.reserve_radio(self.r, config, filename, lambda: False) as (selected, _):
                self.assertEqual(selected["target"], self.extra["id"])
            del self.r.radios["1-1.2"]
            with patch.object(guard, "reattach_target", side_effect=RuntimeError("missing")):
                with guard.reserve_radio(self.r, config, filename, lambda: False) as (selected, _):
                    self.assertEqual(selected["target"], self.extra["id"])
                with self.assertRaisesRegex(RuntimeError, "missing"), \
                        guard.reserve_radio(self.r, config, filename, lambda: False, "1-1.2"):
                    self.fail("Port override fell through to a different adapter")
            self.assertFalse(self.r.writes)

    def test_duplicate_targets_never_replace_configuration(self):
        with tempfile.TemporaryDirectory() as tmp:
            filename = Path(tmp) / "adapter.json"
            original = self.multiple_radios(filename)
            for extra in (["1-1.2"], ["3-4"], ["3-7"] * 8):
                with self.assertRaisesRegex(RuntimeError, "distinct"):
                    guard.configure(self.r, "1-1.2", "3-4", filename, extra)
            self.extra["id"]["address"] = self.r.target["id"]["address"]
            with self.assertRaisesRegex(RuntimeError, "separate"):
                guard.configure(self.r, "1-1.2", "3-4", filename, ["3-7"])
            self.assertEqual(json.loads(filename.read_text()), original)
            self.assertFalse(self.r.writes)


if __name__ == "__main__":
    unittest.main()
