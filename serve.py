"""Start the ULTRON dashboard on localhost and open it in Chrome.

Usage:  python serve.py
The browser is opened at http://localhost:<port>/ so microphone access and
local AI requests work reliably (both prefer a real localhost origin).

It also runs a tiny local bridge so the dashboard can show live machine data
and launch apps:
    GET  /api/system  -> CPU load, memory, disk, battery, host info (JSON)
    POST /api/launch  -> launch an allow-listed desktop app  {"id": "notepad"}
Only standard-library modules are used.
"""
from __future__ import annotations

import contextlib
import ctypes
import functools
import http.server
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser

APP_NAME = "ULTRON"
PREFERRED_PORT = 8081
BRIDGE_VERSION = 2
IS_WIN = os.name == "nt"
MB = 1024.0 * 1024.0
GB = 1024.0 * MB


# --------------------------------------------------------------------------
# CPU sampler
# --------------------------------------------------------------------------
class CpuSampler:
    """Average CPU load since the previous call (short sample on first call)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._prev = None

    @staticmethod
    def _read():
        if IS_WIN:
            class FILETIME(ctypes.Structure):
                _fields_ = [("lo", ctypes.c_uint32), ("hi", ctypes.c_uint32)]

            idle, kernel, user = FILETIME(), FILETIME(), FILETIME()
            ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user))
            as_int = lambda ft: (ft.hi << 32) | ft.lo
            return as_int(idle), as_int(kernel), as_int(user)
        try:  # POSIX fallback
            with open("/proc/stat", "r", encoding="ascii") as fh:
                parts = [int(x) for x in fh.readline().split()[1:]]
            idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
            total = sum(parts)
            return idle, total - idle, 0
        except Exception:
            return None

    def sample(self) -> float:
        with self._lock:
            cur = self._read()
            if cur is None:
                return 0.0
            prev = self._prev
            if prev is None or cur[1] + cur[2] <= prev[1] + prev[2]:
                time.sleep(0.12)
                prev, cur = cur, self._read()
                if cur is None or cur[1] + cur[2] <= prev[1] + prev[2]:
                    return 0.0
            d_idle = cur[0] - prev[0]
            d_total = (cur[1] - prev[1]) + (cur[2] - prev[2])
            self._prev = cur
            if d_total <= 0:
                return 0.0
            return round(max(0.0, min(100.0, 100.0 * (1.0 - d_idle / d_total))), 1)


CPU = CpuSampler()


# --------------------------------------------------------------------------
# Machine information
# --------------------------------------------------------------------------
class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def _cpu_name() -> str:
    if IS_WIN:
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                name, _ = winreg.QueryValueEx(key, "ProcessorNameString")
                return " ".join(str(name).split())
        except Exception:
            pass
    return platform.processor() or platform.machine() or "CPU"


def _os_name() -> str:
    if IS_WIN:
        try:
            v = sys.getwindowsversion()
            release = platform.release() or "Windows"
            build = getattr(v, "build", 0)
            label = "Windows " + str(release)
            return label + (" · build " + str(build) if build else "")
        except Exception:
            return "Windows"
    return (platform.system() or "OS") + " " + (platform.release() or "")


CPU_NAME = _cpu_name()
OS_NAME = _os_name()
HOSTNAME = socket.gethostname()
CPU_CORES = os.cpu_count() or 1
STARTED_AT = time.time()


def _memory() -> dict:
    if IS_WIN:
        try:
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
            total = int(stat.ullTotalPhys)
            avail = int(stat.ullAvailPhys)
            used = max(0, total - avail)
            return {"percent": round(used * 100.0 / total, 1) if total else 0.0, "used": used, "total": total}
        except Exception:
            pass
    try:
        info = {}
        with open("/proc/meminfo", "r", encoding="ascii") as fh:
            for line in fh:
                k, _, v = line.partition(":")
                info[k.strip()] = int(v.strip().split()[0]) * 1024
        total = info.get("MemTotal", 0)
        avail = info.get("MemAvailable", info.get("MemFree", 0))
        used = max(0, total - avail)
        return {"percent": round(used * 100.0 / total, 1) if total else 0.0, "used": used, "total": total}
    except Exception:
        return {"percent": 0.0, "used": 0, "total": 0}


def _disk() -> dict | None:
    try:
        if IS_WIN:
            free, total, total_free = ctypes.c_ulonglong(), ctypes.c_ulonglong(), ctypes.c_ulonglong()
            if not ctypes.windll.kernel32.GetDiskFreeSpaceExW("C:\\", ctypes.byref(free), ctypes.byref(total), ctypes.byref(total_free)):
                return None
            total_b, free_b = int(total.value), int(free.value)
            mount = "C:"
        else:
            st = os.statvfs("/")
            total_b, free_b, mount = st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize, "/"
        used_b = max(0, total_b - free_b)
        return {"percent": round(used_b * 100.0 / total_b, 1) if total_b else 0.0, "used": used_b, "total": total_b, "mount": mount}
    except Exception:
        return None


def _battery() -> dict | None:
    if not IS_WIN:
        return None
    try:
        class SYSTEM_POWER_STATUS(ctypes.Structure):
            _fields_ = [
                ("ACLineStatus", ctypes.c_ubyte),
                ("BatteryFlag", ctypes.c_ubyte),
                ("BatteryLifePercent", ctypes.c_ubyte),
                ("SystemStatusFlag", ctypes.c_ubyte),
                ("BatteryLifeTime", ctypes.c_ulong),
                ("BatteryFullLifeTime", ctypes.c_ulong),
            ]

        st = SYSTEM_POWER_STATUS()
        if not ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(st)):
            return None
        if st.BatteryLifePercent == 255 or (st.BatteryFlag & 128):
            return None
        return {"percent": int(st.BatteryLifePercent), "plugged": st.ACLineStatus == 1, "charging": st.ACLineStatus == 1 and bool(st.BatteryFlag & 8)}
    except Exception:
        return None


def _uptime() -> float:
    if IS_WIN:
        try:
            val = ctypes.windll.kernel32.GetTickCount64
            val.restype = ctypes.c_ulonglong
            return val() / 1000.0
        except Exception:
            pass
    try:
        with open("/proc/uptime", "r", encoding="ascii") as fh:
            return float(fh.read().split()[0])
    except Exception:
        return time.time() - STARTED_AT


def system_payload() -> dict:
    mem = _memory()
    disk = _disk()
    bat = _battery()
    return {
        "ok": True,
        "app": APP_NAME,
        "bridge": BRIDGE_VERSION,
        "ts": int(time.time() * 1000),
        "cpu": {"percent": CPU.sample(), "name": CPU_NAME, "logical": CPU_CORES, "physical": None},
        "memory": mem,
        "disk": disk,
        "battery": bat,
        "host": {
            "hostname": HOSTNAME,
            "os": OS_NAME,
            "arch": platform.machine(),
            "uptime": round(_uptime(), 1),
            "python": platform.python_version(),
            "bridge_uptime": round(time.time() - STARTED_AT, 1),
        },
    }


# --------------------------------------------------------------------------
# App launcher (allow-listed only, never uses a shell)
# --------------------------------------------------------------------------
def _which(*names: str) -> str | None:
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def _first(*paths: str) -> str | None:
    for p in paths:
        expanded = os.path.expandvars(p)
        if expanded and os.path.exists(expanded):
            return expanded
    return None


def _open_uri(uri: str) -> None:
    if IS_WIN:
        os.startfile(uri)  # type: ignore[attr-defined]
    else:
        webbrowser.open(uri)


def _spawn(argv: list[str], new_console: bool = False) -> None:
    kwargs = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "stdin": subprocess.DEVNULL}
    if new_console and IS_WIN:
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_CONSOLE", 0)
    subprocess.Popen(argv, close_fds=True, **kwargs)


def launch_app(app_id: str) -> dict:
    """Launch a desktop app by allow-listed id. Returns {ok, label} or {ok: False, error}."""
    app_id = str(app_id or "").strip().lower()
    label = {
        "browser": "Browser", "vscode": "VS Code", "terminal": "Terminal", "explorer": "File Explorer",
        "notepad": "Notepad", "calculator": "Calculator", "spotify": "Spotify", "settings": "PC Settings",
        "taskmgr": "Task Manager", "paint": "Paint", "cmd": "Command Prompt", "powershell": "PowerShell",
        "control": "Control Panel", "snippingtool": "Snipping Tool",
    }.get(app_id, app_id)

    try:
        if app_id == "notepad":
            _spawn([_which("notepad.exe") or "notepad.exe"])
        elif app_id == "calculator":
            _spawn([_which("calc.exe") or "calc.exe"])
        elif app_id == "explorer":
            _spawn([_which("explorer.exe") or "explorer.exe"])
        elif app_id == "terminal":
            wt = _which("wt.exe")
            if wt:
                _spawn([wt])
            elif IS_WIN:
                _spawn([_which("powershell.exe") or "powershell.exe"], new_console=True)
            else:
                return {"ok": False, "error": "No terminal found"}
        elif app_id == "cmd":
            _spawn([_which("cmd.exe") or "cmd.exe"], new_console=True)
        elif app_id == "powershell":
            _spawn([_which("powershell.exe") or "powershell.exe"], new_console=True)
        elif app_id == "vscode":
            exe = _first(
                r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe",
                r"%ProgramFiles%\Microsoft VS Code\Code.exe",
                r"%ProgramFiles(x86)%\Microsoft VS Code\Code.exe",
            )
            if exe:
                _spawn([exe])
            else:
                cmd = _which("code.cmd", "code")
                if not cmd:
                    return {"ok": False, "error": "VS Code is not installed (or not on PATH)"}
                _spawn(["cmd.exe", "/c", cmd]) if cmd.lower().endswith(".cmd") else _spawn([cmd])
        elif app_id == "taskmgr":
            _spawn(["taskmgr.exe"])
        elif app_id == "paint":
            exe = _which("mspaint.exe") or _first(r"%LOCALAPPDATA%\Microsoft\WindowsApps\mspaint.exe")
            if not exe:
                return {"ok": False, "error": "Paint was not found"}
            _spawn([exe])
        elif app_id == "snippingtool":
            exe = _which("SnippingTool.exe", "snippingtool.exe") or _first(r"%LOCALAPPDATA%\Microsoft\WindowsApps\SnippingTool.exe")
            if not exe:
                return {"ok": False, "error": "Snipping Tool was not found"}
            _spawn([exe])
        elif app_id == "control":
            _spawn([_which("control.exe") or "control.exe"])
        elif app_id == "settings":
            _open_uri("ms-settings:")
        elif app_id == "spotify":
            exe = _first(r"%APPDATA%\Spotify\Spotify.exe", r"%LOCALAPPDATA%\Microsoft\WindowsApps\Spotify.exe")
            if exe:
                _spawn([exe])
            else:
                return {"ok": False, "error": "Spotify desktop app not found"}
        elif app_id == "browser":
            webbrowser.open("https://www.google.com")
        else:
            return {"ok": False, "error": "That app is not on the allow-list"}
        return {"ok": True, "id": app_id, "label": label}
    except Exception as exc:  # pragma: no cover - platform dependent
        return {"ok": False, "error": str(exc)[:140]}


# --------------------------------------------------------------------------
# HTTP server
# --------------------------------------------------------------------------
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self) -> None:  # no stale files while editing
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:  # quiet console
        pass

    def _json(self, obj: dict, status: int = 200) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        port = self.server.server_port
        return origin in (f"http://localhost:{port}", f"http://127.0.0.1:{port}")

    def do_GET(self) -> None:  # noqa: N802
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/system":
            if not self._origin_ok():
                return self._json({"ok": False, "error": "forbidden origin"}, 403)
            try:
                return self._json(system_payload())
            except Exception as exc:
                return self._json({"ok": False, "error": str(exc)[:140]}, 500)
        if path == "/api/ping":
            return self._json({"ok": True, "app": APP_NAME, "bridge": BRIDGE_VERSION})
        return super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        path = urllib.parse.urlparse(self.path).path
        if path != "/api/launch":
            return self._json({"ok": False, "error": "not found"}, 404)
        # A custom header forces a CORS preflight for other origins, which we never approve.
        if self.headers.get("X-Ultron-Bridge") != "1" or not self._origin_ok():
            return self._json({"ok": False, "error": "forbidden"}, 403)
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 4096:
            return self._json({"ok": False, "error": "bad request"}, 400)
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            app_id = data.get("id") if isinstance(data, dict) else ""
        except Exception:
            return self._json({"ok": False, "error": "bad json"}, 400)
        result = launch_app(str(app_id or ""))
        return self._json(result, 200 if result.get("ok") else 400)


class BridgeServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def free_port(preferred: int = PREFERRED_PORT) -> int:
    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            if sock.connect_ex(("127.0.0.1", port)) != 0:
                return port
    return 0


def main() -> None:
    root = os.path.dirname(os.path.abspath(__file__))
    port = free_port(PREFERRED_PORT)
    if not port:
        print("No free port found near %d." % PREFERRED_PORT)
        sys.exit(1)
    handler = functools.partial(Handler, directory=root)
    with contextlib.closing(BridgeServer(("127.0.0.1", port), handler)) as httpd:
        url = f"http://localhost:{port}/"
        print(f"{APP_NAME} is online at {url}")
        print("Local bridge: /api/system (CPU, memory, disk, battery) and /api/launch (app launcher).")
        print("Press Ctrl+C to shut down.")
        threading.Timer(0.7, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print(f"\n{APP_NAME} offline.")


if __name__ == "__main__":
    main()
