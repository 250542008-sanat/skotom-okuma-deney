#!/usr/bin/env python3
"""
beam_bridge.py
Streams live gaze data from the local Beam Eye Tracker app (macOS/iPhone)
over Server-Sent Events (SSE) on http://127.0.0.1:8765/events for the local
Skotom Okuma Prototipi web app.

Run with the dedicated venv:
    /Users/aysenur/Desktop/skotom-okuma-deney/.beam_venv/bin/python beam_bridge.py
"""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import eyeware.beam_eye_tracker as bet

HOST = "127.0.0.1"
PORT = 8765

state_lock = threading.Lock()
latest_sample = {
    "x": 0.0,
    "y": 0.0,
    "valid": False,
    "confidence": 0,
    "timestamp": 0.0,
    "sdkVersion": "",
    "status": "STARTING",
}


def poll_beam_loop():
    vp = bet.ViewportGeometry()
    vp.point_00 = bet.Point(x=0, y=0)
    vp.point_11 = bet.Point(x=1470, y=956)
    api = bet.API("SkotomBridge", vp)
    ver = api.get_version()
    sdk_ver = f"{ver.major}.{ver.minor}.{ver.patch}"
    null_ts = bet.NULL_DATA_TIMESTAMP()

    while True:
        try:
            rec_status = api.get_tracking_data_reception_status()
            tss = api.get_latest_tracking_state_set()
            us = tss.user_state()
            ts = us.timestamp_in_seconds
            if ts != null_ts:
                g = us.unified_screen_gaze
                conf = int(g.confidence)
                valid = conf >= 1
                with state_lock:
                    latest_sample.update({
                        "x": int(g.point_of_regard.x),
                        "y": int(g.point_of_regard.y),
                        "valid": valid,
                        "confidence": conf,
                        "timestamp": round(float(ts.value), 4),
                        "sdkVersion": sdk_ver,
                        "status": str(rec_status).split(".")[-1],
                    })
            else:
                with state_lock:
                    latest_sample.update({
                        "valid": False,
                        "confidence": 0,
                        "sdkVersion": sdk_ver,
                        "status": str(rec_status).split(".")[-1],
                    })
        except Exception as exc:
            with state_lock:
                latest_sample.update({
                    "valid": False,
                    "confidence": 0,
                    "status": f"ERROR:{exc}",
                })
        time.sleep(1.0 / 60.0)


class BridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return  # quiet 60Hz logs

    def _cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/status"):
            with state_lock:
                body = json.dumps(latest_sample).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self._cors_headers()
            self.end_headers()
            self.wfile.write(body)
            return

        if self.path.startswith("/events"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self._cors_headers()
            self.end_headers()
            try:
                while True:
                    with state_lock:
                        payload = json.dumps(latest_sample)
                    msg = f"data: {payload}\n\n".encode("utf-8")
                    self.wfile.write(msg)
                    self.wfile.flush()
                    time.sleep(1.0 / 60.0)
            except (BrokenPipeError, ConnectionResetError):
                return

        self.send_response(404)
        self.end_headers()


def main():
    t = threading.Thread(target=poll_beam_loop, daemon=True)
    t.start()
    server = ThreadingHTTPServer((HOST, PORT), BridgeHandler)
    print(f"Beam bridge listening on http://{HOST}:{PORT} (/status, /events)", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
