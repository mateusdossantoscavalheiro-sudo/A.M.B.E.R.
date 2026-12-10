# Contrato de Integração MQTT — Visão Computacional ↔ `A.M.B.E.R.`

Documento de referência para alinhar o módulo de **Visão Computacional** com o broker **Mosquitto**, o **SCADA (Node-RED)**, o **Atuador (ESP32)** e a **Esteira 3D**.

---

## 1. Conexão com o Broker MQTT

| Parâmetro | Valor | Observação |
| :--- | :--- | :--- |
| **Host (IP do servidor A.M.B.E.R.)** | `10.129.224.152` | Rede local (confirmar se o DHCP mudou em outro dia) |
| **Porta TCP (Visão / Python / ESP32)** | `1883` | MQTT padrão |
| **Porta WebSocket (Esteira 3D)** | `9001` | Uso interno do navegador |
| **Autenticação / TLS** | Desabilitados | Sem usuário/senha na rede local |
| **QoS recomendado** | `1` | Garante entrega de cada detecção |
| **Retain (Visão)** | `false` | **Importante:** não reter eventos de peça |

---

## 2. Tópicos MQTT

| Direção (Visão) | Tópico | Quem consome | Finalidade |
| :--- | :--- | :--- | :--- |
| **Publicar** | `linha/visao` | Node-RED (SCADA) + Esteira 3D | Envia a classe da peça detectada (`cor-formato`); o filtro dinâmico do SCADA decide aprovação/rejeição |
| **Assinar (opcional)** | `linha/esteira/comando` | ESP32 + Esteira 3D + SCADA | Estado de comando da esteira (`LIGAR` / `PARAR`, com `retain: true`) |

---

## 3. Formato do Payload JSON (`linha/visao`)

### Payload esperado
```json
{
  "class": "white-triangle",
  "confidence": 0.96,
  "timestamp": "2026-12-07T09:15:30-03:00"
}
```

| Campo | Obrigatório | Uso no `A.M.B.E.R.` |
| :--- | :--- | :--- |
| **`class`** | Sim | Classe no padrão `<cor>-<formato>` em inglês e minúsculas. Usada no filtro do SCADA, nos indicadores e para spawnar a peça correta no 3D. |
| **`timestamp`** | Opcional | Data/hora ISO 8601 da detecção. Se omitido, o SCADA usa o relógio do servidor. |
| **`confidence`** | Opcional | Confiança da detecção (`0.0` a `1.0`). Aceito no JSON, mas atualmente ignorado pelo SCADA. |

### Valores válidos para `class`

| Cores (`<cor>`) | Formatos (`<formato>`) |
| :--- | :--- |
| `black` | `triangle` |
| `red` | `square` |
| `white` | `circle` |

**9 combinações válidas:**
- `black-triangle`, `black-square`, `black-circle`
- `red-triangle`, `red-square`, `red-circle`
- `white-triangle`, `white-square`, `white-circle`

> **Tolerância a variações:** o SCADA e o `esteira-3d` normalizam maiúsculas, acentos e underscores (`white_triangle` → `white-triangle`), e também aceitam a chave `"classe"` caso necessário.

---

## 4. Fluxo de Intertravamento

1. A visão detecta uma peça passando sob a `CAM-01` e publica em `linha/visao` (ex.: `{"class": "red-square", "confidence": 0.96, "timestamp": "..."}`).
2. O **SCADA (Node-RED)** contabiliza a peça e valida a `class` contra o filtro ativo.
3. **Se permitida pelo filtro:** registra nos indicadores e a esteira continua operando normalmente.
4. **Se bloqueada pelo filtro:** aciona alarme sonoro/visual, destaca a peça em vermelho pulsante no 3D e publica **`PARAR`** em `linha/esteira/comando` (`retain: true`), travando o **ESP32** e a **Esteira 3D** até liberação manual do operador.

---

## 5. Exemplo Rápido em Python (`paho-mqtt`)

```python
import json
from datetime import datetime, timezone
import paho.mqtt.client as mqtt

BROKER_HOST = "10.129.224.152"  # IP do servidor A.M.B.E.R. na rede local
BROKER_PORT = 1883
TOPIC_VISAO = "linha/visao"

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.connect(BROKER_HOST, BROKER_PORT, keepalive=60)

payload = {
    "class": "white-triangle",
    "confidence": 0.97,
    "timestamp": datetime.now(timezone.utc).isoformat()
}

client.publish(TOPIC_VISAO, json.dumps(payload), qos=1, retain=False)
client.disconnect()
```

---

## 6. Checklist Rápido de Alinhamento com a Visão

- [x] IP do servidor `A.M.B.E.R.` na rede local: **`10.129.224.152`** (porta `1883`).
- [ ] Confirmar que o firewall do Windows libera entrada na porta TCP `1883` na rede local.
- [ ] Confirmar que a visão publica em **`linha/visao`** com **`class`**, **`timestamp`** e **`confidence`**.
- [ ] Confirmar se os 9 rótulos (`black/red/white` × `triangle/square/circle`) batem exatamente com o modelo treinado.
- [ ] Confirmar debounce/intervalo mínimo entre publicações para não contabilizar a mesma peça duas vezes sob a `CAM-01`.
