from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional
from collections import deque
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import time
import uuid
from threading import Event, Lock, Thread

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.cors import CORSMiddleware


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# Optional MongoDB connection (toolchain endpoints should still run without DB)
mongo_url = os.environ.get("MONGO_URL")
db_name = os.environ.get("DB_NAME", "plcduino")
client: Optional[AsyncIOMotorClient] = None
db = None
if mongo_url:
    client = AsyncIOMotorClient(mongo_url)
    db = client[db_name]

status_cache: List[dict] = []

app = FastAPI()
api_router = APIRouter(prefix="/api")


class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StatusCheckCreate(BaseModel):
    client_name: str


class BuildRequest(BaseModel):
    sketch: str
    runtime_header: str = ""
    board_fqbn: str
    sketch_name: str = "plcduino_sketch"


class UploadRequest(BuildRequest):
    port: str


class SerialWatchRequest(BaseModel):
    port: str
    baudrate: int = 9600
    timeout_ms: int = 1200
    max_lines: int = 80


class SerialSessionStartRequest(BaseModel):
    port: str
    baudrate: int = 9600
    max_buffer_lines: int = 2000


class SerialSessionPollRequest(BaseModel):
    session_id: str
    max_lines: int = 200


class SerialSessionStopRequest(BaseModel):
    session_id: str


class SerialSessionSendRequest(BaseModel):
    session_id: str
    line: str


class _SerialSession:
    def __init__(self, port: str, baudrate: int, max_buffer_lines: int = 2000):
        self.id = str(uuid.uuid4())
        self.port = port
        self.baudrate = baudrate
        self.max_buffer_lines = max(200, min(max_buffer_lines, 10000))
        self.started_at = time.time()
        self.last_line_at: Optional[float] = None
        self.error: Optional[str] = None
        self.connected = False

        self._stop_event = Event()
        self._lock = Lock()
        self._write_lock = Lock()
        self._lines = deque(maxlen=self.max_buffer_lines)
        self._thread = Thread(target=self._reader_loop, daemon=True)
        self._serial = None

    def start(self):
        self._thread.start()

    def _reader_loop(self):
        try:
            import serial  # type: ignore

            self._serial = serial.Serial(self.port, self.baudrate, timeout=0.2)
            self.connected = True

            while not self._stop_event.is_set():
                raw = self._serial.readline()
                if not raw:
                    continue
                line = raw.decode(errors="ignore").strip()
                if not line:
                    continue
                with self._lock:
                    self._lines.append(line)
                    self.last_line_at = time.time()
        except Exception as exc:
            self.error = str(exc)
        finally:
            self.connected = False
            if self._serial is not None:
                try:
                    self._serial.close()
                except Exception:
                    pass
                self._serial = None

    def poll_lines(self, max_lines: int):
        out = []
        limit = max(1, min(max_lines, 1000))
        with self._lock:
            while self._lines and len(out) < limit:
                out.append(self._lines.popleft())
        return out

    def buffered_count(self):
        with self._lock:
            return len(self._lines)

    def send_line(self, line: str) -> int:
        text = str(line or "").strip()
        if not text:
            raise ValueError("line must not be empty")
        payload = (text + "\n").encode("utf-8", errors="ignore")
        with self._write_lock:
            if not self.connected or self._serial is None:
                raise RuntimeError("serial session is not connected")
            # Pace long lines to avoid overrunning small MCU RX buffers (e.g., AVR 64-byte serial RX).
            if len(payload) > 64:
                # AVR boards typically expose 64-byte UART RX buffer.
                # Long JSON commands are sent byte-paced to avoid overrun while
                # firmware is busy emitting telemetry snapshots.
                total = 0
                for idx, ch in enumerate(payload):
                    total += self._serial.write(bytes([ch]))
                    if idx % 8 == 7:
                        try:
                            self._serial.flush()
                        except Exception:
                            pass
                    time.sleep(0.004)
            else:
                self._serial.write(payload)
            try:
                self._serial.flush()
            except Exception:
                pass
        return len(payload)

    def close(self):
        self._stop_event.set()
        if self._thread.is_alive():
            self._thread.join(timeout=1.5)
        if self._serial is not None:
            try:
                self._serial.close()
            except Exception:
                pass
            self._serial = None
        self.connected = False


serial_sessions = {}
serial_sessions_lock = Lock()


def _close_serial_session(session_id: str):
    with serial_sessions_lock:
        session = serial_sessions.pop(session_id, None)
    if session:
        session.close()


def _close_all_serial_sessions():
    with serial_sessions_lock:
        sessions = list(serial_sessions.values())
        serial_sessions.clear()
    for session in sessions:
        session.close()


def _get_serial_session(session_id: str) -> _SerialSession:
    with serial_sessions_lock:
        session = serial_sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Serial session not found")
    return session


@api_router.get("/")
async def root():
    return {"message": "Hello World"}


@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input_data: StatusCheckCreate):
    status_obj = StatusCheck(**input_data.model_dump())
    doc = status_obj.model_dump()

    if db is not None:
        mongo_doc = {**doc, "timestamp": doc["timestamp"].isoformat()}
        await db.status_checks.insert_one(mongo_doc)
    else:
        status_cache.append(doc)
        if len(status_cache) > 1000:
            del status_cache[0]

    return status_obj


@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks():
    if db is not None:
        status_checks = await db.status_checks.find({}, {"_id": 0}).to_list(1000)
        for check in status_checks:
            if isinstance(check.get("timestamp"), str):
                check["timestamp"] = datetime.fromisoformat(check["timestamp"])
        return status_checks
    return status_cache


def _arduino_cli_bin() -> Optional[str]:
    configured = os.environ.get("ARDUINO_CLI_BIN", "arduino-cli")
    return shutil.which(configured) or shutil.which("arduino-cli")


def _run_cli(args: List[str], timeout_sec: int = 180) -> dict:
    cli_bin = _arduino_cli_bin()
    if not cli_bin:
        raise HTTPException(
            status_code=503,
            detail="arduino-cli not found. Install it or set ARDUINO_CLI_BIN.",
        )

    cmd = [cli_bin, *args]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(status_code=504, detail=f"Command timed out: {' '.join(cmd)}") from exc

    return {
        "ok": proc.returncode == 0,
        "exit_code": proc.returncode,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "command": " ".join(cmd),
    }


ANSI_ESCAPE_RE = re.compile(r"\x1B\[[0-?]*[ -/]*[@-~]")
MEMORY_FLASH_RE = re.compile(
    r"Sketch uses\s+([\d,]+)\s+bytes.*?Maximum is\s+([\d,]+)\s+bytes",
    re.IGNORECASE | re.DOTALL,
)
MEMORY_SRAM_RE = re.compile(
    r"Global variables use\s+([\d,]+)\s+bytes.*?maximum is\s+([\d,]+)\s+bytes",
    re.IGNORECASE | re.DOTALL,
)


def _strip_ansi(text: str) -> str:
    if not text:
        return ""
    return ANSI_ESCAPE_RE.sub("", text)


def _parse_memory_usage(compile_result: dict):
    if not isinstance(compile_result, dict):
        return None

    merged = "\n".join(
        _strip_ansi(part)
        for part in [compile_result.get("stdout"), compile_result.get("stderr")]
        if isinstance(part, str) and part
    )
    if not merged.strip():
        return None

    memory_usage = {}

    flash_match = MEMORY_FLASH_RE.search(merged)
    if flash_match:
        used = int(flash_match.group(1).replace(",", ""))
        total = int(flash_match.group(2).replace(",", ""))
        memory_usage["flash"] = {
            "used": used,
            "total": total,
            "percent": (used / total * 100.0) if total > 0 else 0.0,
        }

    sram_match = MEMORY_SRAM_RE.search(merged)
    if sram_match:
        used = int(sram_match.group(1).replace(",", ""))
        total = int(sram_match.group(2).replace(",", ""))
        memory_usage["sram"] = {
            "used": used,
            "total": total,
            "percent": (used / total * 100.0) if total > 0 else 0.0,
        }

    return memory_usage or None


def _safe_sketch_name(name: str) -> str:
    normalized = re.sub(r"[^A-Za-z0-9_]+", "_", (name or "plcduino_sketch").strip())
    normalized = normalized.strip("_") or "plcduino_sketch"
    return normalized[:64]


def _build_temp_root() -> Path:
    configured = (os.environ.get("PLCDUINO_BUILD_TMP_DIR") or "").strip()
    temp_root = Path(configured) if configured else (ROOT_DIR / ".tmp" / "builds")
    temp_root.mkdir(parents=True, exist_ok=True)
    return temp_root


def _materialize_sketch(payload: BuildRequest) -> tuple[str, str]:
    temp_dir = tempfile.mkdtemp(prefix="plcduino_build_", dir=str(_build_temp_root()))
    sketch_name = _safe_sketch_name(payload.sketch_name)
    sketch_dir = Path(temp_dir) / sketch_name
    sketch_dir.mkdir(parents=True, exist_ok=True)

    sketch_path = sketch_dir / f"{sketch_name}.ino"
    sketch_path.write_text(payload.sketch or "", encoding="utf-8")

    runtime_text = payload.runtime_header or ""
    if runtime_text.strip():
        runtime_path = sketch_dir / "plcduino_runtime.h"
        runtime_path.write_text(runtime_text, encoding="utf-8")

    return temp_dir, str(sketch_dir)


def _parse_json_stdout(stdout: str):
    try:
        return json.loads(stdout)
    except Exception:
        return None


@api_router.get("/toolchain/status")
async def toolchain_status():
    cli_bin = _arduino_cli_bin()
    if not cli_bin:
        return {
            "ok": False,
            "available": False,
            "cli_path": None,
            "version": None,
            "message": "arduino-cli not found",
        }

    version_result = _run_cli(["version", "--format", "json"], timeout_sec=20)
    version_payload = _parse_json_stdout(version_result["stdout"]) if version_result["ok"] else None

    return {
        "ok": version_result["ok"],
        "available": True,
        "cli_path": cli_bin,
        "version": version_payload or version_result["stdout"].strip(),
        "stderr": version_result["stderr"],
    }


@api_router.get("/boards")
async def list_boards():
    result = _run_cli(["board", "listall", "--format", "json"], timeout_sec=30)
    payload = _parse_json_stdout(result["stdout"])

    boards = []
    if isinstance(payload, dict):
        entries = payload.get("boards") or payload.get("result") or []
        for entry in entries:
            name = entry.get("name") or entry.get("board", {}).get("name")
            fqbn = entry.get("fqbn") or entry.get("board", {}).get("fqbn")
            if not fqbn:
                continue
            boards.append({"name": name or fqbn, "fqbn": fqbn})

    # Ensure Nano modern/old variants are explicit in UI consumers.
    nano_variants = [
        {"name": "Nano (ATmega328P)", "fqbn": "arduino:avr:nano:cpu=atmega328"},
        {"name": "Nano (Old Bootloader)", "fqbn": "arduino:avr:nano:cpu=atmega328old"},
    ]
    existing_fqbns = {b.get("fqbn") for b in boards}
    for variant in nano_variants:
        if variant["fqbn"] not in existing_fqbns:
            boards.append(variant)
            existing_fqbns.add(variant["fqbn"])

    return {
        "ok": result["ok"],
        "boards": boards,
        "stdout": result["stdout"],
        "stderr": result["stderr"],
    }


@api_router.get("/ports")
async def list_ports():
    result = _run_cli(["board", "list", "--format", "json"], timeout_sec=20)
    payload = _parse_json_stdout(result["stdout"])

    ports = []
    if isinstance(payload, dict):
        entries = payload.get("detected_ports") or payload.get("ports") or payload.get("result") or []
        for entry in entries:
            address = (
                entry.get("address")
                or entry.get("port", {}).get("address")
                or entry.get("port", {}).get("name")
            )
            if not address:
                continue
            label = address
            protocol = entry.get("protocol") or entry.get("port", {}).get("protocol")
            matching = entry.get("matching_boards") or []
            board_name = matching[0].get("name") if matching else None
            if board_name:
                label = f"{address} ({board_name})"
            ports.append(
                {
                    "address": address,
                    "label": label,
                    "protocol": protocol,
                }
            )

    return {
        "ok": result["ok"],
        "ports": ports,
        "stdout": result["stdout"],
        "stderr": result["stderr"],
    }


@api_router.post("/build")
async def build_sketch(payload: BuildRequest):
    temp_dir = None
    started = time.time()
    try:
        temp_dir, sketch_dir = _materialize_sketch(payload)
        compile_result = _run_cli(
            ["compile", "--fqbn", payload.board_fqbn, "--warnings", "all", sketch_dir],
            timeout_sec=240,
        )
        memory_usage = _parse_memory_usage(compile_result)

        return {
            "ok": compile_result["ok"],
            "elapsed_ms": int((time.time() - started) * 1000),
            "build": compile_result,
            "sketch_name": _safe_sketch_name(payload.sketch_name),
            "memory_usage": memory_usage,
        }
    finally:
        if temp_dir:
            shutil.rmtree(temp_dir, ignore_errors=True)


@api_router.post("/upload")
async def upload_sketch(payload: UploadRequest):
    temp_dir = None
    started = time.time()
    try:
        temp_dir, sketch_dir = _materialize_sketch(payload)

        compile_result = _run_cli(
            ["compile", "--fqbn", payload.board_fqbn, "--warnings", "all", sketch_dir],
            timeout_sec=240,
        )
        memory_usage = _parse_memory_usage(compile_result)
        if not compile_result["ok"]:
            return {
                "ok": False,
                "elapsed_ms": int((time.time() - started) * 1000),
                "compile": compile_result,
                "upload": None,
                "memory_usage": memory_usage,
            }

        upload_result = _run_cli(
            ["upload", "-p", payload.port, "--fqbn", payload.board_fqbn, sketch_dir],
            timeout_sec=180,
        )

        return {
            "ok": upload_result["ok"],
            "elapsed_ms": int((time.time() - started) * 1000),
            "compile": compile_result,
            "upload": upload_result,
            "memory_usage": memory_usage,
        }
    finally:
        if temp_dir:
            shutil.rmtree(temp_dir, ignore_errors=True)


@api_router.post("/serial/session/start")
async def serial_session_start(payload: SerialSessionStartRequest):
    try:
        import serial  # type: ignore # noqa: F401
    except Exception as exc:
        raise HTTPException(status_code=501, detail="pyserial is not installed") from exc

    stale_ids = []
    with serial_sessions_lock:
        for existing_id, existing in serial_sessions.items():
            if existing.port == payload.port:
                stale_ids.append(existing_id)
    for stale_id in stale_ids:
        _close_serial_session(stale_id)

    session = _SerialSession(payload.port, payload.baudrate, payload.max_buffer_lines)
    session.start()

    deadline = time.time() + 0.7
    while time.time() < deadline and not session.connected and not session.error:
        time.sleep(0.02)

    if session.error:
        session.close()
        raise HTTPException(status_code=400, detail=f"Serial session failed: {session.error}")

    with serial_sessions_lock:
        serial_sessions[session.id] = session

    return {
        "ok": True,
        "session_id": session.id,
        "port": session.port,
        "baudrate": session.baudrate,
        "connected": session.connected,
        "started_at_ms": int(session.started_at * 1000),
        "error": session.error,
    }


@api_router.post("/serial/session/poll")
async def serial_session_poll(payload: SerialSessionPollRequest):
    session = _get_serial_session(payload.session_id)
    lines = session.poll_lines(payload.max_lines)
    return {
        "ok": True,
        "session_id": session.id,
        "port": session.port,
        "baudrate": session.baudrate,
        "connected": session.connected,
        "error": session.error,
        "lines": lines,
        "buffered_lines": session.buffered_count(),
        "uptime_ms": int((time.time() - session.started_at) * 1000),
        "last_line_at_ms": int(session.last_line_at * 1000) if session.last_line_at else None,
    }


@api_router.post("/serial/session/stop")
async def serial_session_stop(payload: SerialSessionStopRequest):
    stopped = False
    with serial_sessions_lock:
        session = serial_sessions.pop(payload.session_id, None)
    if session:
        session.close()
        stopped = True
    return {
        "ok": True,
        "session_id": payload.session_id,
        "stopped": stopped,
    }


@api_router.post("/serial/session/send")
async def serial_session_send(payload: SerialSessionSendRequest):
    session = _get_serial_session(payload.session_id)
    sent_at_ms = int(time.time() * 1000)
    try:
        bytes_written = session.send_line(payload.line)
        return {
            "ok": True,
            "session_id": session.id,
            "sent_at_ms": sent_at_ms,
            "bytes": bytes_written,
            "error": None,
        }
    except Exception as exc:
        return {
            "ok": False,
            "session_id": session.id,
            "sent_at_ms": sent_at_ms,
            "bytes": 0,
            "error": str(exc),
        }


@api_router.post("/serial/watch")
async def serial_watch(payload: SerialWatchRequest):
    try:
        import serial  # type: ignore
    except Exception as exc:
        raise HTTPException(status_code=501, detail="pyserial is not installed") from exc

    timeout_sec = max(0.2, payload.timeout_ms / 1000.0)
    max_lines = max(1, min(payload.max_lines, 500))

    lines = []
    started = time.time()

    try:
        with serial.Serial(payload.port, payload.baudrate, timeout=timeout_sec) as ser:
            while len(lines) < max_lines and (time.time() - started) < timeout_sec:
                raw = ser.readline()
                if not raw:
                    continue
                line = raw.decode(errors="ignore").strip()
                if line:
                    lines.append(line)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Serial read failed: {exc}") from exc

    return {
        "ok": True,
        "port": payload.port,
        "baudrate": payload.baudrate,
        "lines": lines,
        "elapsed_ms": int((time.time() - started) * 1000),
    }


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


@app.on_event("shutdown")
async def shutdown_db_client():
    _close_all_serial_sessions()
    if client is not None:
        client.close()
