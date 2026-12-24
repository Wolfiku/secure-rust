#!/usr/bin/env python3
"""Tests the installers in throwaway containers with a running systemd.

Runs only inside a throwaway Linux system that contains the file /etc/sr-test. Every test gets a
fresh container with its own network and its own web server, so nothing reaches real addresses.
"""

import concurrent.futures
import hashlib
import http.server
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios
import threading
import time
import fcntl
from pathlib import Path

if not Path("/etc/sr-test").is_file():
    sys.exit("This is not the throwaway test system.")

INPUT = Path("/srv/installer")
BASES = Path("/srv/base")
BOXES = Path("/srv/boxes")
RELEASES = Path("/srv/releases")
OLD, NEW = (INPUT / "versions").read_text().split()
BROKEN = re.sub(r"\d+$", lambda m: str(int(m[0]) + 2), OLD)
APPS = {"srn": ("Notes", 8421, "srt/notes"), "srg": ("Gallery", 8422, "srt/gallery"),
        "srs": ("Share", 8423, "srt/share"), "srf": ("Files", 8424, "srt/files"),
        "srt": ("Tools", 8420, "srt")}
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b[=>]")


def run(*args, check=True, **kwargs):
    return subprocess.run(args, check=check, capture_output=True, text=True, **kwargs)


# ---------------------------------------------------------------- releases


def release(name, files, key="release.key"):
    folder = RELEASES / name
    folder.mkdir(parents=True)
    for file, content in files.items():
        if isinstance(content, Path):
            os.link(content, folder / file)
        else:
            (folder / file).write_bytes(content)
    sums = "".join(f"{hashlib.sha256((folder / f).read_bytes()).hexdigest()}  {f}\n" for f in sorted(files))
    (folder / "SHA256SUMS").write_text(sums)
    run("openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(INPUT / "keys" / key),
        "-in", str(folder / "SHA256SUMS"), "-out", str(folder / "SHA256SUMS.sig"))
    return folder


def broken(serve="exit 1", init=":", version=f"echo x {BROKEN}"):
    """A new version that fails at one place and damages the database before."""
    return f"""#!/bin/sh
command=$1
while [ $# -gt 0 ]; do [ "$1" = --data ] && data=$2; shift; done
case $command in
    --version) {version} ;;
    init) echo damaged >"$data/data.db"; {init} ;;
    serve) {serve} ;;
esac
""".encode()


def make_releases():
    shutil.rmtree(RELEASES, ignore_errors=True)
    programs = INPUT / "programs"
    for name, version in (("old", OLD), ("new", NEW)):
        release(name, {f"{s}-{version}-x86_64": programs / f"{s}-{version}-x86_64" for s in APPS})
    for name, script in (("crashes", broken()), ("init-fails", broken(init="exit 1")),
                         ("will-not-start", broken(version="exit 1"))):
        release(name, {f"{s}-{BROKEN}-x86_64": script for s in APPS})
    run("openssl", "genpkey", "-algorithm", "ed25519", "-out", str(INPUT / "keys" / "foreign.key"))
    release("foreign-key", {f"srn-{OLD}-x86_64": programs / f"srn-{OLD}-x86_64"}, "foreign.key")
    changed = release("changed-list", {f"srn-{OLD}-x86_64": b"other"})
    (changed / "SHA256SUMS").write_text((changed / "SHA256SUMS").read_text().replace("a", "b"))
    swapped = release("swapped-program", {f"srn-{OLD}-x86_64": b"signed"})
    (swapped / f"srn-{OLD}-x86_64").write_bytes(b"swapped")
    missing = release("missing-program", {f"srn-{NEW}-x86_64": b"signed"})
    (missing / f"srn-{NEW}-x86_64").unlink()


# ---------------------------------------------------------------- containers


class Failed(Exception):
    pass


def need(condition, message, detail=""):
    if not condition:
        raise Failed(f"{message}\n{detail}".strip())


class Terminal:
    """A command inside the container with a real terminal in front of it."""

    def __init__(self, box, command):
        self.text = ""
        self.at = 0
        self.code = None
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.execvp("systemd-run", ["systemd-run", "-q", "-M", box.name, "--pty", "--wait", "--collect",
                                      "-E", "TERM=xterm-256color", "--", "bash", "-c", command])
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 100, 0, 0))

    def pump(self, timeout):
        if not select.select([self.fd], [], [], timeout)[0]:
            return True
        try:
            data = os.read(self.fd, 65536)
        except OSError:
            data = b""
        self.text += data.decode("utf-8", "replace")
        return bool(data)

    def plain(self):
        return ANSI.sub("", self.text).replace("\r", "")

    def expect(self, wanted, timeout=60):
        end = time.time() + timeout
        while True:
            found = self.plain().find(wanted, self.at)
            if found >= 0:
                self.at = found + len(wanted)
                return self
            if time.time() > end or not self.pump(0.2):
                raise Failed(f"never saw: {wanted}\n{self.plain()[-1500:]}")

    def send(self, text):
        os.write(self.fd, text.encode())
        return self

    def end(self, timeout=90):
        stop = time.time() + timeout
        while self.pump(0.2):
            if time.time() > stop:
                raise Failed(f"did not end\n{self.plain()[-1500:]}")
        self.code = os.waitstatus_to_exitcode(os.waitpid(self.pid, 0)[1])
        os.close(self.fd)
        return self

    def hang_up(self):
        os.close(self.fd)
        os.kill(self.pid, signal.SIGKILL)
        os.waitpid(self.pid, 0)


class Web(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, box, **kwargs):
        self.box = box
        super().__init__(*args, directory="/", **kwargs)

    def translate_path(self, path):
        if path.startswith("/release/"):
            return str(RELEASES / self.box.release / Path(path).name)
        return str(INPUT / "website") + path

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass  # Interrupted downloads are part of the tests.

    def copyfile(self, source, output):
        if self.box.slow and re.search(r"-x86_64$", self.path):
            while part := source.read(200_000):
                output.write(part)
                time.sleep(0.2)
        else:
            super().copyfile(source, output)

    def log_message(self, *_):
        pass


class Box:
    """One container, with an overlay so that the base stays untouched."""

    numbers = iter(range(1, 250))
    lock = threading.Lock()

    def __init__(self, base, private=True, name=None):
        with Box.lock:
            number = next(Box.numbers)
        self.name = name or f"box{number}"
        self.release = "old"
        self.slow = False
        self.home = BOXES / self.name
        self.root = self.home / "root"
        for part in ("upper", "work", "root"):
            (self.home / part).mkdir(parents=True)
        run("mount", "-t", "overlay", "overlay", "-o",
            f"lowerdir={BASES / base},upperdir={self.home}/upper,workdir={self.home}/work", str(self.root))
        network = ["--network-veth"] if private else []
        run("systemd-run", "-q", "--collect", f"--unit={self.name}", "-p", "KillMode=mixed", "-p", "Type=notify",
            "-p", "Delegate=yes", "systemd-nspawn", "-q", "--boot", "--keep-unit", "--notify-ready=yes",
            "--settings=no", "--link-journal=no", "--resolv-conf=off", "--timezone=off", "-D", str(self.root),
            "-M", self.name, *network)
        self.address = "127.0.0.1"
        if private:
            self.address = f"10.200.{number}.1"
            run("ip", "addr", "add", f"{self.address}/24", "dev", f"ve-{self.name}")
            run("ip", "link", "set", f"ve-{self.name}", "up")
            self.sh(f"ip addr add 10.200.{number}.2/24 dev host0 && ip link set host0 up")
        handler = lambda *args, **kwargs: Web(*args, box=self, **kwargs)
        self.web = http.server.ThreadingHTTPServer((self.address, 8000), handler)
        threading.Thread(target=self.web.serve_forever, daemon=True).start()

    def close(self):
        self.web.shutdown()
        self.web.server_close()
        run("machinectl", "terminate", self.name, check=False)
        for _ in range(50):
            if run("systemctl", "is-active", self.name, check=False).stdout.strip() != "active":
                break
            time.sleep(0.2)
        run("umount", "-l", str(self.root), check=False)
        shutil.rmtree(self.home, ignore_errors=True)

    def sh(self, command, check=True, input=None):
        """Without a terminal."""
        done = subprocess.run(["systemd-run", "-q", "-M", self.name, "--pipe", "--wait", "--collect", "--",
                               "bash", "-c", command], capture_output=True, text=True, input=input)
        if check:
            need(done.returncode == 0, f"failed: {command}", done.stdout + done.stderr)
        return done

    def command(self, short, options="", tail="", lang="de", env=""):
        base = f"http://{self.address}:8000"
        # Interactive shells survive Ctrl+C themselves, so this one has to as well.
        return (f"trap : INT; curl -fsSL {base}/{APPS[short][2]}/install.sh | "
                f"sudo {env} SR_BASE_URL={base}/release sh -s -- {f'--lang {lang} ' if lang else ''}{options}{tail}")

    def install(self, short, options="--yes", check=True):
        return self.sh(self.command(short, options), check)

    def terminal(self, short, options="", lang="de"):
        return Terminal(self, self.command(short, options, lang=lang))

    def program(self, short, arguments, check=True):
        return self.sh(f"sudo SR_BASE_URL=http://{self.address}:8000/release {short} {arguments}", check)

    def version(self, short, port=None):
        answer = self.sh(f"curl -fsS http://localhost:{port or APPS[short][1]}/api/info", check=False).stdout
        found = re.search(r'"version":"([^"]+)"', answer)
        return found[1] if found else None

    def speaks(self, short, lang, port=None):
        """The page, the manifest and the command are in this language."""
        at = f"http://localhost:{port or APPS[short][1]}"
        page = self.sh(f"curl -fsS {at}/").stdout
        need(f'<html lang="{lang}"' in page, f"{short}: page is not {lang}", page[:400])
        manifest = self.sh(f"curl -fsS {at}/manifest.webmanifest").stdout
        need(json.loads(manifest)["lang"] == lang, f"{short}: manifest is not {lang}", manifest)
        text = self.program(short, "status").stdout
        need(STATUS[lang] in text, f"{short}: status is not {lang}", text)

    def snapshot(self):
        """Everything an installer could leave behind, with owner, mode and content."""
        result = {}
        skip = ("proc", "sys", "run", "dev", "var/log", "var/lib/systemd", "var/cache", "var/lib/apt")
        for folder, names, files in os.walk(self.root):
            inside = os.path.relpath(folder, self.root)
            names[:] = [n for n in names if os.path.normpath(f"{inside}/{n}") not in skip]
            for name in names + files:
                path = os.path.join(folder, name)
                at = os.path.normpath(f"{inside}/{name}")
                # useradd keeps the previous state of its files, sudo its lecture and time stamps.
                if re.fullmatch(r"etc/(passwd|group|shadow|gshadow|subuid|subgid)-|etc/\.pwd\.lock|tmp/systemd-private.*", at):
                    continue
                try:
                    info = os.lstat(path)
                    content = ""
                    if os.path.isfile(path) and not os.path.islink(path) and at.startswith(("etc/", "var/", "usr/local/", "tmp/", "srv/", "root/")):
                        content = hashlib.sha256(Path(path).read_bytes()).hexdigest()
                    result[at] = (info.st_mode, info.st_uid, info.st_gid, content)
                except FileNotFoundError:
                    pass
        return result

    def same(self, before, message, ignore=r"$^"):
        after = self.snapshot()
        changed = [path for path in sorted(before.keys() | after.keys())
                   if before.get(path) != after.get(path) and not re.match(ignore, path)]
        need(not changed, message, "\n".join(changed[:20]))


# ---------------------------------------------------------------- tests

TESTS = []


def test(*bases):
    def add(function):
        for base in bases:
            TESTS.append((base, function))
        return function
    return add


EVERY = ("debian13", "debian12", "ubuntu2404", "ubuntu2604")


@test(*EVERY)
def install_with_questions(box):
    clean = box.snapshot()
    term = box.terminal("srn")
    term.expect("1/3").expect("System prüfen").expect("Enter weiter").send("\n")
    term.expect("2/3").expect("Datenordner").send("/tmp/x\n").expect("keinen Zugriff")
    term.expect("Datenordner").send("\n")
    term.expect("Port").send("80\n").expect("1024 bis 65535").expect("Port").send("\n")
    term.expect("Adresse").send("https://falsch\n").expect("ohne https://").expect("Adresse").send("notes.example\n")
    box.same(clean, "something changed before the confirmation", r"tmp(/|$)")
    term.expect("3/3").expect("Jetzt installieren?").send("j\n")
    term.expect("Fertig. Notes läuft.").expect("https://notes.example/einrichtung")
    term.expect("Einrichtungscode").expect("reverse_proxy 127.0.0.1:8421").end()
    need(term.code == 0, f"code {term.code}", term.plain())
    need(box.version("srn") == OLD, "the service does not answer")
    need(re.fullmatch(r"[0-9A-Z]{4}-[0-9A-Z]{4}\n", box.program("srn", "code").stdout), "no setup code")
    status = box.program("srn", "status").stdout
    need("läuft" in status, "status", status)
    owner = box.sh("stat -c '%U %a' /var/lib/srn; systemctl show -P User srn; systemctl is-enabled srn").stdout.split()
    need(owner == ["srn", "700", "srn", "enabled"], "owner and mode", str(owner))
    need(box.sh("ss -ltnH 'sport = :8421'").stdout.split()[3] == "127.0.0.1:8421", "listens to the outside")
    left = box.sh("ls -A /tmp").stdout
    need("tmp." not in left, "temporary folder is left", left)
    box.sh("systemctl restart srn && sleep 1")
    need(box.version("srn") == OLD, "does not come back after a restart")
    score = box.sh("systemd-analyze security --no-pager srn.service", check=False).stdout.strip().splitlines()[-1]
    box.note = re.sub(r"\s+", " ", score).strip("→ ")
    need(float(re.search(r"(\d+\.\d+)", score)[1]) < 2.5, "protection of the service", score)
    need(not box.sh("journalctl -u srn -p warning --no-pager -q -o cat").stdout.strip(), "warnings in the log")


@test(*EVERY)
def all_five_side_by_side(box):
    clean = box.snapshot()
    for short, (name, port, _) in APPS.items():
        done = box.install(short, f"--yes --domain {name.lower()}.example")
        need(f"Fertig. {name} läuft." in done.stdout, short, done.stdout + done.stderr)
        need("\x1b" not in done.stdout, "colours without a terminal")
    for short, (_, port, _) in APPS.items():
        need(box.version(short) == OLD, f"{short} does not answer")
        box.program(short, "status")
        box.program(short, "backup")
    box.program("srn", "uninstall --help", check=False)
    done = box.install("srn", "--yes --uninstall")
    need("Deine Daten liegen in /var/lib/srn" in done.stdout, "uninstall", done.stdout)
    need(box.version("srn") is None, "srn still answers")
    for short in list(APPS)[1:]:
        need(box.version(short) == OLD, f"{short} was disturbed")
        box.install(short, "--yes --uninstall")
    box.same(clean, "something is left", r"var/lib/sr[a-z](/|$)")


@test("debian13", "ubuntu2604")
def port_in_use(box):
    box.sh("systemd-run -q --unit=other systemd-socket-activate -l 8421 cat && sleep 0.5")
    clean = box.snapshot()
    done = box.install("srn", "--yes --port 8421", check=False)
    need(done.returncode != 0 and "ist belegt" in done.stderr, "taken port was accepted", done.stdout + done.stderr)
    box.same(clean, "something changed")
    term = box.terminal("srn")
    term.expect("belegt").expect("benutzt von").expect("8430 ist frei").expect("Enter weiter").send("\n")
    term.expect("Datenordner").send("\n").expect("[8430]").send("8421\n").expect("ist belegt").expect("Port").send("\n")
    term.expect("Adresse").send("\n").expect("Jetzt installieren?").send("j\n")
    term.expect("Fertig.").expect("http://localhost:8430/einrichtung").end()
    need(box.version("srn", 8430) == OLD, "does not answer at 8430")
    need(box.sh("systemctl is-active other").stdout.strip() == "active", "the other program was disturbed")


@test("debian13", "debian12", "ubuntu2404", "ubuntu2604")
def wrong_signature(box):
    clean = box.snapshot()
    for name in ("foreign-key", "changed-list", "swapped-program"):
        box.release = name
        done = box.install("srn", check=False)
        need(done.returncode != 0 and "Die Signatur stimmt nicht" in done.stderr, name, done.stdout + done.stderr)
        box.same(clean, f"{name}: something is left")
    box.release = "missing-program"
    done = box.install("srn", check=False)
    need(done.returncode != 0 and "Der Download ist fehlgeschlagen" in done.stderr, "missing", done.stderr)
    box.same(clean, "missing program: something is left")
    box.release = "old"
    box.install("srn")
    for name in ("swapped-program", "foreign-key"):
        box.release = name
        done = box.install("srn", "--yes --port 8500", check=False)
        need(done.returncode != 0, f"{name} accepted for an existing installation", done.stdout)
        need(box.version("srn") == OLD, f"{name}: the old version does not answer")


@test("debian13")
def cancel_at_the_questions(box):
    clean = box.snapshot()
    answers = [("Enter weiter", "\n"), ("Datenordner", "\n"), ("Port", "\n"), ("Adresse", "\n"), ("Jetzt installieren?", "j\n")]
    for stop in range(len(answers)):
        term = box.terminal("srn")
        for wanted, answer in answers[:stop]:
            term.expect(wanted).send(answer)
        term.expect(answers[stop][0]).send("\x03").end()
        need("Fertig." not in term.plain(), "went on after Ctrl+C", term.plain())
        box.same(clean, f"Ctrl+C at {answers[stop][0]}: something is left")
    term = box.terminal("srn")
    for wanted, answer in answers[:-1]:
        term.expect(wanted).send(answer)
    term.expect("Jetzt installieren?").send("n\n").expect("Abgebrochen").end()
    box.same(clean, "No: something is left")
    box.slow = True
    term = box.terminal("srn")
    for wanted, answer in answers:
        term.expect(wanted).send(answer)
    term.expect("herunterladen")
    time.sleep(0.8)
    term.send("\x03").end()
    box.same(clean, "Ctrl+C during the download: something is left")


def settle(box):
    """Waits until no installer is running any more."""
    for _ in range(200):
        if box.sh("pgrep -fc '^(sudo .*)?sh -s'", check=False).stdout.strip() == "0":
            return
        time.sleep(0.1)
    raise Failed("an installer hangs")


@test("debian13", "ubuntu2604")
def cancel_while_installing(box):
    clean = box.snapshot()
    undone = finished = 0
    for step in range(24):
        term = box.terminal("srn")
        for wanted, answer in [("Enter weiter", "\n"), ("Datenordner", "\n"), ("Port", "\n"), ("Adresse", "\n"),
                               ("Jetzt installieren?", "j\n")]:
            term.expect(wanted).send(answer)
        term.expect("Signatur prüfen")
        time.sleep(step * 0.035)
        if step % 4 == 3:
            term.hang_up()
        else:
            term.send("\x03").end()
        settle(box)
        if (box.root / "etc/systemd/system/srn.service").exists():
            finished += 1
            need(box.version("srn") == OLD, f"step {step}: half an installation", term.plain()[-1500:])
            Terminal(box, box.command("srn", "--uninstall")).expect("Alles löschen").expect("Nummer").send("2\n").expect(
                "Bestätigung").send("löschen\n").expect("alle Daten sind entfernt").end()
        else:
            undone += 1
        box.same(clean, f"step {step}: something is left", r"etc/systemd/system/multi-user.target.wants$")
    box.note = f"{undone} undone, {finished} finished"
    need(undone >= 8, "too few interruptions hit the installation", box.note)


def fill(box, short):
    """Leaves something recognisable in the data folder."""
    box.sh(f"runuser -u {short} -- touch /var/lib/{short}/mark")
    return box.program(short, "code").stdout


@test("debian13", "ubuntu2404")
def update_and_repair(box):
    box.install("srn", "--yes --domain notes.example --port 8555")
    fill(box, "srn")
    need("ist die neueste Version" in box.program("srn", "update").stdout, "no notice for the newest version")
    box.release = "new"
    done = box.program("srn", "update")
    need(f"Fertig. Notes {NEW} läuft." in done.stdout, "update", done.stdout + done.stderr)
    need(box.version("srn", 8555) == NEW, "the new version does not answer at the old port")
    config = (box.root / "var/lib/srn/config.toml").read_text()
    need("notes.example" in config and (box.root / "var/lib/srn/mark").exists(), "data", config)
    need(list((box.root / "var/lib/srn/backup").glob("*.*")), "no backup before the update")
    need(not (box.root / "var/lib/srn/.vorher").exists() and not (box.root / "usr/local/bin/srn.old").exists(), "leftovers")
    box.release = "old"
    done = box.install("srn", check=False)
    need(done.returncode != 0 and "keine ältere Fassung" in done.stderr, "older version accepted", done.stdout + done.stderr)
    box.release = "new"
    for damage in ("rm /usr/local/bin/srn", "echo x > /x; mv /x /usr/local/bin/srn", "rm /etc/systemd/system/srn.service",
                   "rm /etc/default/srn", "systemctl stop srn; userdel srn"):
        box.sh(damage)
        term = box.terminal("srn")
        term.expect("ist hier schon installiert").expect("Reparieren").expect("Nummer tippen").send("2\n")
        term.expect(f"Fertig. Notes {NEW} läuft.").end()
        need(box.version("srn", 8555) == NEW, f"not repaired: {damage}", term.plain())
    box.install("srn", "--yes --port 8556")
    need(box.version("srn", 8556) == NEW, "port not changed")


@test("debian13", "ubuntu2604")
def failed_update_returns(box):
    box.install("srn")
    fill(box, "srn")
    for name in ("crashes", "init-fails", "will-not-start", "foreign-key", "missing-program"):
        box.release = name
        code = box.program("srn", "code").stdout
        done = box.program("srn", "update", check=False)
        need(done.returncode != 0, f"{name}: reported success", done.stdout)
        need(box.version("srn") == OLD, f"{name}: the old version does not answer", done.stdout + done.stderr)
        if name in ("crashes", "init-fails", "will-not-start"):
            need(f"{OLD} läuft wieder" in done.stderr, f"{name}: message", done.stdout + done.stderr)
        left = box.sh("ls -A /var/lib/srn /usr/local/bin; systemctl is-active srn").stdout
        need(".vorher" not in left and "srn.old" not in left and "srn.new" not in left, f"{name}: leftovers", left)
        need(code and box.program("srn", "code").returncode == 0, f"{name}: database")
        box.sh("[ \"$(stat -c %U /var/lib/srn/data.db)\" = srn ]")


@test("debian13")
def interrupted_update_returns(box):
    box.install("srn")
    states = set()
    for step in range(14):
        box.release = "new"
        term = Terminal(box, f"trap : INT; sudo SR_BASE_URL=http://{box.address}:8000/release srn update")
        term.expect("Signatur prüfen")
        time.sleep(step * 0.05)
        term.send("\x03").end()
        settle(box)
        version = box.version("srn")
        states.add(version)
        need(version in (OLD, NEW), f"step {step}: nothing answers", term.plain()[-1500:])
        left = box.sh("ls -A /var/lib/srn /usr/local/bin").stdout
        need(".vorher" not in left and "srn.new" not in left and "srn.old" not in left, f"step {step}: leftovers", left + term.plain()[-1500:])
        if version == NEW:
            box.release = "old"
            box.install("srn", "--yes --uninstall")
            box.sh("rm -rf /var/lib/srn")
            box.install("srn")
    box.note = f"ended with {sorted(states)}"
    need(OLD in states, "no interruption hit the update")


@test(*EVERY)
def removal(box):
    clean = box.snapshot()
    box.install("srn")
    fill(box, "srn")
    term = Terminal(box, "sudo srn uninstall")
    term.expect("Nummer").send("2\n").expect("Bestätigung").send("ja\n").expect("Das war nicht das Wort").end()
    need(box.version("srn") == OLD, "removed without the word")
    term = Terminal(box, "sudo srn uninstall")
    term.expect("Nummer").send("\n").expect("Enter entfernen").send("\n").expect("Deine Daten liegen in /var/lib/srn").end()
    box.same(clean, "something besides the data is left", r"var/lib/srn(/|$)")
    owner = box.sh("stat -c '%U %a' /var/lib/srn").stdout.strip()
    need(owner == "root 700", "owner of the data that stays", owner)
    done = box.install("srn")
    need("Daten gefunden" in done.stdout and (box.root / "var/lib/srn/mark").exists(), "data not found again", done.stdout)
    need(box.version("srn") == OLD, "does not start with the old data")
    term = Terminal(box, "sudo srn uninstall")
    term.expect("Nummer").send("2\n").expect("Bestätigung").send("löschen\n").expect("alle Daten sind entfernt").end()
    box.same(clean, "something is left")
    need("ist hier nicht installiert" in box.install("srn", "--yes --uninstall", check=False).stderr, "nothing to remove")


@test("debian13", "ubuntu2604")
def tools_with_selected_apps(box):
    clean = box.snapshot()
    done = box.install("srt", "--yes --apps notes,quatsch", check=False)
    need(done.returncode != 0 and "Diese Auswahl gibt es nicht" in done.stderr, "unknown app", done.stderr)
    need("gibt es nicht" in box.install("srn", "--yes --apps notes", check=False).stderr, "--apps for Notes")
    box.same(clean, "something changed")
    term = box.terminal("srt")
    term.expect("1/4").expect("Enter weiter").send("\n").expect("2/4").expect("Files").expect("Enter weiter")
    for number in "1234":
        term.send(f"{number}\n").expect("Enter weiter")
    term.send("\n").expect("Mindestens eine App").expect("Enter weiter")
    term.send("4\n").expect("[x]  Files").expect("Enter weiter").send("1\n").expect("[x]  Notes").expect("Enter weiter").send("\n")
    term.expect("3/4").expect("Datenordner").send("\n").expect("Port").send("\n").expect("Adresse").send("\n")
    term.expect("4/4").expect("Notes, Files").expect("Jetzt installieren?").send("j\n").expect("Fertig. Tools läuft.").end()
    apps = lambda: box.program("srt", "apps").stdout.strip()
    need(apps() == "notes,files", "selection", apps())
    done = box.install("srt", "--yes --apps share")
    need("Apps" in done.stdout and apps() == "share", "changed by option", done.stdout + apps())
    term = box.terminal("srt")
    term.expect("Apps ändern").expect("Nummer tippen, oder").send("2\n").expect("Enter weiter").send("2\n")
    term.expect("[x]  Gallery").expect("Enter weiter").send("\n").expect("Fertig. Tools läuft.").expect("Gallery, Share").end()
    need(apps() == "gallery,share", "changed by menu", apps())
    need(box.version("srt") == OLD, "does not answer")
    box.sh("systemctl stop srt")
    need("läuft gerade nicht" in box.install("srt", "--yes --apps notes").stdout, "stopped service")
    box.release = "new"
    box.program("srt", "update")
    need(apps() == "notes" and box.version("srt") == NEW, "selection after an update", apps())
    box.install("srt", "--yes --uninstall")
    box.install("srt")
    need(apps() == "notes", "selection of kept data", apps())
    box.sh("echo x > /x; mv /x /usr/local/bin/srt")
    box.install("srt", "--yes --apps notes,share")
    need(apps() == "notes,share", "selection while repairing", apps())


@test("debian13")
def small_things(box):
    clean = box.snapshot()
    done = box.install("srn", "--dry-run")
    need("Nur angezeigt" in done.stdout, "dry run", done.stdout)
    box.sh("su -s /bin/sh nobody -c 'true'")
    need("Kein" in (text := box.install("srn", "", check=False).stderr) or "kein Terminal" in text, "no terminal", text)
    help_text = box.install("srt", "--help").stdout
    need("--apps LISTE" in help_text and "tools.example --apps notes,files" in help_text, "help", help_text)
    need("--apps" not in box.install("srn", "--help").stdout, "help of Notes")
    for wrong in ("--port 80", "--port abc", "--domain 'a b'", "--data relativ", "--data /etc", "--data /home/x", "--quatsch", "--port"):
        done = box.install("srn", f"--yes {wrong}", check=False)
        need(done.returncode != 0 and "Fehler" in done.stderr, f"accepted: {wrong}", done.stdout)
    url = f"http://{box.address}:8000/srt/notes/install.sh"
    cut = box.sh(f"curl -fsSL {url} | head -c 30000 | sh -s -- --yes", check=False)
    need("Fertig" not in cut.stdout, "half a script did something", cut.stdout)
    box.same(clean, "something changed")
    term = Terminal(box, box.command("srn").replace("sudo ", "sudo NO_COLOR=1 "))
    term.expect("Enter weiter").send("\x03").end()
    need("\x1b[38" not in term.text, "colours in spite of NO_COLOR")
    box.install("srn", "--yes --data /srv/a/b/notes")
    need(box.version("srn") == OLD, "other data folder")
    box.sh("mkdir /mnt/sicherung")
    done = box.program("srn", "backup --dir /mnt/sicherung")
    need(any((box.root / "mnt/sicherung").iterdir()), "backup elsewhere", done.stdout + done.stderr)
    need(box.version("srn") == OLD, "does not answer after choosing the folder")
    file = box.sh("ls -d /mnt/sicherung/*.*").stdout.split()[0]
    box.program("srn", f"restore {file}")
    need(box.version("srn") == OLD, "does not answer after restoring")
    box.release = "new"
    box.program("srn", "update")
    need(box.version("srn") == NEW, "update with another backup folder")
    box.program("srn", "backup")
    box.install("srn", "--yes --uninstall")
    box.sh("rm -rf /srv/a /mnt/sicherung")
    box.same(clean, "something is left")


# number in the menu, title, enter, yes, done, state in the update, delete word, all removed
STATUS = {"de": "Version", "en": "Version", "zh": "版本", "es": "Versión"}
LANGUAGES = {
    "de": ("1", "System prüfen", "Enter weiter", "j", "Fertig. Notes läuft.", "ist die neueste Version", "löschen", "alle Daten sind entfernt"),
    "en": ("2", "Checking the system", "Enter continue", "y", "Done. Notes is running.", "is the latest version", "delete", "all data have been removed"),
    "zh": ("3", "检查系统", "Enter 继续", "y", "完成。Notes 正在运行。", "已是最新版本", "delete", "所有数据已移除"),
    "es": ("4", "Comprobar el sistema", "Enter continuar", "s", "Listo. Notes está en marcha.", "es la versión más reciente", "borrar", "todos los datos"),
}
GERMAN = re.compile(r"[äöüß]|Datenordner|Benutzer|Dienst|Fehler|Abbrechen|weiter")


@test(*EVERY)
def languages(box):
    clean = box.snapshot()
    for lang, (number, title, enter, yes, done, newest, word, removed) in LANGUAGES.items():
        seen = []
        term = box.terminal("srn", lang=None)
        term.expect("Sprache / Language / 语言 / Idioma").expect("Español").expect("[2]").send("9\n").expect("[2]").send(f"{number}\n")
        term.expect(title).expect(enter).send("\n").expect("[/var/lib/srn]").send("\n").expect("[8421]").send("\n")
        term.expect("localhost").expect(": ").send("notes.example\n")
        box.same(clean, f"{lang}: something changed before the confirmation", r"tmp(/|$)")
        term.expect("3/3").expect(" N ").send("x\n").expect(" N ").send(f"{yes}\n").expect(done).expect("sudo srn uninstall").end()
        seen.append(term.plain())
        need(box.version("srn") == OLD, f"{lang}: does not answer")
        box.speaks("srn", lang)
        # From here on nobody says which language, it was remembered.
        text = box.program("srn", "update").stdout
        need(newest in text, f"{lang}: update", text)
        seen.append(text)
        term = Terminal(box, box.command("srn", lang=None))
        term.expect("Notes").expect("3").expect("Enter").send("3\n").expect("Enter").send("2\n")
        term.expect(word).expect(": ").send("no\n").end()
        need(term.code == 0 and box.version("srn") == OLD, f"{lang}: removed without the word", term.plain())
        term = Terminal(box, "sudo srn uninstall")
        term.expect("Enter").send("2\n").expect(word).expect(": ").send(f"{word}\n").expect(removed).end()
        seen.append(term.plain())
        box.same(clean, f"{lang}: something is left")
        if lang != "de":
            # The first menu names German itself.
            left = [line for text in seen for line in text.splitlines() if GERMAN.search(line)]
            need(not left, f"{lang}: German is left", "\n".join(left))
    term = box.terminal("srn", lang=None)
    term.expect("[2]").send("\x03").end()
    box.same(clean, "Ctrl+C at the language: something is left")


@test("debian13", "ubuntu2404")
def language_changed_later(box):
    for short in APPS:
        box.install(short)
        box.speaks(short, "de")
    # The newest version is already there, only the language is new.
    for short, lang in zip(APPS, ("en", "zh", "es", "en", "zh")):
        text = box.sh(box.command(short, "--yes", lang=lang)).stdout
        need(not GERMAN.search(text), f"{short}: German is left", text)
        box.speaks(short, lang)
        need(box.version(short) == OLD, f"{short}: does not answer")
    term = Terminal(box, box.command("srn", lang=None))
    term.expect("Change language").expect("Type a number").send("4\n").expect("[2]").send("4\n")
    term.expect("Notes está ahora en español.").end()
    box.speaks("srn", "es")
    term = Terminal(box, box.command("srt", lang=None))
    term.expect("更改语言").expect("输入编号").send("5\n").expect("[3]").send("1\n")
    term.expect("Tools ist jetzt auf Deutsch.").end()
    box.speaks("srt", "de")
    # An update by the program itself keeps it.
    box.release = "new"
    box.program("srn", "update")
    need(box.version("srn") == NEW, "not updated")
    box.speaks("srn", "es")


@test("debian13", "ubuntu2604")
def language_without_questions(box):
    clean = box.snapshot()
    for env, title in (("LANG=de_DE.UTF-8", "System prüfen"), ("LANG=es_MX.UTF-8", "Comprobar el sistema"),
                       ("LANG=zh_CN.UTF-8", "检查系统"), ("LANG=fr_FR.UTF-8", "Checking the system"),
                       ("LANG=C.UTF-8", "Checking the system"), ("LC_ALL=es_ES.UTF-8 LANG=de_DE.UTF-8", "Comprobar el sistema")):
        text = box.sh(box.command("srn", "--dry-run", lang=None, env=env)).stdout
        need(title in text, env, text)
    text = box.sh(box.command("srn", "--dry-run", lang="zh", env="LANG=de_DE.UTF-8")).stdout
    need("检查系统" in text, "--lang does not win", text)
    done = box.install("srn", "--yes --lang fr", check=False)
    need(done.returncode != 0 and "Diese Sprache gibt es nicht: fr" in done.stderr, "unknown language", done.stderr)
    for lang, wanted in (("en", "There is no option --nonsense"), ("es", "no existe"), ("zh", "没有选项")):
        done = box.sh(box.command("srn", f"--nonsense --lang {lang}", lang=None), check=False)
        need(done.returncode != 0 and wanted in done.stderr, f"{lang}: error", done.stderr)
    for lang, options in (("en", "Options"), ("es", "Opciones"), ("zh", "选项")):
        text = box.sh(box.command("srt", "--help", lang=lang)).stdout
        need(options in text and "--lang" in text and not GERMAN.search(text), f"{lang}: help", text)
    box.same(clean, "something changed")
    box.release = "foreign-key"
    done = box.sh(box.command("srn", "--yes", lang="en"), check=False)
    need("The signature is not valid" in done.stderr, "signature in English", done.stderr)
    box.release = "old"
    box.sh(box.command("srn", "--yes", lang="en"))
    need("SR_LANG=en" in (box.root / "etc/default/srn").read_text(), "not remembered")
    box.release = "crashes"
    done = box.program("srn", "update", check=False)
    need(done.returncode != 0 and f"{OLD} is running again" in done.stderr, "failed update in English", done.stdout + done.stderr)
    need(box.version("srn") == OLD, "does not answer")
    box.release = "new"
    box.sh(box.command("srn", "--yes", lang="es"))
    need("SR_LANG=es" in (box.root / "etc/default/srn").read_text(), "language not changed by an update")
    text = box.sh(box.command("srn", "--yes --uninstall", lang=None)).stdout
    need("Tus datos están en /var/lib/srn" in text, "removal in Spanish", text)


# ---------------------------------------------------------------- running


def attempt(base, function):
    started = time.time()
    box = None
    try:
        box = Box(base)
        box.note = ""
        function(box)
        problem = None
    except Exception as error:  # noqa: BLE001, every problem is a failed test
        problem = f"{type(error).__name__}: {error}"
    finally:
        if box:
            box.close()
    line = f"{'FAILED' if problem else 'ok':6} {base:10} {function.__name__} ({time.time() - started:.0f}s)"
    if box and getattr(box, "note", ""):
        line += f"  {box.note}"
    if problem:
        line += "\n" + "\n".join(f"       {text}" for text in problem.splitlines())
    print(line, flush=True)
    return problem is None


def serve():
    """One container that shares the network, for the test with a real browser. Commands come from
    the standard input, one per line, and are answered with their output and a last line."""
    make_releases()
    subprocess.run(["machinectl", "terminate", "contents"], capture_output=True)
    box = Box("debian13", private=False, name="contents")
    try:
        print("ready", flush=True)
        for line in sys.stdin:
            kind, _, rest = line.strip().partition(" ")
            if kind == "release":
                box.release = rest
                done = subprocess.CompletedProcess([], 0, "", "")
            elif kind == "install":
                short, _, options = rest.partition(" ")
                done = box.install(short, options or "--yes", check=False)
            else:
                done = box.sh(rest, check=False)
            print(done.stdout + done.stderr)
            print(f"=== {done.returncode}", flush=True)
    finally:
        box.close()


def main():
    BOXES.mkdir(exist_ok=True)
    if sys.argv[1:] == ["serve"]:
        return serve()
    make_releases()
    wanted = [(b, f) for b, f in TESTS if not sys.argv[1:] or any(w in f"{b} {f.__name__}" for w in sys.argv[1:])]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda one: attempt(*one), wanted))
    print(f"\n{sum(results)} of {len(results)} passed")
    sys.exit(0 if results and all(results) else 1)


main()
