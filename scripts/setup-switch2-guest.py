#!/usr/bin/env python3
"""Build a diskless, amd64 Ubuntu 22.04 guest for the dedicated controller radio."""
import argparse
import fcntl
import gzip
import os
from pathlib import Path
import platform
import re
import shlex
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

SCRIPTS = Path(__file__).resolve().parent
RUNTIME = SCRIPTS.parent / 'node_modules/.guystation/switch2'
GUEST_PACKAGES = ('bluez', 'libbluetooth3', 'dbus', 'busybox-static', 'python3',
                  'python3-dbus', 'python3-gi', 'gir1.2-glib-2.0')
KEYRING = Path('/usr/share/keyrings/ubuntu-archive-keyring.gpg')


def apt_environment(cache):
    # An empty dpkg status lets apt solve the guest without using host packages.
    for name in ('empty', 'lists/partial', 'debs/partial', 'logs'):
        (cache / name).mkdir(parents=True, exist_ok=True)
    (cache / 'status').write_bytes(b'')
    (cache / 'sources.list').write_text(''.join(
        'deb [arch=amd64 signed-by={}] https://{}/ubuntu {} main\n'.format(KEYRING, mirror, suite)
        for mirror, suite in [('archive.ubuntu.com', 'jammy'), ('archive.ubuntu.com', 'jammy-updates'),
                              ('security.ubuntu.com', 'jammy-security')]))
    conf = cache / 'apt.conf'
    conf.write_text('\n'.join('{} "{}";'.format(option, value) for option, value in {
        'Dir::Etc::main': '/dev/null', 'Dir::Etc::parts': cache / 'empty',
        'Dir::Etc::sourceparts': cache / 'empty', 'Dir::Etc::sourcelist': cache / 'sources.list',
        'Dir::Etc::preferences': '/dev/null', 'Dir::Etc::preferencesparts': cache / 'empty',
        'Dir::State::lists': cache / 'lists', 'Dir::State::status': cache / 'status',
        'Dir::State::extended_states': cache / 'extended_states', 'Dir::Log': cache / 'logs',
        'Dir::Cache::archives': cache / 'debs', 'Dir::Cache::pkgcache': '',
        'Dir::Cache::srcpkgcache': '', 'Acquire::Languages': 'none', 'APT::Architecture': 'amd64'
    }.items()))
    return dict(os.environ, APT_CONFIG=str(conf), LC_ALL='C')


def packages(archive, action, names, work, env):
    """Let apt authenticate the download and unpack only its current selection."""
    archive.mkdir(parents=True, exist_ok=True)
    # --print-uris lists only missing archives. Use an empty directory for the
    # plan, then the persistent cache for the actual verified download.
    empty = work / 'empty-plan'
    empty.mkdir(exist_ok=True)
    (archive / 'partial').mkdir(exist_ok=True)
    args = ['apt-get', '-qy', '--no-install-recommends', '--download-only', '-o', 'Debug::NoLocking=1',
            '-o', 'Dir::State::extended_states=' + str(work / 'extended_states'),
            '-o', 'Dir::Log=' + str(work)]
    args2 = [action] + list(names)
    plan = subprocess.check_output(args + ['--print-uris', '-o', 'Dir::Cache::archives=' + str(empty)] + args2,
                                   cwd=str(empty), env=env, universal_newlines=True)
    filenames = [shlex.split(line)[1] for line in plan.splitlines() if line.startswith("'")]
    subprocess.run(args + ['-o', 'Dir::Cache::archives=' + str(archive)] + args2,
                   cwd=str(archive), env=env, check=True)
    return [archive / name for name in filenames]


def extract(files, root):
    root.mkdir(parents=True, exist_ok=True)
    for package in files:
        subprocess.run(['dpkg-deb', '-x', str(package), str(root)], check=True)


def hid_service():
    # Bluetooth SDP data elements from the public HID record shipped by NUXBT.
    path = subprocess.check_output([str(RUNTIME / 'venv/bin/python3'), '-c',
        'import importlib.util; print(next(iter(importlib.util.find_spec("nuxbt").submodule_search_locations)))'],
        universal_newlines=True).strip()
    def variable(tag, value):
        width = 1 if len(value) < 256 else 2
        return bytes([tag + (5 if width == 1 else 6)]) + len(value).to_bytes(width, 'big') + value

    def encode(node):
        value = node.get('value', '')
        if node.tag == 'sequence':
            return variable(0x30, b''.join(encode(child) for child in node))
        if node.tag == 'text':
            return variable(0x20, bytes.fromhex(value) if node.get('encoding') == 'hex' else value.encode())
        if node.tag == 'boolean':
            return bytes([0x28, int(value == 'true')])
        header, width = {'uint8': (0x08, 1), 'uint16': (0x09, 2), 'uint32': (0x0a, 4),
                         'uuid': (0x19, 2)}[node.tag]
        return bytes([header]) + int(value, 0).to_bytes(width, 'big')

    record = ET.parse(Path(path) / 'controller/sdp/switch-controller.xml').getroot()
    # ServiceProviderName identifies the software providing this HID service.
    record.find("./attribute[@id='0x0102']/text").set('value', 'GuyStation')
    return variable(0x30, b''.join(b'\x09' + int(a.attrib['id'], 0).to_bytes(2, 'big') + encode(a[0])
                                   for a in record))


def kernel(root, cache, work, env, output):
    depends = subprocess.check_output(['apt-cache', 'depends', '--important', 'linux-image-generic'],
                                      env=env, universal_newlines=True)
    version = re.search(r'^\s*Depends: linux-image-(5\.15\.0-\d+-generic)$', depends, re.M)
    if not version:
        raise RuntimeError('The Ubuntu Jammy GA 5.15 kernel was not found.')
    version = version.group(1)
    names = [prefix + version for prefix in ('linux-image-', 'linux-modules-', 'linux-modules-extra-')]
    distro = work / 'kernel'
    extract(packages(cache / 'kernels', 'download', names, work, env), distro)
    shutil.copyfile(str(distro / 'boot' / ('vmlinuz-' + version)), str(output / 'vmlinuz'))
    subprocess.run(['depmod', '-b', str(distro), version], check=True)
    (root / 'modules').mkdir()
    loader = ['#!/bin/busybox sh', 'set -eu']
    for module in ('cmac', 'algif_hash', 'xhci_pci', 'btusb', 'virtio_pci', '9pnet_virtio', '9p'):
        lines = subprocess.check_output(['modprobe', '-d', str(distro), '-S', version, '--show-depends', module],
                                        universal_newlines=True).splitlines()
        for line in lines:
            if not line.startswith('insmod '):
                continue
            source = Path(line.split()[1])
            if (root / 'modules' / source.name).exists():
                continue
            shutil.copyfile(str(source), str(root / 'modules' / source.name))
            loader.append('insmod /modules/' + source.name)
    (root / 'load-radio-modules').write_text('\n'.join(loader) + '\n')
    (root / 'load-radio-modules').chmod(0o755)


def guest_image(output, cache, work):
    env = apt_environment(cache)
    subprocess.run(['apt-get', '-q', 'update'], env=env, check=True)
    root = work / 'guest'
    extract(packages(cache / 'debs', 'install', GUEST_PACKAGES, work, env), root)
    # Package post-install scripts are never run. Supply the guest-only accounts
    # referenced by D-Bus and its standard system bus configuration.
    (root / 'etc/passwd').write_text('root:x:0:0:root:/root:/bin/sh\nmessagebus:x:103:103:D-Bus:/run/dbus:/bin/false\n')
    (root / 'etc/group').write_text('root:x:0:\nmessagebus:x:103:\nbluetooth:x:104:\n')
    for rel in ('dev', 'proc', 'sys', 'run', 'tmp', 'var', 'opt/guystation'):
        (root / rel).mkdir(parents=True, exist_ok=True)
    if not (root / 'var/run').exists() and not (root / 'var/run').is_symlink():
        (root / 'var/run').symlink_to('../run')
    (root / 'tmp').chmod(0o1777)
    shutil.copyfile(str(SCRIPTS / 'switch2-guest-init'), str(root / 'init'))
    (root / 'init').chmod(0o755)
    peer = root / 'opt/guystation'
    shutil.copyfile(str(SCRIPTS / 'switch2-guest.py'), str(peer / 'switch2-guest.py'))
    (peer / 'hid_service.bin').write_bytes(hid_service())
    kernel(root, cache, work, env, output)
    for directory in ('doc', 'man', 'locale', 'info', 'lintian', 'i18n', 'zoneinfo'):
        shutil.rmtree(str(root / 'usr/share' / directory), ignore_errors=True)
    with gzip.open(str(output / 'initramfs.gz'), 'wb', compresslevel=1) as image:
        with tempfile.TemporaryFile() as cpio:
            names = subprocess.check_output(['find', '.', '-print0'], cwd=str(root))
            subprocess.run(['cpio', '--null', '--quiet', '-o', '--format=newc', '--owner=0:0'],
                           cwd=str(root), input=names, stdout=cpio, check=True)
            cpio.seek(0)
            shutil.copyfileobj(cpio, image)


def qemu_launcher(output, cache, work):
    qemu = shutil.which('qemu-system-x86_64')
    if qemu:
        command = 'exec ' + shlex.quote(qemu) + ' "$@"\n'
    else:
        # Resolve the QEMU executable and missing libraries against this HOST's
        # signed apt sources. Extract them privately, leaving host dpkg alone.
        host_env = dict(os.environ, LC_ALL='C')
        host_env.pop('APT_CONFIG', None)
        extract(packages(cache / 'host-qemu', 'install', ['qemu-system-x86', 'seabios'], work, host_env),
                output / 'qemu')
        command = '''qemu="$(dirname "$(readlink -f "$0")")/qemu"
export LD_LIBRARY_PATH="$qemu/usr/lib/x86_64-linux-gnu:$qemu/lib/x86_64-linux-gnu"
if [ -d "$qemu/usr/lib/x86_64-linux-gnu/qemu" ]; then export QEMU_MODULE_DIR="$qemu/usr/lib/x86_64-linux-gnu/qemu"; fi
bios="$qemu/usr/share/seabios"
[ -e "$bios/bios-256k.bin" ] || bios=/usr/share/seabios
exec "$qemu/usr/bin/qemu-system-x86_64" -L "$bios" "$@"
'''
    launcher = output / 'run-qemu'
    launcher.write_text('#!/bin/sh\nset -eu\n' + command)
    launcher.chmod(0o755)


def verify(output, test_store):
    result = subprocess.run([str(output / 'run-qemu'), '-enable-kvm', '-cpu', 'host', '-nodefaults',
        '-no-user-config', '-no-reboot', '-display', 'none', '-monitor', 'none', '-net', 'none',
        '-m', '384', '-smp', '1', '-kernel', str(output / 'vmlinuz'), '-initrd', str(output / 'initramfs.gz'),
        '-append', 'console=ttyS0,115200n8 quiet panic=1 gs.selftest=1 gs.store=1',
        '-serial', 'stdio', '-serial', 'null', '-device', 'qemu-xhci',
        '-virtfs', 'local,id=gspair,path=' + str(test_store).replace(',', ',,') +
        ',security_model=mapped-xattr,mount_tag=gspair'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        timeout=30, universal_newlines=True)
    status = re.search(r'^Switch controller guest ready \(5\.15\.[^\n]+, BlueZ 5\.64\)$', result.stdout, re.M)
    if result.returncode or not status or not (test_store / 'selftest').is_file():
        raise RuntimeError('Guest self-test failed:\n' + result.stdout[-2800:])
    (output / 'persistent-bluez').touch()
    print(status[0], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destination', type=Path, default=RUNTIME / 'guest')
    dest = parser.parse_args().destination.absolute()
    if platform.machine() != 'x86_64' or not KEYRING.is_file() or not os.access('/dev/kvm', os.R_OK | os.W_OK):
        raise SystemExit('The Switch controller guest requires x86-64 Ubuntu with the Ubuntu archive keyring and KVM.')
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and not dest.is_symlink():
        raise SystemExit('The guest destination must be new or a previously installed guest link.')
    cache = RUNTIME / 'guest-cache'
    cache.mkdir(exist_ok=True)
    with (cache / 'setup.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        generation = Path(tempfile.mkdtemp(prefix='guest-build-', dir=str(dest.parent)))
        try:
            with tempfile.TemporaryDirectory(dir=str(cache)) as scratch:
                work = Path(scratch)
                guest_image(generation, cache, work)
                qemu_launcher(generation, cache, work)
                test_store = work / 'test-store'
                test_store.mkdir(mode=0o700)
                verify(generation, test_store)
            generation.chmod(0o755)
            pending = generation / 'install-link'
            pending.symlink_to(generation.name)
            old = dest.resolve() if dest.is_symlink() else None
            os.replace(str(pending), str(dest))
        except BaseException:
            shutil.rmtree(str(generation))
            raise
        # An active guest can still be using its old QEMU executable and libraries.
        if (old and old.parent == dest.parent and old.name.startswith('guest-build-') and
                not any(link.is_symlink() and link.resolve() == old for link in dest.parent.iterdir())):
            with (SCRIPTS / 'switch2-local.py').open('rb') as session:
                try:
                    fcntl.flock(session, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    return
                shutil.rmtree(str(old), ignore_errors=True)


if __name__ == '__main__':
    main()
