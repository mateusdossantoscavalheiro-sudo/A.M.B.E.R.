# 🏭 A.M.B.E.R. — Verificação Automatizada de Linha de Montagem

**Sistema Integrado de Inspeção Visual com Inteligência Artificial, IoT (MQTT), Supervisório SCADA, Gêmeo Digital 3D e Atuação Física via ESP32**

## 📑 Índice

 1. [Sobre o Projeto](#-sobre-o-projeto)

 2. [Objetivos e Justificativa](#-objetivos-e-justificativa)

 3. [Arquitetura Integrada do Sistema](#-arquitetura-integrada-do-sistema)

 4. [Estrutura do Repositório](#-estrutura-do-repositório)

 5. [Hardware, Mecânica 3D e Eletrônica](#-hardware-mecânica-3d-e-eletrônica)

 6. [Supervisório SCADA & Gêmeo Digital 3D](#-supervisório-scada--gêmeo-digital-3d)

 7. [Módulo de Visão Computacional (S32)](#-módulo-de-visão-computacional-s32)

 8. [Guia de Instalação e Operação Completa](#-guia-de-instalação-e-operação-completa)

    * [Passo 1: Subir o Ambiente Docker](#passo-1-subir-o-ambiente-docker-mosquitto--node-red--esteira-3d)

    * [Passo 2: Gravar o Firmware no ESP32 Atuador](#passo-2-gravar-o-firmware-no-esp32-atuador-via-platformio)

    * [Passo 3: Rodar a Ponte Serial ↔ MQTT](#passo-3-rodar-a-ponte-serial--mqtt)

    * [Passo 4: Iniciar a Visão Computacional (S32 / ESP32-CAM)](#passo-4-iniciar-a-visão-computacional-s32--esp32-cam)

    * [Passo 5: Rede Local e Firewall do Windows](#passo-5-rede-local-e-firewall-do-windows)

 9. [Contrato MQTT e Testes Rápidos](#-contrato-mqtt-e-testes-rápidos)

10. [Desafios Superados e Evolução Técnica](#-desafios-superados-e-evolução-técnica)

11. [Autores e Créditos Institucionais](#-autores-e-créditos-institucionais)

## 🎯 Sobre o Projeto

O **A.M.B.E.R.** (*Automated Monitoring, Belt Execution & Recognition*) é um ecossistema completo de **controle de qualidade automatizado para linhas de montagem**, desenvolvido no âmbito do curso **Técnico em Cibersistemas para Automação** do **SENAI CentroWEG** (Jaraguá do Sul – SC), na disciplina de **IoT e Conectividade**.

O sistema une **visão computacional embarcada/local (ESP32-CAM + YOLO)**, **mensageria industrial desacoplada (MQTT / Eclipse Mosquitto)**, **orquestração conteinerizada (Docker)**, **supervisório SCADA autoral (Node-RED)**, **Gêmeo Digital 3D em tempo real (Three.js)** e **acionamento eletromecânico preciso (ESP32 + Relé + ULN2003 + Motor de Passo 28BYJ-48 em esteira impressa em 3D)**.

Em operação, peças geométricas (**triângulos, círculos e quadrados** nas cores **preta, branca e vermelha**) percorrem a esteira transportadora. A câmera captura cada peça em tempo real, o modelo de inteligência artificial classifica sua forma e cor e publica o resultado no broker MQTT. O supervisório **A.M.B.E.R.** avalia instantaneamente a peça contra o **Filtro de Peças Permitidas** configurado pelo operador:

* **Peça Conforme:** a linha segue em operação contínua, o Gêmeo Digital 3D renderiza a passagem da peça e os indicadores de qualidade (**FPY — First Pass Yield**) são atualizados ao vivo.

* **Peça Não Conforme:** o sistema aciona o **intertravamento automático**, emite alerta visual no SCADA e envia o comando `PARAR` ao ESP32 atuador, que corta a alimentação do motor de passo via relé e trava a esteira até a retirada manual do item e a liberação pelo operador.

## 🚀 Objetivos e Justificativa

### Justificativa

No contexto da **Indústria 4.0**, processos manuais de inspeção visual estão sujeitos à fadiga operacional, falhas humanas e atrasos na detecção de não conformidades, gerando retrabalhos e custos evitáveis. Este projeto demonstra, em escala de bancada com arquitetura industrial real, como tecnologias abertas e acessíveis podem entregar rastreabilidade, intertravamento seguro e supervisão em tempo real.

### Objetivos Específicos

* **Comunicação Industrial (IoT):** Validar a troca de telemetria e comandos via protocolo **MQTT** utilizando o broker **Eclipse Mosquitto** e a plataforma **Node-RED** como supervisório SCADA.

* **Visão Computacional e IA:** Integrar a captura de vídeo do módulo **ESP32-CAM** a um pipeline de inferência local (**Python + YOLO**) capaz de classificar formas e cores em tempo real sem depender de nuvem ou internet.

* **Atuação Eletromecânica e Intertravamento:** Desenvolver o firmware do **ESP32 Controlador** para acionar a esteira via driver **ULN2003** e **módulo relé**, garantindo parada imediata diante de peças reprovadas.

* **Gêmeo Digital 3D:** Espelhar o estado físico da esteira e das peças detectadas em um modelo tridimensional interativo embutido diretamente na IHM.

* **Portabilidade e Padronização:** Conteinerizar toda a camada de servidor e supervisão com **Docker Compose**, permitindo subir o ambiente completo em qualquer máquina com um único comando.

## 🏗️ Arquitetura Integrada do Sistema

O sistema opera em ciclo fechado, orientado a eventos, com separação clara entre as camadas de **Percepção (Borda)**, **Processamento (IA)**, **Orquestração & Supervisão (Docker)** e **Atuação Física (Chão de Fábrica)**:

```
flowchart LR
    subgraph BORDA["1. Percepção (Borda)"]
        CAM["📷 ESP32-CAM<br/>Stream JPEG via Serial"]
    end

    subgraph VISAO["2. Visão Computacional (S32)"]
        PY["🧠 Python + OpenCV + YOLO<br/>(best.pt em CPU / Tripwire)"]
    end

    subgraph DOCKER["3. Orquestração & Supervisório (Docker Compose)"]
        MQTT["📡 Eclipse Mosquitto<br/>Broker MQTT (1883 / 9001)"]
        SCADA["🖥️ Node-RED SCADA (1880)<br/>A.M.B.E.R. IHM & KPIs (FPY)"]
        TWIN["🧊 Gêmeo Digital 3D (8085)<br/>Three.js / Vite (Embutido)"]
    end

    subgraph ATUACAO["4. Controle & Atuação Física"]
        BRIDGE["🔌 Ponte Serial ↔ MQTT<br/>(serial_mqtt_bridge.py)"]
        ESP["⚡ ESP32 Controlador<br/>Firmware PlatformIO"]
        MECH["⚙️ Relé K1 (9V) + ULN2003<br/>Motor 28BYJ-48 + Esteira 3D"]
    end

    CAM -- "USB Serial (Frames)" --> PY
    PY -- "MQTT Pub<br/>linha/visao" --> MQTT
    MQTT <--> SCADA
    MQTT <--> TWIN
    MQTT -- "MQTT Sub<br/>linha/esteira/comando" --> BRIDGE
    BRIDGE -- "USB Serial" --> ESP
    ESP -- "GPIO 25 (Relé)<br/>GPIO 26,27,33,32 (Full-Step)" --> MECH

```

## 📁 Estrutura do Repositório

```
.
├── docker-compose.yml                # Orquestração: Mosquitto (1883/9001), Node-RED (1880) e Esteira 3D (8085)
├── CHANGELOG.md                      # Histórico técnico de versões, correções e pendências
├── README.md                         # Documentação geral unificada (este arquivo)
│
├── mosquitto/
│   └── config/
│       └── mosquitto.conf            # Configuração do broker MQTT para rede local isolada
│
├── nodered/
│   ├── Dockerfile                    # Imagem Node-RED + FlowFuse Dashboard 2.0
│   └── data/
│       ├── flows.json                # Fluxos do supervisório A.M.B.E.R. (SCADA, KPIs, intertravamento)
│       └── settings.js               # Configurações do ambiente Node-RED
│
├── esteira-3d/
│   └── public/models/
│       └── esteira.glb               # Modelo 3D otimizado (preto fosco + laranja #FF6B1A) para Three.js/Vite
│
├── esp32/
│   ├── esteira_atuador/              # Projeto PlatformIO do ESP32 Controlador
│   │   ├── platformio.ini            # Configuração de placa e porta COM
│   │   └── src/main.cpp              # Firmware Full-Step, controle do relé K1 e LED de status
│   └── serial_mqtt_bridge.py         # Ponte USB Serial ↔ MQTT com reconexão controlada
│
├── visao-s32/                        # Pacote portátil de visão computacional (S32)
│   ├── s32_esp32cam_vision.py        # Pipeline de leitura serial, tripwire, inferência YOLO e MQTT
│   ├── s32_esp32cam_stream.ino       # Firmware Arduino para streaming JPEG da ESP32-CAM
│   ├── firmware_build/               # Binários pré-compilados para Arduino CLI
│   ├── requirements-s32.txt          # Dependências Python da visão computacional
│   └── runs_s32/linha_80/weights/
│       └── best.pt                   # Pesos treinados do modelo YOLO (offline / CPU)
│
└── docs/
    └── CONTRATO_MQTT_VISAO.md        # Contrato oficial de tópicos e payloads da visão computacional

```

## ⚡ Hardware, Mecânica 3D e Eletrônica

### Lista de Componentes (BOM)

| Componente | Especificação / Modelo | Função no Sistema | 
| ----- | ----- | ----- | 
| **Sensor de Visão** | Módulo **ESP32-CAM** (OV2640 2MP) + Base USB MB | Captura contínua de frames das peças na linha e envio via serial. | 
| **Controlador Principal** | **ESP32 DevKit WROOM-32** (30 pinos) | Execução do firmware de controle, acionamento do relé e pulsos do motor de passo. | 
| **Chaveamento / Isolamento** | **Módulo Relé 1 Canal 5V** (`SRD-05VDC-SL-C`) | Isolamento elétrico entre a lógica do ESP32 e a alimentação externa de potência (`K1`). | 
| **Atuador Principal** | **Motor de Passo 28BYJ-48** (5V) + **Driver ULN2003** | Tração controlada da esteira rolante acoplada à caixa redutora 1:3. | 
| **Alimentação de Potência** | **Fonte de Bancada DC** (ajustada em **9,0V / \~0,45A**) | Alimentação dedicada do motor via relé, garantindo torque sem sobrecarga térmica. | 
| **Estrutura Mecânica 3D** | **PLA Preto Fosco e Laranja (`#FF6B1A`)** (\~300g) | Esteira articulada (25 gomos com listras laranjas de contraste), caixa redutora 1:3, mancais, case da ESP32-CAM e peças de teste. | 

### Montagem Elétrica, Alimentação (9V) e Modo Full-Step

> ⚠️ **Regra Crítica de Segurança Elétrica:**
> Enquanto o ESP32 estiver conectado via cabo USB ao PC, **NUNCA ligue `+5V` nem `9V` no pino `VIN`**. Compartilhe apenas o **`GND` comum** entre a fonte externa, o driver `ULN2003`, o módulo relé e o ESP32. Caso o módulo relé possua jumper `JD-VCC` para bobina de `5V`, mantenha a bobina alimentada em `5V`.

* **Alimentação do Motor (`9V`):** A tensão de `9V` (chaveada pelo relé `K1`: `COM` → `NO` → `ULN2003 +`) compensa a queda interna dos transistores Darlington do `ULN2003` (\~1,3V) e fornece o torque necessário para tracionar a esteira em PLA sem aquecimento excessivo.

* **Modo de Acionamento (`Full-Step`):** O firmware utiliza a sequência `SEQ_FULL_STEP` (2 bobinas energizadas simultaneamente por passo = torque máximo contínuo no `28BYJ-48`).

* **Velocidade e Estabilização:** `INTERVALO_PASSO_US = 5000` (`5000 µs` = `200 passos/s`), evitando perda de passos na partida. O firmware aguarda `20 ms` (`delay(20)`) após atracar o relé `K1` antes de enviar o primeiro pulso ao `ULN2003`.

### Mapeamento de Pinagem (`esp32/esteira_atuador/src/main.cpp`)

| Pino ESP32 | Destino | Comportamento | 
| ----- | ----- | ----- | 
| **`GPIO 25` (`D25`)** | `IN1` do Módulo Relé (`K1`) | **Active-LOW:** `LOW` = atraca o relé (liga potência) / `HIGH` = desliga. | 
| **`GPIO 26` (`D26`)** | `IN1` do Driver `ULN2003` | Fase A do motor de passo. | 
| **`GPIO 27` (`D27`)** | `IN2` do Driver `ULN2003` | Fase B do motor de passo. | 
| **`GPIO 33` (`D33`)** | `IN3` do Driver `ULN2003` | Fase C do motor de passo. | 
| **`GPIO 32` (`D32`)** | `IN4` do Driver `ULN2003` | Fase D do motor de passo. | 
| **`GPIO 2`** | LED Azul Onboard | Pisca **3x** ao inicializar; permanece **aceso contínuo** com a esteira em operação. | 

### Identidade Mecânica & Peças de Inspeção

* **Esteira Transportadora:** Baseada no conjunto modular com caixa de redução **1:3** impressa em PLA preto fosco com detalhes em laranja **`#FF6B1A`**. Cada gomo da correia possui **listras diagonais laranjas** projetadas especificamente para criar contraste visual e garantir que peças **pretas** sejam detectadas com alta precisão pela câmera.

* **Suporte de Câmera:** O módulo **ESP32-CAM** opera alojado em uma *case* impressa em 3D, montada em tripé posicionado sobre a região central da esteira.

* **Classes de Peças Reconhecidas:** Combinações de 3 formas (**triângulo**, **círculo**, **quadrado**) e 3 cores (**preto**, **branco**, **vermelho**):
  `black-circle`, `black-square`, `black-triangle`, `red-circle`, `red-square`, `red-triangle`, `white-circle`, `white-square`, `white-triangle`.

## 🖥️ Supervisório SCADA & Gêmeo Digital 3D

Construído sobre **Node-RED** + **FlowFuse Dashboard 2.0**, o supervisório **A.M.B.E.R.** disponibiliza três interfaces principais:

1. **Operação da Linha (`/dashboard/scada`):**

   * Controles de partida (**EM OPERAÇÃO**), parada manual (**PARAR**) e reinício de turno (**ZERAR**).

   * **Visualização ao Vivo (Gêmeo Digital 3D):** Renderização em **Three.js/Vite** (`esteira.glb` com `InstancedMesh`, fade-out suave e câmera interativa com visões *Geral*, *CAM-01* e *Topo*), sincronizada em tempo real com a esteira física e as peças lidas via MQTT.

   * **Filtro de Peças Permitidas:** Permite ao operador selecionar dinamicamente em tempo de execução quais cores/formatos ou peças específicas são consideradas conformes.

   * **Painel de Última Peça Lida & Intertravamento:** Exibe a classificação recebida, horário da leitura e trava automaticamente a linha em caso de peça não conforme.

2. **Indicadores & Histórico (`/dashboard/analytics`):**

   * Monitoramento de KPIs industriais: total inspecionado, conformes, não conformes, taxa de rejeito, paradas por defeito, cadência da linha e **FPY (First Pass Yield)** com gráfico de tendência.

3. **Bancada de Testes (`/dashboard/simulador`):**

   * Ambiente de simulação para injetar eventos de inspeção e testar a lógica de intertravamento e o Gêmeo 3D sem precisar acionar a câmera física.

> **Estado Seguro na Inicialização:** Ao iniciar do zero (sem comando `LIGAR` retido no broker), o SCADA, o Gêmeo Digital 3D e o ESP32 iniciam sincronizados em estado **PARADA**.

## 📷 Módulo de Visão Computacional (S32)

O pacote portátil **S32** realiza a leitura dos frames JPEG enviados pela **ESP32-CAM** via porta serial e executa a inferência localmente com o modelo YOLO já treinado (`runs_s32/linha_80/weights/best.pt`):

* **100% Offline:** Inferência forçada em **CPU**, sem necessidade de internet, GPU dedicada ou chave de API externa.

* **Lógica de Tripwire:** Detecta a passagem da peça pela linha virtual de inspeção, evitando leituras duplicadas do mesmo objeto.

* **Controles de Teclado em Tempo Real:**

  * `R` — Inicia/para gravação de vídeo na pasta `Media\`.

  * `L` — Alterna a lanterna (LED flash) contínua da ESP32-CAM.

  * `T` — Ativa/desativa o flash sincronizado por evento de *tripwire*.

  * `Q` ou `Esc` — Encerra o aplicativo com segurança.

## 🛠️ Guia de Instalação e Operação Completa

### Pré-requisitos

* **Windows 10/11** com **Docker Desktop** instalado e em execução.

* **Python 3.12+** (com `pip` habilitado no PATH).

* Cabos **USB de dados** (não utilize cabos apenas de carregamento) para o ESP32 Controlador e para a ESP32-CAM.

### Passo 1: Subir o Ambiente Docker (Mosquitto + Node-RED + Esteira 3D)

1. Abra o **Docker Desktop** e aguarde a inicialização do motor.

2. No PowerShell, dentro da pasta raiz do projeto, execute:

   ```
   docker compose up -d --build
   
   ```

3. Acesse as interfaces no navegador:

   * **Operação da Linha (SCADA):** `http://localhost:1880/dashboard/scada`

   * **Indicadores & Histórico:** `http://localhost:1880/dashboard/analytics`

   * **Bancada de Testes:** `http://localhost:1880/dashboard/simulador`

   * **Editor Node-RED:** `http://localhost:1880`

Para encerrar os containers:

```
docker compose down

```

### Passo 2: Gravar o Firmware no ESP32 Atuador (via PlatformIO)

1. Instale as dependências Python necessárias (não requer permissão de administrador):

   ```
   python -m pip install --user -U platformio pyserial paho-mqtt
   
   ```

2. Conecte o ESP32 Controlador via USB e identifique a porta `COM`:

   ```
   [System.IO.Ports.SerialPort]::GetPortNames()
   
   ```

3. Caso a porta seja diferente de `COM15`, atualize `upload_port` e `monitor_port` em `esp32/esteira_atuador/platformio.ini`.

4. Compile e faça o upload do firmware:

   ```
   python -m platformio run -d esp32\esteira_atuador -t upload
   
   ```

   *(Ao concluir, o LED azul onboard do ESP32 piscará **3 vezes** confirmando a gravação).*

### Passo 3: Rodar a Ponte Serial ↔ MQTT

A ponte dispensa configuração de Wi-Fi no ESP32 e possui reconexão automática controlada (*backoff* progressivo `2s → 10s`, limite de 5 tentativas) caso o cabo USB seja desconectado:

```
python -u esp32\serial_mqtt_bridge.py COM15

```

*(Substitua `COM15` pela porta do seu ESP32 e mantenha este terminal aberto durante toda a operação).*

### Passo 4: Iniciar a Visão Computacional (S32 / ESP32-CAM)

1. Abra um novo terminal PowerShell na pasta do módulo de visão (`visao-s32/`).

2. Instale as dependências e execute o script informando a porta `COM` da ESP32-CAM:

   ```
   py -m pip install -r requirements-s32.txt
   py .\s32_esp32cam_vision.py --port COM3
   
   ```

   * Para testar a visão computacional isoladamente sem broker MQTT ativo, adicione a flag `--no-mqtt`.

   * **Gravando uma ESP32-CAM nova:** Abra `s32_esp32cam_stream.ino` na Arduino IDE, selecione a placa `AI Thinker ESP32-CAM`, conecte `GPIO0` ao `GND` durante o upload, remova o jumper após gravar e reinicie a placa. (Binários pré-compilados também estão disponíveis em `firmware_build/` para Arduino CLI).

### Passo 5: Rede Local e Firewall do Windows

Caso a visão computacional (S32) esteja rodando em **outro computador** na mesma rede, libere a porta `1883` (TCP) no PC onde o Docker está rodando:

1. **Descubra o IP do PC servidor:**

   ```
   Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch "Loopback|vEthernet" } | Select-Object InterfaceAlias, IPAddress
   
   ```

2. **Libere a porta `1883` no Firewall (PowerShell como Administrador):**

   ```
   New-NetFirewallRule -DisplayName "MQTT Mosquitto 1883" -Direction Inbound -Protocol TCP -LocalPort 1883 -Action Allow
   
   ```

3. **Teste a conexão a partir do PC da visão computacional:**

   ```
   Test-NetConnection <IP_DO_SERVIDOR> -Port 1883
   
   ```

   O retorno deve confirmar `TcpTestSucceeded : True`.

## 📡 Contrato MQTT e Testes Rápidos

O contrato completo está documentado em [`docs/CONTRATO_MQTT_VISAO.md`](docs/CONTRATO_MQTT_VISAO.md).

| Direção | Tópico | Payload / Exemplo | Flags | Comportamento | 
| ----- | ----- | ----- | ----- | ----- | 
| **Visão → Broker** | `linha/visao` | `{"class":"white-triangle","confidence":0.96,"timestamp":"2026-12-10T11:30:00Z"}` | `QoS 1`, `retain=false` | Avalia a peça no Filtro do SCADA, anima no Gêmeo 3D e trava a linha (`PARAR`) se não conforme. | 
| **SCADA → Atuador / 3D** | `linha/esteira/comando` | `LIGAR` ou `PARAR` | `retain=true` | Aciona/destrava ou interrompe o relé `K1`, o motor de passo e a animação da esteira 3D. | 
| **Atuador → SCADA** | `linha/esteira/status` | `RODANDO` ou `PARADO` | — | Telemetria do estado operacional atual do controlador físico. | 

### Testes Rápidos via Terminal (Docker)

```
# Simular a leitura de uma peça via broker Mosquitto
docker exec linha_mosquitto mosquitto_pub -t "linha/visao" -m '{"class":"white-triangle","confidence":0.96}'

# Monitorar todo o tráfego MQTT da linha em tempo real
docker exec -it linha_mosquitto mosquitto_sub -t "linha/#" -v

```

## 🧩 Desafios Superados e Evolução Técnica

Durante o desenvolvimento em ambiente acadêmico/corporativo, o projeto enfrentou restrições severas de infraestrutura que exigiram soluções de engenharia criativas para viabilizar a integração ponta a ponta:

1. **Bloqueios de Rede Corporativa e Ausência de Wi-Fi nos PCs:** Resolvido com a criação da **Ponte Serial ↔ MQTT (`serial_mqtt_bridge.py`)** e do **streaming JPEG via USB Serial** na ESP32-CAM, eliminando a dependência de redes sem fio nos microcontroladores.

2. **Processamento em Tempo Real sem GPU/Internet:** O modelo YOLO foi treinado e empacotado localmente (`best.pt`) com inferência otimizada em CPU e lógica de *tripwire*, garantindo funcionamento 100% offline.

3. **Torque vs. Aquecimento no Motor 28BYJ-48:** A calibração da fonte em **9,0V** combinada ao acionamento **Full-Step** (`5000 µs`), lubrificação das engrenagens 1:3 em PLA e alinhamento preciso do eixo de saída eliminou travamentos mecânicos e manteve a temperatura segura para a estrutura em PLA.

4. **Contraste de Peças Pretas sobre Esteira Preta:** Solucionado diretamente no design mecânico com a adição de **listras diagonais laranjas (`#FF6B1A`)** nos elos da correia, permitindo que o modelo de visão segmente peças escuras com alta confiabilidade.

## 👥 Autores e Créditos Institucionais

Projeto desenvolvido para a disciplina de **IoT e Conectividade** e **Inteligência Artificial e Ferramentas para Análise de Dados em Sistemas Industriais** do curso **Técnico em Cibersistemas para Automação** — **SESI SENAI CentroWEG** (Jaraguá do Sul – SC, 2026).

* **André Matteussi**

* **Brayan Krystopher Kuester**

* **Mateus dos Santos Cavalheiro**

**Orientação:** Prof. Lucas Sousa dos Santos e Fabiano da Silva Luiz
