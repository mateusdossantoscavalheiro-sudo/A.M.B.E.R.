# A.M.B.E.R. — Linha de Montagem (SCADA, Broker MQTT, Gêmeo 3D e ESP32)

Guia prático de instalação, montagem elétrica, gravação de firmware, configuração de rede/firewall e operação em qualquer PC Windows.

> Consulte o histórico detalhado de alterações (de `v2.2` para o estado atual) e pendências em [CHANGELOG.md](CHANGELOG.md).

---

## 1. Estrutura do Projeto

- `docker-compose.yml` — Containers do **Mosquitto** (`1883` TCP / `9001` WebSocket), **Node-RED** (`1880`) e **Esteira 3D** (`8085`, embutida no SCADA).
- `nodered/` — `Dockerfile` e pasta `data/` com os fluxos do supervisório **A.M.B.E.R.** (`flows.json`) e configurações (`settings.js`).
- `esteira-3d/` — Visualizador 3D em Three.js/Vite com modelo único otimizado (`public/models/esteira.glb`, preto fosco + laranja `#ff6b1a`, `InstancedMesh`, fade-out suave e velocidade calibrada), carregado em modo embutido no SCADA.
- `mosquitto/config/mosquitto.conf` — Configuração do broker MQTT para rede local isolada (sem autenticação).
- `esp32/esteira_atuador/` — Projeto **PlatformIO** com o firmware do ESP32 (`src/main.cpp`).
- `esp32/serial_mqtt_bridge.py` — Ponte USB Serial ↔ MQTT com reconexão automática controlada (dispensa senha de Wi-Fi no ESP32).
- `docs/` — Contrato oficial da visão computacional ([CONTRATO_MQTT_VISAO.md](docs/CONTRATO_MQTT_VISAO.md)) e pasta reservada para o diagrama elétrico atualizado.
- `CHANGELOG.md` — Contexto completo das mudanças, correções e checklist de próximos passos.

---

## 2. Subir o Ambiente Docker (Mosquitto + Node-RED + Esteira 3D)

1. Abra o **Docker Desktop** e aguarde inicializar.
2. No terminal (PowerShell), dentro da pasta do projeto, execute:
   ```powershell
   docker compose up -d --build
   ```
3. Acesse no navegador:
   - **Operação da Linha (SCADA):** http://localhost:1880/dashboard/scada
   - **Indicadores & Histórico:** http://localhost:1880/dashboard/analytics
   - **Bancada de Testes:** http://localhost:1880/dashboard/simulador
   - **Editor Node-RED:** http://localhost:1880

> **Nota de segurança:** Ao iniciar do zero (sem comando `LIGAR` retido no broker), SCADA, Esteira 3D e ESP32 iniciam todos em estado **PARADA**. Pressione **INICIAR** no painel para colocar a linha em operação.

Para parar os containers:
```powershell
docker compose down
```

---

## 3. Montagem Elétrica, Alimentação (9V) e Full-Step

*(Adicione o novo diagrama de ligações atualizado na pasta `docs/` quando finalizado.)*

### Alimentação e Segurança
- **Motor / Driver ULN2003 (`9V`):** A alimentação do motor de passo (`28BYJ-48` + `ULN2003`, que suporta `5V–12V`) é de **`9V`** (chaveada pelo relé `K1`: `COM` → `NO` → `ULN2003 +`) para fornecer mais torque à esteira.
- **ESP32 (`USB`):** Enquanto o ESP32 estiver conectado via USB ao PC, **não ligue `+5V` nem `9V` no pino `VIN`**. Compartilhe apenas o **`GND` em comum** entre a fonte externa, o `ULN2003`, o módulo relé e o ESP32. *(Mantenha a bobina do relé `JD-VCC` em `5V` caso seu módulo relé seja de `5V`).*

### Pinagem do Firmware (`esp32/esteira_atuador/src/main.cpp`)
- **`GPIO 25` (`D25`):** `IN1` do Módulo Relé (`Active-LOW`: `LOW` = liga/atraca `K1`, `HIGH` = desliga).
- **`GPIO 26, 27, 33, 32` (`D26, D27, D33, D32`):** `IN1..IN4` do `ULN2003`.
- **`GPIO 2`:** LED azul onboard do ESP32 (pisca 3x ao iniciar; aceso contínuo quando a esteira está ligada).

### Configuração do Motor de Passo (Full-Step)
- **Modo:** **Full-Step** (`SEQ_FULL_STEP`, 2 bobinas energizadas simultaneamente por passo = torque máximo no `28BYJ-48`).
- **Velocidade:** `INTERVALO_PASSO_US = 5000` (`5000 µs` = `200 passos/s`), evitando perda de passos na partida.
- **Estabilização do Relé:** O firmware aguarda `20 ms` (`delay(20)`) após atracar o relé `K1` antes de enviar o primeiro pulso ao `ULN2003`.
- Para ajustar a velocidade da esteira, altere `INTERVALO_PASSO_US` em [esp32/esteira_atuador/src/main.cpp](esp32/esteira_atuador/src/main.cpp) e regrave o firmware.

---

## 4. Gravar o Firmware no ESP32 (via PlatformIO)

1. Instale as dependências Python (não precisa de permissão de administrador):
   ```powershell
   python -m pip install --user -U platformio pyserial paho-mqtt
   ```
2. Conecte o ESP32 via cabo USB de dados e descubra a porta `COM` dele:
   ```powershell
   [System.IO.Ports.SerialPort]::GetPortNames()
   ```
3. Se a porta não for `COM15`, atualize `upload_port` e `monitor_port` em [esp32/esteira_atuador/platformio.ini](esp32/esteira_atuador/platformio.ini).
4. Compile e grave o código no ESP32:
   ```powershell
   python -m platformio run -d esp32\esteira_atuador -t upload
   ```
   *(Ao finalizar, o LED azul onboard do ESP32 pisca **3 vezes** confirmando a gravação).*

---

## 5. Rodar a Ponte Serial ↔ MQTT

Com o ESP32 plugado no USB, inicie a ponte informando a porta `COM` correta (padrão atual: `COM15`):
```powershell
python -u esp32\serial_mqtt_bridge.py COM15
```
- A ponte detecta o IP da placa de rede do PC e conecta no Mosquitto do Docker (evitando conflito caso exista outro serviço local em `localhost:1883`).
- Possui **reconexão automática controlada** (backoff progressivo `2s → 10s`, limite de 5 tentativas sem loop infinito) caso o cabo USB seja desconectado temporariamente.
- Mantenha este terminal aberto durante a operação.
- Teste no SCADA: clique em **INICIAR** → o LED azul do ESP32 acende, o relé `K1` atraca e o motor gira.

---

## 6. Liberar Acesso de Outro PC (Firewall do Windows)

Para que outro computador na mesma rede publique mensagens no seu broker MQTT:

### A) Descobrir o IP deste PC
```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch "Loopback|vEthernet" } | Select-Object InterfaceAlias, IPAddress
```

### B) Liberar a porta `1883` (TCP) no Firewall
1. Pressione **`Win + R`**, digite **`wf.msc`** e pressione Enter.
2. Clique em **Regras de Entrada** → **Nova Regra...**.
3. Escolha **Porta** → **TCP** → **Portas locais específicas:** `1883`.
4. Selecione **Permitir a conexão**.
5. Marque todos os perfis (**Domínio**, **Particular** e **Público**).
6. Nomeie como `MQTT Mosquitto 1883` e conclua.

*(Alternativa via PowerShell como Administrador):*
```powershell
New-NetFirewallRule -DisplayName "MQTT Mosquitto 1883" -Direction Inbound -Protocol TCP -LocalPort 1883 -Action Allow
```

### C) Testar conectividade a partir do outro PC
```powershell
Test-NetConnection <IP_DESTE_PC> -Port 1883
```
O resultado deve ser `TcpTestSucceeded : True`.

---

## 7. Tópicos MQTT e Integração com a Visão Computacional

Contrato oficial completo em [`docs/CONTRATO_MQTT_VISAO.md`](docs/CONTRATO_MQTT_VISAO.md).

| Direção | Tópico | Payload | Comportamento |
| :--- | :--- | :--- | :--- |
| Visão → Broker | `linha/visao` | `{"class":"white-triangle","confidence":0.96,"timestamp":"..."}` *(retain=false)* | Avalia a peça pelo **Filtro de Peças Permitidas** ao vivo no SCADA; exibe na esteira 3D e trava a linha (`PARAR`) se bloqueada |
| SCADA → Atuador / 3D | `linha/esteira/comando` | `LIGAR` / `PARAR` *(retain=true)* | Liga/destrava ou para o relé `K1`, o motor de passo e a esteira 3D |

### Exemplo em Python para a visão computacional publicar:
```powershell
pip install --user paho-mqtt
```
```python
import json
from datetime import datetime, timezone
import paho.mqtt.publish as publish

BROKER = "<IP_DESTE_PC>"

payload = json.dumps({
    "class": "white-triangle",
    "confidence": 0.96,
    "timestamp": datetime.now(timezone.utc).isoformat()
})
publish.single("linha/visao", payload, hostname=BROKER, port=1883, qos=1, retain=False)
```

### Teste rápido local via Docker:
```powershell
docker exec linha_mosquitto mosquitto_pub -t "linha/visao" -m '{"class":"white-triangle"}'
docker exec -it linha_mosquitto mosquitto_sub -t "linha/#" -v
```
