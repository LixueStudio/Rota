"""Rota köprüsü — Atlas & Luna eklentisi (Rota Bridge Protocol v1).

Kurulum: bu dosyayı Atlas & Luna'nın `plugins/` klasörüne kopyala. Uygulama açılışta
`register(registry)` fonksiyonunu çağırır; köprü 127.0.0.1 üzerinde rastgele bir portta açılır ve
`%LOCALAPPDATA%\\RotaBridges\\atlasluna.json` dosyasına port + gizli anahtar yazar. Rota bu dosyayı
görüp kendiliğinden bağlanır. Tek başına denemek için:  python rota_bridge.py

Atlas & Luna → Rota:  @@ROTA: tabs | open <adres> | close <sekme no> | group <grup adı> | read [sekme no]
Rota → Atlas & Luna:  aktif sekme, sağ tık komutları (seçili metin, resim), sayfa özeti isteği,
                      uzun okuma / oyun süresi bildirimi.

Komut paleti ve sağ tık menüsü canlı güncellenir: bu dosyanın yanına `rota_commands.json`
koyup içine {"commands": [...], "menus": [...]} yazarsan Rota birkaç saniye içinde yeni komutları
gösterir (biçim: aşağıdaki BASE_COMMANDS).
"""
from __future__ import annotations

import atexit
import base64
import json
import logging
import os
import queue
import secrets
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

log = logging.getLogger("atlasluna.rota")

PROTOCOL = 1
VERSION = "1.0.0"
HERE = Path(__file__).resolve().parent
DISCOVERY = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "RotaBridges" / "atlasluna.json"
EXTRA = HERE / "rota_commands.json"

PERSONAS = [
    {"id": "luna", "name": "Luna", "color": "#c084fc"},
    {"id": "atlas", "name": "Atlas", "color": "#38bdf8"},
]

BASE_COMMANDS = [
    {"id": "summary", "title": "Bu sayfayı özetle", "hint": "Luna sayfayı kısaca anlatır", "needs": ["url", "pageText"]},
    {"id": "opinion", "title": "Bu sayfa hakkında ne düşünüyorsun?", "hint": "Atlas yorum yapar", "needs": ["url", "pageText"]},
    {"id": "tabs", "title": "Açık sekmelerime bak", "hint": "Atlas sekmeleri gruplamayı önerir", "needs": []},
]
BASE_MENUS = [
    {"id": "explain", "title": "Seçili metni açıkla", "contexts": ["selection"], "needs": ["url", "selection"]},
    {"id": "describe", "title": "Bu resimde ne var?", "contexts": ["image"], "needs": ["url", "image"]},
    {"id": "summary-menu", "title": "Sayfayı özetle", "contexts": ["page"], "needs": ["url", "pageText"]},
]


def _config() -> dict:
    for p in (HERE.parent / "config.json", Path.cwd() / "config.json"):
        try:
            return json.loads(p.read_text(encoding="utf-8")).get("llm", {})
        except Exception:
            continue
    return {}


class Bridge:
    def __init__(self) -> None:
        self.token = secrets.token_urlsafe(24)
        self.port = 0
        self.manifest_version = 1
        self.extra_mtime = 0.0
        self.clients: list[queue.Queue] = []
        self.pending: dict[str, dict] = {}
        self.lock = threading.Lock()
        self.last_tab: dict = {}
        self.cfg = _config()
        self._server: ThreadingHTTPServer | None = None

    # ------------------------------------------------------------------ manifest
    def manifest(self) -> dict:
        commands, menus = list(BASE_COMMANDS), list(BASE_MENUS)
        try:
            extra = json.loads(EXTRA.read_text(encoding="utf-8"))
            commands += extra.get("commands", [])
            menus += extra.get("menus", [])
        except Exception:
            pass
        return {
            "app": "Atlas & Luna", "version": VERSION, "manifestVersion": self.manifest_version,
            "personas": PERSONAS, "commands": commands, "menus": menus,
            "events": ["tab", "longSession"], "longSessionMinutes": 45,
            "actions": ["openTab", "closeTab", "listTabs", "activeTab", "switchGroup", "readPage", "bubble"],
        }

    def _watch(self) -> None:
        while True:
            time.sleep(3)
            try:
                m = EXTRA.stat().st_mtime if EXTRA.exists() else 0.0
            except OSError:
                m = 0.0
            if m != self.extra_mtime:
                self.extra_mtime = m
                self.manifest_version += 1
                self.push("manifest", {"manifestVersion": self.manifest_version})

    # ------------------------------------------------------------------ stream to Rota
    def push(self, event: str, data: dict) -> None:
        line = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode()
        with self.lock:
            for q in list(self.clients):
                q.put(line)

    def connected(self) -> bool:
        return bool(self.clients)

    def action(self, type_: str, args: dict | None = None, timeout: float = 20.0):
        """Rota'dan bir şey iste ve cevabı bekle."""
        if not self.connected():
            raise RuntimeError("Rota açık değil ya da köprüye bağlanmadı")
        aid = secrets.token_hex(6)
        slot = {"event": threading.Event(), "reply": None}
        self.pending[aid] = slot
        self.push("action", {"id": aid, "type": type_, "args": args or {}})
        if not slot["event"].wait(timeout):
            self.pending.pop(aid, None)
            raise TimeoutError("Rota cevap vermedi")
        reply = self.pending.pop(aid)["reply"] or {}
        if not reply.get("ok"):
            raise RuntimeError(reply.get("error") or "Rota isteği reddetti")
        return reply.get("result")

    def bubble(self, text: str, persona: str = "luna") -> None:
        if self.connected():
            self.push("action", {"type": "bubble", "args": {"text": text, "persona": persona}})

    # ------------------------------------------------------------------ LLM
    def ask(self, system: str, user: str, images: list[str] | None = None) -> str:
        model = self.cfg.get("model") or "qwen3-vl:4b-instruct"
        base = (self.cfg.get("base_url") or "http://127.0.0.1:11434").rstrip("/")
        msg = {"role": "user", "content": user}
        if images:
            msg["images"] = images
        body = json.dumps({
            "model": model, "stream": False, "keep_alive": self.cfg.get("keep_alive", "10m"),
            "messages": [{"role": "system", "content": system}, msg],
            "options": {"num_predict": int(self.cfg.get("max_tokens") or 350), "temperature": float(self.cfg.get("temperature") or 0.7)},
        }).encode()
        req = urllib.request.Request(base + "/api/chat", body, {"content-type": "application/json"})
        with urllib.request.urlopen(req, timeout=float(self.cfg.get("timeout") or 180)) as r:
            return json.loads(r.read().decode()).get("message", {}).get("content", "").strip()

    def invoke(self, command: str, ctx: dict) -> dict:
        luna = "Sen Luna'sın: sıcak, kısa ve samimi konuşan bir asistan. Türkçe cevap ver, en fazla 5 cümle."
        atlas = "Sen Atlas'sın: sakin, analitik ve net bir asistan. Türkçe cevap ver, en fazla 6 cümle."
        page = f"Sayfa: {ctx.get('title', '')}\nAdres: {ctx.get('url', '')}\n\n{ctx.get('text', '')[:12000]}"
        if command in ("summary", "summary-menu"):
            return {"bubble": {"persona": "luna", "text": self.ask(luna, "Bu sayfayı özetle:\n\n" + page)}}
        if command == "opinion":
            return {"bubble": {"persona": "atlas", "text": self.ask(atlas, "Bu sayfa hakkındaki görüşünü söyle (güvenilirlik, önemli noktalar):\n\n" + page)}}
        if command == "explain":
            return {"bubble": {"persona": "atlas", "text": self.ask(atlas, f"Şu metni açıkla:\n\n{ctx.get('selection', '')}\n\n(Kaynak: {ctx.get('title', '')})")}}
        if command == "describe":
            img = ctx.get("image") or ""
            data = None
            if img.startswith("data:"):
                data = img.split(",", 1)[1]
            elif img.startswith(("http://", "https://")):
                with urllib.request.urlopen(urllib.request.Request(img, headers={"user-agent": "Mozilla/5.0"}), timeout=20) as r:
                    data = base64.b64encode(r.read(8 * 1024 * 1024)).decode()
            if not data:
                return {"text": "Resmi alamadım."}
            return {"bubble": {"persona": "luna", "text": self.ask(luna, "Bu resimde ne görüyorsun? Kısaca anlat.", [data])}}
        if command == "tabs":
            tabs = self.action("listTabs")
            lines = "\n".join(f"- [{t['id']}] {t['title']} — {t['url']}" + (f" (grup: {t['group']})" if t.get("group") else "") for t in tabs[:60])
            return {"bubble": {"persona": "atlas", "text": self.ask(atlas, "Açık sekmeler şunlar. Hangileri birlikte gruplanabilir, hangileri kapatılabilir? Kısa öneri ver.\n\n" + lines)}}
        return {"text": f"Bilinmeyen komut: {command}"}

    def on_event(self, type_: str, data: dict) -> None:
        if type_ == "tab":
            self.last_tab = data
        elif type_ == "longSession":
            mins = data.get("minutes", 0)
            if data.get("kind") == "game":
                self.bubble(f"{mins} dakikadır oyundasın 🎮 Bir bardak su iç, gözlerini dinlendir!", "luna")
            else:
                self.bubble(f"{mins} dakikadır “{data.get('title', 'bu sayfayı')}” okuyorsun. Kısa bir mola iyi gelir; istersen özetini çıkarayım.", "luna")

    # ------------------------------------------------------------------ HTTP server
    def start(self) -> None:
        bridge = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):  # sessiz
                pass

            def _ok(self) -> bool:
                host = (self.headers.get("Host") or "").split(":")[0]
                if self.headers.get("Origin") or host not in ("127.0.0.1", "localhost"):
                    self._json(403, {"error": "forbidden"})
                    return False
                if not secrets.compare_digest(self.headers.get("X-Rota-Token") or "", bridge.token):
                    self._json(401, {"error": "bad token"})
                    return False
                return True

            def _json(self, code: int, body) -> None:
                raw = json.dumps(body, ensure_ascii=False).encode()
                self.send_response(code)
                self.send_header("content-type", "application/json; charset=utf-8")
                self.send_header("content-length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def _body(self) -> dict:
                n = int(self.headers.get("content-length") or 0)
                if n > 8 * 1024 * 1024:
                    raise ValueError("too big")
                return json.loads(self.rfile.read(n) or b"{}")

            def do_GET(self):
                if not self._ok():
                    return
                if self.path == "/rota/v1/hello":
                    return self._json(200, {"protocol": PROTOCOL, "app": "Atlas & Luna", "version": VERSION, "manifestVersion": bridge.manifest_version})
                if self.path == "/rota/v1/manifest":
                    return self._json(200, bridge.manifest())
                if self.path == "/rota/v1/stream":
                    self.send_response(200)
                    self.send_header("content-type", "text/event-stream")
                    self.send_header("cache-control", "no-store")
                    self.end_headers()
                    q: queue.Queue = queue.Queue()
                    with bridge.lock:
                        bridge.clients.append(q)
                    try:
                        while True:
                            try:
                                self.wfile.write(q.get(timeout=20))
                            except queue.Empty:
                                self.wfile.write(b": ping\n\n")
                            self.wfile.flush()
                    except Exception:
                        pass
                    finally:
                        with bridge.lock:
                            if q in bridge.clients:
                                bridge.clients.remove(q)
                    return
                self._json(404, {"error": "not found"})

            def do_POST(self):
                if not self._ok():
                    return
                try:
                    body = self._body()
                except Exception:
                    return self._json(400, {"error": "bad json"})
                if self.path == "/rota/v1/event":
                    bridge.on_event(str(body.get("type")), body.get("data") or {})
                    return self._json(200, {"ok": True})
                if self.path == "/rota/v1/result":
                    slot = bridge.pending.get(str(body.get("id")))
                    if slot:
                        slot["reply"] = body
                        slot["event"].set()
                    return self._json(200, {"ok": True})
                if self.path == "/rota/v1/invoke":
                    try:
                        return self._json(200, bridge.invoke(str(body.get("command")), body.get("context") or {}))
                    except Exception as e:
                        log.exception("Rota komutu başarısız")
                        return self._json(200, {"text": f"Şu an cevap veremedim: {e}"})
                self._json(404, {"error": "not found"})

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        self.port = self._server.server_address[1]
        DISCOVERY.parent.mkdir(parents=True, exist_ok=True)
        tmp = DISCOVERY.with_suffix(".tmp")
        tmp.write_text(json.dumps({"name": "atlasluna", "port": self.port, "token": self.token, "pid": os.getpid(), "protocol": PROTOCOL}), encoding="utf-8")
        os.replace(tmp, DISCOVERY)
        atexit.register(self.stop)
        threading.Thread(target=self._server.serve_forever, name="rota-bridge", daemon=True).start()
        threading.Thread(target=self._watch, name="rota-bridge-watch", daemon=True).start()
        log.info("Rota köprüsü 127.0.0.1:%s üzerinde", self.port)

    def stop(self) -> None:
        try:
            if json.loads(DISCOVERY.read_text(encoding="utf-8")).get("pid") == os.getpid():
                DISCOVERY.unlink()
        except Exception:
            pass
        if self._server:
            self._server.shutdown()


BRIDGE = Bridge()


# ---------------------------------------------------------------------- Atlas & Luna aracı
def register(registry) -> None:
    from atlasluna.tools.base import Tool, ToolCall, ToolContext, ToolResult

    class RotaTool(Tool):
        directive = "ROTA"
        usage = "@@ROTA: tabs | open <adres> | close <sekme no> | group <grup adı> | read [sekme no]"
        summary = "Rota tarayıcısında sekmeleri listeler, açar, kapatır, sekme grubuna geçer ya da açık sayfayı okur."
        example = "@@ROTA: open https://tr.wikipedia.org"
        untrusted = True

        def validate(self, call: ToolCall, ctx: ToolContext) -> str | None:
            verb = call.arg.strip().split(" ", 1)[0].lower()
            if verb not in ("tabs", "open", "close", "group", "read", "active"):
                return "bilinmeyen alt komut"
            return None if BRIDGE.connected() else "Rota açık değil"

        def needs_approval(self, call: ToolCall, ctx: ToolContext) -> bool:
            return call.arg.strip().split(" ", 1)[0].lower() in ("close",)

        def execute(self, call: ToolCall, ctx: ToolContext) -> ToolResult:
            verb, _, rest = call.arg.strip().partition(" ")
            verb, rest = verb.lower(), rest.strip()
            try:
                if verb == "tabs":
                    tabs = BRIDGE.action("listTabs")
                    return self.ok(call, "\n".join(f"[{t['id']}] {t['title']} — {t['url']}" for t in tabs) or "açık sekme yok")
                if verb == "active":
                    return self.ok(call, json.dumps(BRIDGE.action("activeTab"), ensure_ascii=False))
                if verb == "open":
                    BRIDGE.action("openTab", {"url": rest})
                    return self.ok(call, f"açıldı: {rest}")
                if verb == "close":
                    BRIDGE.action("closeTab", {"tabId": int(rest)})
                    return self.ok(call, f"{rest} numaralı sekme kapatıldı")
                if verb == "group":
                    r = BRIDGE.action("switchGroup", {"name": rest})
                    return self.ok(call, f"“{rest}” grubuna geçildi ({r.get('tabs', 0)} sekme)")
                page = BRIDGE.action("readPage", {"tabId": int(rest)} if rest.isdigit() else {}, timeout=30)
                return ToolResult(self.directive, True, f"{page['title']}\n{page['url']}\n\n{page['text'][:6000]}", call, "ok", False, True)
            except Exception as e:
                return self.fail(call, str(e))

    registry.register(RotaTool())
    if not BRIDGE._server:
        BRIDGE.start()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    BRIDGE.start()
    print(f"Rota köprüsü hazır: 127.0.0.1:{BRIDGE.port}  (Ctrl+C ile kapat)")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
