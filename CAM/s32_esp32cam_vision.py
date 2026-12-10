"""S32: ESP32-CAM serial preview, local inference, MQTT and clean MP4 capture.

The API key is read from ROBOFLOW_API_KEY and is intentionally not stored here.
Press R to start/stop capture, Q/Esc to quit.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import os
import queue
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import serial
import tkinter as tk
from PIL import Image, ImageTk

# The S32 pipeline is intentionally CPU-only. These must be set before the
# Roboflow/inference package imports torch and chooses a device.
os.environ["DEVICE"] = "cpu"
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"

try:
    import paho.mqtt.client as mqtt
except Exception:
    mqtt = None


DEFAULT_MODEL = str(Path(__file__).resolve().parent / "runs_s32" / "linha_80" /
                    "weights" / "best.pt")
VALID_CLASSES = {
    "black-triangle", "black-square", "black-circle",
    "red-triangle", "red-square", "red-circle",
    "white-triangle", "white-square", "white-circle",
}
BG = "#101418"
PANEL = "#182027"
AMBER = "#ffbf00"
GREEN = "#55d187"
MUTED = "#9aa7b2"


def preprocess(frame: np.ndarray) -> np.ndarray:
    """Reduce clipped highlights while preserving color and edges.

    This is deliberately conservative: highlight compression, mild local
    contrast, and a small saturation correction. It is applied identically to
    inference and the clean recording.
    """
    # Keep this path cheap: it runs before the serial frame is queued.
    # CLAHE was visually useful but reduced the receive loop to ~4 FPS.
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV).astype(np.float32)
    value = hsv[:, :, 2]
    p99 = float(np.percentile(value, 99.5))
    if p99 > 244.0:
        value *= 244.0 / p99
    hsv[:, :, 2] = np.clip(value, 0, 255)
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * 1.05, 0, 255)
    out = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
    return out


def iou(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    x1 = max(a[0], b[0]); y1 = max(a[1], b[1])
    x2 = min(a[2], b[2]); y2 = min(a[3], b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    aa = max(1.0, a[2] - a[0]) * max(1.0, a[3] - a[1])
    bb = max(1.0, b[2] - b[0]) * max(1.0, b[3] - b[1])
    return inter / max(1.0, aa + bb - inter)


def extract_detections(result: Any) -> list[tuple[str, float, tuple[float, ...]]]:
    found: list[tuple[str, float, tuple[float, ...]]] = []
    responses = result if isinstance(result, list) else [result]
    for response in responses:
        for p in getattr(response, "predictions", []) or []:
            cls = str(getattr(p, "class_name", getattr(p, "class", "unknown")))
            conf = float(getattr(p, "confidence", 0.0))
            x, y, w, h = map(float, (p.x, p.y, p.width, p.height))
            found.append((cls, conf, (x - w / 2, y - h / 2, x + w / 2, y + h / 2)))
    return found


def extract_ultralytics_detections(results: Any) -> list[tuple[str, float, tuple[float, ...]]]:
    found: list[tuple[str, float, tuple[float, ...]]] = []
    for result in results:
        names = getattr(result, "names", {}) or {}
        boxes = getattr(result, "boxes", None)
        if boxes is None:
            continue
        for box in boxes:
            cls_id = int(box.cls[0].item())
            conf = float(box.conf[0].item())
            x1, y1, x2, y2 = map(float, box.xyxy[0].tolist())
            found.append((str(names.get(cls_id, cls_id)), conf, (x1, y1, x2, y2)))
    return found


def inference_worker(input_queue: Any, output_queue: Any, model_id: str,
                     confidence: float, inference_imgsz: int) -> None:
    """Run CPU inference out of process so it cannot starve serial reception."""
    try:
        import torch
        torch.set_num_threads(2)
        torch.set_num_interop_threads(1)
        local_model = Path(model_id).expanduser().resolve()
        if local_model.is_file():
            from ultralytics import YOLO
            model = YOLO(str(local_model))
            local = True
        else:
            from inference import get_model
            model = get_model(model_id=model_id, api_key=os.environ.get("ROBOFLOW_API_KEY"))
            local = False
        while True:
            jpg = input_queue.get()
            if jpg is None: return
            try:
                while True: jpg = input_queue.get_nowait()
            except queue.Empty: pass
            frame = cv2.imdecode(np.frombuffer(jpg, np.uint8), cv2.IMREAD_COLOR)
            if frame is None: continue
            frame = preprocess(frame)
            if local:
                result = model(frame, conf=confidence, imgsz=inference_imgsz,
                               device="cpu", verbose=False)
                detections = extract_ultralytics_detections(result)
            else:
                result = model.infer(frame, confidence=confidence)
                detections = extract_detections(result)
            try:
                while True: output_queue.get_nowait()
            except queue.Empty: pass
            try: output_queue.put_nowait(detections)
            except Exception: pass
    except Exception as exc:
        try: output_queue.put_nowait({"error": str(exc)})
        except Exception: pass


class App:
    def __init__(self, root: tk.Tk, args: argparse.Namespace) -> None:
        self.root = root
        self.args = args
        root.title("S32 — Visão computacional")
        root.configure(bg="black"); root.geometry("720x520"); root.minsize(480, 360)
        self.image_label = tk.Label(root, text="Aguardando ESP32-CAM...", bg="black", fg="white")
        self.image_label.pack(fill="both", expand=True)

        self.running = True
        self.recording = False
        self.writer: cv2.VideoWriter | None = None
        self.record_path = ""
        self.frames = 0
        self.infer_frames = 0
        self.events = 0
        self.start_time = time.monotonic()
        self.rx_fps = 0.0; self.infer_fps = 0.0
        self._fps_t = self.start_time; self._fps_rx = 0; self._fps_infer = 0
        self.last_frame: np.ndarray | None = None
        self.last_detections: list[tuple[str, float, tuple[float, ...]]] = []
        self.tracks: dict[int, dict[str, Any]] = {}
        self.next_track = 1
        self.frame_queue = mp.Queue(maxsize=1)
        self.result_queue = mp.Queue(maxsize=1)
        self.model_error = ""
        self.mqtt_client = None
        self.serial_conn = None
        self.serial_lock = threading.Lock()
        self.lantern_on = False
        self.tripwire_flash = False
        self.flash_icon_until = 0.0
        self.connect_mqtt()
        self.root.bind("<KeyPress-r>", lambda _e: self.toggle_recording())
        self.root.bind("<KeyPress-R>", lambda _e: self.toggle_recording())
        self.root.bind("<KeyPress-l>", lambda _e: self.toggle_lantern())
        self.root.bind("<KeyPress-L>", lambda _e: self.toggle_lantern())
        self.root.bind("<KeyPress-t>", lambda _e: self.toggle_tripwire_flash())
        self.root.bind("<KeyPress-T>", lambda _e: self.toggle_tripwire_flash())
        self.root.bind("<KeyPress-q>", lambda _e: self.close())
        self.root.bind("<Escape>", lambda _e: self.close())
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self.infer_process = mp.Process(target=inference_worker,
                                        args=(self.frame_queue, self.result_queue,
                                              self.args.model_id, self.args.confidence,
                                              self.args.inference_imgsz),
                                        daemon=True)
        self.infer_process.start()
        threading.Thread(target=self.serial_loop, daemon=True).start()
        threading.Thread(target=self.result_loop, daemon=True).start()
        self.root.after(30, self.ui_tick)

    def connect_mqtt(self) -> None:
        if mqtt is None or self.args.no_mqtt:
            return
        try:
            self.mqtt_client = mqtt.Client(protocol=mqtt.MQTTv311)
            self.mqtt_client.connect(self.args.mqtt_host, self.args.mqtt_port, keepalive=60)
            self.mqtt_client.loop_start()
        except Exception as exc:
            self.model_error = f"MQTT offline: {exc}"
            self.mqtt_client = None

    def serial_loop(self) -> None:
        try:
            ser = serial.Serial(self.args.port, self.args.baud, timeout=0.05,
                                dsrdtr=False, rtscts=False)
            ser.dtr = False; ser.rts = False
            self.serial_conn = ser
        except Exception as exc:
            self.model_error = f"Serial: {exc}"
            return
        buf = bytearray()
        try:
            while self.running:
                buf.extend(ser.read(16384))
                soi = buf.find(b"\xff\xd8")
                if soi < 0:
                    if len(buf) > 1: del buf[:-1]
                    continue
                eoi = buf.find(b"\xff\xd9", soi + 2)
                if eoi < 0:
                    if soi: del buf[:soi]
                    continue
                jpg = bytes(buf[soi:eoi + 2]); del buf[:eoi + 2]
                frame = cv2.imdecode(np.frombuffer(jpg, np.uint8), cv2.IMREAD_COLOR)
                if frame is None: continue
                processed = preprocess(frame)
                self.last_frame = processed
                if self.recording and self.writer is not None:
                    self.writer.write(processed)
                try: self.frame_queue.put_nowait(jpg)
                except Exception: pass
                self.frames += 1
                self._fps_rx += 1
                now = time.monotonic()
                if now - self._fps_t >= 1.0:
                    self.rx_fps = self._fps_rx / (now - self._fps_t)
                    self.infer_fps = self._fps_infer / (now - self._fps_t)
                    self._fps_rx = 0; self._fps_infer = 0; self._fps_t = now
        finally:
            self.serial_conn = None
            ser.close()
            self.stop_recording()

    def send_camera_command(self, command: str) -> None:
        conn = self.serial_conn
        if conn is None or not conn.is_open:
            self.model_error = "ESP32 desconectado"
            return
        try:
            with self.serial_lock:
                conn.write(command.encode("ascii"))
                conn.flush()
        except Exception as exc:
            self.model_error = f"Comando ESP32: {exc}"

    def toggle_lantern(self) -> None:
        self.lantern_on = not self.lantern_on
        self.send_camera_command("L")

    def toggle_tripwire_flash(self) -> None:
        self.tripwire_flash = not self.tripwire_flash

    def result_loop(self) -> None:
        while self.running:
            try:
                detections = self.result_queue.get(timeout=0.2)
                if isinstance(detections, dict) and "error" in detections:
                    self.model_error = f"Modelo: {detections['error']}"
                    continue
                self.infer_frames += 1
                self._fps_infer += 1
                self.update_tracks(detections)
            except queue.Empty: pass
            except Exception as exc: self.model_error = f"Inferência: {exc}"

    def update_tracks(self, detections: list[tuple[str, float, tuple[float, ...]]]) -> None:
        used: set[int] = set(); updated: dict[int, dict[str, Any]] = {}
        width = self.last_frame.shape[1] if self.last_frame is not None else 320
        line_x = width * self.args.tripwire
        for tid, old in self.tracks.items():
            best = (-1.0, -1)
            for i, (cls, _conf, box) in enumerate(detections):
                if i in used or cls != old["class"]: continue
                score = iou(old["box"], box)
                if score > best[0]: best = (score, i)
            if best[0] < 0.15:
                # Keep the track alive through short inference/serial gaps.
                # This prevents reacquiring the same piece as a new track.
                if old.get("missed", 0) < self.args.track_max_missed:
                    old = dict(old)
                    old["missed"] = old.get("missed", 0) + 1
                    updated[tid] = old
                continue
            i = best[1]; cls, conf, box = detections[i]; used.add(i)
            old_x = (old["box"][0] + old["box"][2]) / 2
            new_x = (box[0] + box[2]) / 2
            crossed = (old_x < line_x <= new_x) or (old_x >= line_x > new_x)
            if crossed and not old.get("emitted", False):
                self.emit(cls, conf)
                if self.tripwire_flash and not self.recording:
                    self.send_camera_command("T")
                    self.flash_icon_until = time.monotonic() + 0.45
                emitted = True
            else:
                emitted = old.get("emitted", False)
            updated[tid] = {"class": cls, "conf": conf, "box": box,
                            "age": old["age"] + 1, "missed": 0,
                            "emitted": emitted}
        for i, (cls, conf, box) in enumerate(detections):
            if i not in used:
                updated[self.next_track] = {"class": cls, "conf": conf, "box": box,
                                            "age": 1, "missed": 0, "emitted": False}
                self.next_track += 1
        self.tracks = updated

    def emit(self, cls: str, confidence: float) -> None:
        cls = cls.lower().replace("_", "-")
        if cls not in VALID_CLASSES: return
        payload = {"class": cls, "confidence": round(confidence, 4),
                   "timestamp": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")}
        if self.mqtt_client is not None:
            try: self.mqtt_client.publish("linha/visao", json.dumps(payload), qos=1, retain=False)
            except Exception as exc: self.model_error = f"MQTT publish: {exc}"
        print(json.dumps(payload, ensure_ascii=False), flush=True)
        self.events += 1

    def toggle_recording(self) -> None:
        if self.recording: self.stop_recording()
        else: self.start_recording()

    def start_recording(self) -> None:
        if self.last_frame is None: return
        out_dir = Path(self.args.output_dir); out_dir.mkdir(parents=True, exist_ok=True)
        self.record_path = str(out_dir / f"s32_{time.strftime('%Y%m%d_%H%M%S')}.mp4")
        h, w = self.last_frame.shape[:2]
        self.writer = cv2.VideoWriter(self.record_path, cv2.VideoWriter_fourcc(*"mp4v"),
                                      max(1.0, self.args.record_fps), (w, h))
        if not self.writer.isOpened():
            self.writer = None; self.model_error = "Não foi possível abrir o MP4"; return
        self.recording = True

    def stop_recording(self) -> None:
        if self.writer is not None: self.writer.release()
        self.writer = None
        self.recording = False

    def draw(self, frame: np.ndarray) -> np.ndarray:
        out = frame.copy(); line_x = int(frame.shape[1] * self.args.tripwire)
        amber = (0, 191, 255); red = (0, 0, 255)
        # Recording mode is intentionally clean: hide every diagnostic overlay
        # except the recording indicator and the A.M.B.E.R. signature.
        if not self.recording:
            cv2.line(out, (line_x, 0), (line_x, out.shape[0]), amber, 2)
            for tid, item in self.tracks.items():
                x1, y1, x2, y2 = map(int, item["box"])
                cv2.rectangle(out, (x1, y1), (x2, y2), amber, 2)
                cv2.putText(out, f"{item['class']} #{tid} {item['conf']:.2f}",
                            (x1, max(15, y1 - 5)), cv2.FONT_HERSHEY_SIMPLEX, .42,
                            amber, 1, cv2.LINE_AA)
            cv2.putText(out, f"FPS {self.rx_fps:.1f}",
                        (8, 18), cv2.FONT_HERSHEY_SIMPLEX, .42, amber, 1, cv2.LINE_AA)
            cv2.putText(out, time.strftime('%H:%M:%S'),
                        (8, 36), cv2.FONT_HERSHEY_SIMPLEX, .42, amber, 1, cv2.LINE_AA)
            if self.lantern_on:
                self.draw_lantern_icon(out, 76, 27, amber)
            if self.tripwire_flash and time.monotonic() < self.flash_icon_until:
                self.draw_camera_flash_icon(out, 105, 27, amber)
        h = out.shape[0]
        if self.recording and self.lantern_on:
            self.draw_lantern_icon(out, 76, 27, amber)
        if self.recording:
            pulse = red if int(time.monotonic() * 2) % 2 == 0 else (0, 0, 90)
            cv2.circle(out, (12, h - 28), 4, pulse, -1)
            cv2.putText(out, "REC", (22, h - 23), cv2.FONT_HERSHEY_SIMPLEX,
                        .42, red, 1, cv2.LINE_AA)
        cv2.putText(out, "A.M.B.E.R.", (8, h - 7), cv2.FONT_HERSHEY_SIMPLEX,
                    .42, amber, 1, cv2.LINE_AA)
        return cv2.cvtColor(out, cv2.COLOR_BGR2RGB)

    @staticmethod
    def draw_lantern_icon(image: np.ndarray, x: int, y: int,
                          color: tuple[int, int, int]) -> None:
        cv2.rectangle(image, (x + 4, y + 7), (x + 12, y + 18), color, 1)
        cv2.line(image, (x + 3, y + 7), (x + 13, y + 7), color, 1)
        cv2.line(image, (x + 5, y + 4), (x + 11, y + 4), color, 1)
        cv2.line(image, (x + 8, y + 1), (x + 8, y + 4), color, 1)
        cv2.line(image, (x + 2, y + 2), (x + 5, y + 5), color, 1)
        cv2.line(image, (x + 14, y + 2), (x + 11, y + 5), color, 1)

    @staticmethod
    def draw_camera_flash_icon(image: np.ndarray, x: int, y: int,
                               color: tuple[int, int, int]) -> None:
        cv2.rectangle(image, (x + 1, y + 7), (x + 17, y + 17), color, 1)
        cv2.line(image, (x + 4, y + 7), (x + 6, y + 4), color, 1)
        cv2.line(image, (x + 6, y + 4), (x + 13, y + 4), color, 1)
        cv2.circle(image, (x + 9, y + 12), 3, color, 1)
        pts = np.array([[x + 16, y + 1], [x + 18, y + 5],
                        [x + 21, y + 3], [x + 19, y + 8],
                        [x + 22, y + 9], [x + 17, y + 10]], np.int32)
        cv2.polylines(image, [pts], True, color, 1)

    def ui_tick(self) -> None:
        if not self.running: return
        if self.last_frame is not None:
            rgb = self.draw(self.last_frame)
            photo = ImageTk.PhotoImage(Image.fromarray(rgb))
            self.image_label.configure(image=photo, text=""); self.image_label.image = photo
        self.root.after(50, self.ui_tick)

    def close(self) -> None:
        self.running = False; self.stop_recording()
        try: self.frame_queue.put_nowait(None)
        except Exception: pass
        if getattr(self, "infer_process", None) is not None:
            self.infer_process.join(timeout=1)
            if self.infer_process.is_alive(): self.infer_process.terminate()
        if self.mqtt_client is not None:
            self.mqtt_client.loop_stop(); self.mqtt_client.disconnect()
        self.root.destroy()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", default=os.getenv("ESP32_PORT", "COM6"))
    ap.add_argument("--baud", type=int, default=int(os.getenv("ESP32_BAUD", "921600")))
    ap.add_argument("--model-id", default=os.getenv("ROBOFLOW_MODEL_ID", DEFAULT_MODEL))
    ap.add_argument("--confidence", type=float, default=0.25)
    ap.add_argument("--inference-imgsz", type=int, default=320)
    ap.add_argument("--tripwire", type=float, default=0.5)
    ap.add_argument("--track-max-missed", type=int, default=6,
                    help="frames to keep a track during short detection gaps")
    ap.add_argument("--record-fps", type=float, default=8.0)
    ap.add_argument("--output-dir", default=str(Path(__file__).resolve().parent / "Media"))
    ap.add_argument("--mqtt-host", default=os.getenv("MQTT_HOST", "10.129.224.152"))
    ap.add_argument("--mqtt-port", type=int, default=int(os.getenv("MQTT_PORT", "1883")))
    ap.add_argument("--no-mqtt", action="store_true")
    args = ap.parse_args()
    root = tk.Tk(); App(root, args); root.mainloop()


if __name__ == "__main__": main()
