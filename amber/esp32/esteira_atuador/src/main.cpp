/*
 * Atuador da Esteira - Linha de Montagem (SENAI/CentroWEG)
 * Placa: ESP32 DEVKITV1
 * Comunicação: USB Serial (115200 baud) <-> Ponte MQTT (Mosquitto / Node-RED)
 *
 * Pinagem:
 *   - Módulo 2 Relés (Active-LOW): IN1 -> D25 (GPIO 25)
 *   - Driver ULN2003 + Motor de Passo 28BYJ-48:
 *       IN1 -> D26 (GPIO 26)
 *       IN2 -> D27 (GPIO 27)
 *       IN3 -> D33 (GPIO 33)
 *       IN4 -> D32 (GPIO 32)
 */

#include <Arduino.h>

// ==================== PINAGEM DO HARDWARE ====================
const int PINO_LED  = 2;  // LED azul onboard do ESP32 DEVKITV1 (GPIO 2)
const int PINO_RELE = 25; // D25 -> IN1 do Módulo Relé (Active-LOW: LOW = liga, HIGH = desliga)
const int PINOS_MOTOR[4] = {26, 27, 33, 32}; // D26, D27, D33, D32 -> ULN2003 IN1..IN4

// Velocidade do motor de passo em Full-Step (intervalo entre passos em microssegundos)
// 5000 us (200 passos/s) garante torque de partida confiável no 28BYJ-48 em Full-Step
const unsigned long INTERVALO_PASSO_US = 5000;

// Sequência Full-Step (2 bobinas energizadas por passo = torque máximo no 28BYJ-48)
const uint8_t SEQ_FULL_STEP[4][4] = {
  {1, 1, 0, 0},
  {0, 1, 1, 0},
  {0, 0, 1, 1},
  {1, 0, 0, 1}
};

// ==================== ESTADO GLOBAL ====================
bool esteiraAtiva = false;
int passoAtual = 0;
unsigned long ultimoPassoUs = 0;
String bufferSerial = "";

// ==================== FUNÇÕES DE HARDWARE ====================
void desligarBobinasMotor() {
  for (int i = 0; i < 4; i++) {
    digitalWrite(PINOS_MOTOR[i], LOW);
  }
}

void ligarEsteira() {
  if (!esteiraAtiva) {
    esteiraAtiva = true;
    digitalWrite(PINO_RELE, LOW); // Active-LOW: atraca o relé K1 e alimenta o ULN2003
    digitalWrite(PINO_LED, HIGH); // Acende LED azul onboard indicando esteira LIGADA
    delay(20);                    // Aguarda o relé K1 fechar os contatos antes do 1o passo
    ultimoPassoUs = micros();
    Serial.println("[ESTEIRA] LIGADA (Rele K1 atracado)");
  }
  Serial.println("STATUS:LIGADA");
}

void pararEsteira(const char* motivo) {
  esteiraAtiva = false;
  digitalWrite(PINO_RELE, HIGH); // Active-LOW: desatraca o relé K1 e corta os 5V do ULN2003
  digitalWrite(PINO_LED, LOW);   // Apaga LED azul onboard indicando esteira PARADA
  desligarBobinasMotor();        // Garante 0V em IN1..IN4
  Serial.print("[ESTEIRA] PARADA e TRAVADA - Motivo: ");
  Serial.println(motivo);
  Serial.println("STATUS:PARADA");
}

void executarPassoMotor() {
  unsigned long agoraUs = micros();
  if (agoraUs - ultimoPassoUs >= INTERVALO_PASSO_US) {
    ultimoPassoUs = agoraUs;
    for (int i = 0; i < 4; i++) {
      digitalWrite(PINOS_MOTOR[i], SEQ_FULL_STEP[passoAtual][i]);
    }
    passoAtual = (passoAtual + 1) % 4;
  }
}

void processarComando(String cmd) {
  cmd.trim();
  cmd.toUpperCase();
  if (cmd.length() == 0) return;

  if (cmd == "LIGAR") {
    ligarEsteira();
  } else if (cmd == "PARAR") {
    pararEsteira("Comando PARAR via SCADA / Nao Conforme");
  } else if (cmd == "PING") {
    Serial.println(esteiraAtiva ? "PONG:LIGADA" : "PONG:PARADA");
  }
}

// ==================== SETUP & LOOP ====================
void setup() {
  Serial.begin(115200);
  delay(200);

  // LED azul onboard pisca 3x ao iniciar para confirmar que o código está rodando
  pinMode(PINO_LED, OUTPUT);
  for (int i = 0; i < 3; i++) {
    digitalWrite(PINO_LED, HIGH);
    delay(180);
    digitalWrite(PINO_LED, LOW);
    delay(180);
  }

  // Inicializa relé DESLIGADO antes de tudo (Active-LOW -> HIGH)
  pinMode(PINO_RELE, OUTPUT);
  digitalWrite(PINO_RELE, HIGH);

  for (int i = 0; i < 4; i++) {
    pinMode(PINOS_MOTOR[i], OUTPUT);
    digitalWrite(PINOS_MOTOR[i], LOW);
  }

  pararEsteira("Inicializacao segura");
  Serial.println("[ESP32] Pronto e aguardando comandos via Serial/MQTT...");
}

void loop() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (bufferSerial.length() > 0) {
        processarComando(bufferSerial);
        bufferSerial = "";
      }
    } else {
      bufferSerial += c;
    }
  }

  if (esteiraAtiva) {
    executarPassoMotor();
  }
}
