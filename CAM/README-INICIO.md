# S32 — Pacote portátil de inferência

Este pacote já contém o modelo treinado. Não é necessário treinar novamente.

## PC novo

1. Instale Python 3.12 ou mais recente.
2. Abra PowerShell nesta pasta.
3. Execute:

```powershell
py -m pip install -r requirements-s32.txt
py .\s32_esp32cam_vision.py --port COM3
```

Se a placa aparecer com outra porta, troque somente `COM3` pelo número exibido no Gerenciador de Dispositivos.

O modelo local está em `runs_s32\linha_80\weights\best.pt` e a inferência é forçada para CPU. Não precisa de chave Roboflow ou internet para detectar.

## Controles

- `R`: iniciar/parar gravação em `Media\`
- `L`: alternar lanterna contínua
- `T`: ativar/desativar flash por evento de tripwire
- `Q` ou `Esc`: sair

## ESP32-CAM nova

Use o arquivo `s32_esp32cam_stream.ino` na Arduino IDE, selecione `AI Thinker ESP32-CAM` e grave o firmware. Também há binários compilados em `firmware_build\` para uso com Arduino CLI.

O computador precisa ter um conversor USB-serial e os drivers correspondentes. Durante a gravação, GPIO0 fica no GND; depois remova GPIO0 do GND e reinicie a placa para transmitir os JPEGs pela serial.

## MQTT

O programa tenta publicar em `10.129.226.237:1883`, tópico `linha/visao`, QoS 1 e retain false. Se o broker não estiver disponível, use `--no-mqtt`; a visualização e a inferência continuam funcionando.
