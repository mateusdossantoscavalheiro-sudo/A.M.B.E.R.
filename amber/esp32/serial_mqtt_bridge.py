"""Ponte Serial <-> MQTT para o ESP32 da esteira (sem necessidade de Wi-Fi)."""

import socket
import sys
import threading
import time

import paho.mqtt.client as mqtt
import serial

SERIAL_PORT = "COM15"
BAUD_RATE = 115200
# Usa o IP da placa de rede (não localhost) para evitar conflito com outro serviço na porta 1883 local
MQTT_HOST = socket.gethostbyname(socket.gethostname()) or "10.129.224.152"
MQTT_PORT = 1883

TOPIC_COMANDO = "linha/esteira/comando"

MAX_RECONNECT_ATTEMPTS = 5
RECONNECT_BACKOFF_S = (2.0, 4.0, 6.0, 8.0, 10.0)


class SerialMqttBridge:
    def __init__(self, port: str, baud: int) -> None:
        self.port = port
        self.baud = baud
        self.ser: serial.Serial | None = None
        self._lock = threading.Lock()
        self._stop = False
        self._reconnect_failed = False
        self._open_serial()

    def _open_serial(self) -> None:
        ser = serial.Serial()
        ser.port = self.port
        ser.baudrate = self.baud
        ser.timeout = 0.25
        ser.write_timeout = 1.0
        ser.dtr = False
        ser.rts = False
        ser.open()
        self.ser = ser
        self._reconnect_failed = False

    def _close_serial_unsafe(self) -> None:
        if self.ser is not None:
            try:
                if self.ser.is_open:
                    self.ser.close()
            except Exception:
                pass
            self.ser = None

    def try_reconnect(self, max_attempts: int = MAX_RECONNECT_ATTEMPTS) -> bool:
        """Tenta reabrir a porta serial com backoff progressivo e limite fixo (sem loop infinito)."""
        with self._lock:
            if self._stop:
                return False
            if self.ser is not None and self.ser.is_open:
                return True
            self._close_serial_unsafe()

        for attempt in range(1, max_attempts + 1):
            if self._stop:
                return False
            wait_s = RECONNECT_BACKOFF_S[min(attempt - 1, len(RECONNECT_BACKOFF_S) - 1)]
            print(
                f"[BRIDGE] Reconectando em {self.port} (tentativa {attempt}/{max_attempts}) em {wait_s:.0f}s...",
                flush=True,
            )
            time.sleep(wait_s)
            if self._stop:
                return False
            with self._lock:
                try:
                    self._open_serial()
                    print(f"[BRIDGE] Porta {self.port} reconectada com sucesso.", flush=True)
                    return True
                except (serial.SerialException, OSError) as exc:
                    print(f"[BRIDGE] Tentativa {attempt} falhou: {exc}", flush=True)
                    self._close_serial_unsafe()

        self._reconnect_failed = True
        print(
            f"[BRIDGE] Limite de {max_attempts} tentativas atingido. Aguardando próximo comando MQTT para tentar novamente.",
            flush=True,
        )
        return False

    def send_to_esp32(self, cmd: str) -> None:
        with self._lock:
            ser = self.ser
        if ser is None or not ser.is_open:
            # Faz apenas 1 tentativa controlada ao receber comando se a porta estava caída
            if not self.try_reconnect(max_attempts=1):
                print(f"[BRIDGE] Comando '{cmd}' não enviado (porta {self.port} indisponível).", flush=True)
                return

        try:
            with self._lock:
                if self.ser is None or not self.ser.is_open:
                    raise serial.SerialException("Porta serial fechada")
                self.ser.write((cmd + "\n").encode("utf-8"))
                self.ser.flush()
            print(f"[BRIDGE -> ESP32] {cmd}", flush=True)
        except (serial.SerialException, OSError) as exc:
            print(f"[SERIAL ERRO TX] {exc}", flush=True)
            with self._lock:
                self._close_serial_unsafe()
            if self.try_reconnect(max_attempts=2):
                try:
                    with self._lock:
                        if self.ser is not None and self.ser.is_open:
                            self.ser.write((cmd + "\n").encode("utf-8"))
                            self.ser.flush()
                            print(f"[BRIDGE -> ESP32] {cmd} (reenviado após reconexão)", flush=True)
                except (serial.SerialException, OSError) as exc2:
                    print(f"[SERIAL ERRO REENVIO] {exc2}", flush=True)
                    with self._lock:
                        self._close_serial_unsafe()

    def read_serial_loop(self) -> None:
        while not self._stop:
            ser = self.ser
            if ser is None or not ser.is_open:
                if self._reconnect_failed:
                    time.sleep(1.0)
                    continue
                if not self.try_reconnect():
                    continue
                continue

            try:
                line = ser.readline().decode("utf-8", errors="replace").strip()
                if line:
                    print(f"[ESP32] {line}", flush=True)
            except (serial.SerialException, OSError) as exc:
                print(f"[SERIAL ERRO RX] {exc}", flush=True)
                with self._lock:
                    self._close_serial_unsafe()
                self.try_reconnect()

    def close(self) -> None:
        self._stop = True
        with self._lock:
            self._close_serial_unsafe()


def main() -> int:
    port = sys.argv[1] if len(sys.argv) > 1 else SERIAL_PORT
    print(f"[BRIDGE] Abrindo {port} a {BAUD_RATE} baud...", flush=True)
    bridge = SerialMqttBridge(port, BAUD_RATE)

    reader = threading.Thread(target=bridge.read_serial_loop, daemon=True)
    reader.start()

    time.sleep(1.5)
    bridge.send_to_esp32("PING")

    def on_connect(client, userdata, flags, reason_code, properties=None):
        print(f"[MQTT] Conectado em {MQTT_HOST}:{MQTT_PORT} (rc={reason_code})", flush=True)
        client.subscribe(TOPIC_COMANDO, qos=1)

    def on_message(client, userdata, msg):
        payload = msg.payload.decode("utf-8", errors="replace").strip()
        print(f"[MQTT RX] {msg.topic} -> {payload}", flush=True)

        if msg.topic == TOPIC_COMANDO:
            cmd = payload.upper()
            if cmd in ("LIGAR", "PARAR"):
                bridge.send_to_esp32(cmd)

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="bridge-serial-esp32")
    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(MQTT_HOST, MQTT_PORT, keepalive=60)

    try:
        client.loop_forever()
    except KeyboardInterrupt:
        print("\n[BRIDGE] Encerrando...", flush=True)
    finally:
        bridge.close()
        client.disconnect()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
