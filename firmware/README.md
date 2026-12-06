# Firmware de la base (hardware, al final)

Aún sin código. Aquí irá el programa del ESP32 que mueve la base y lee los sensores.

## Plan

- **Placa**: ESP32 (DevKit o ESP32-C3 SuperMini), por su Bluetooth Low Energy (BLE).
- **Motores**: 2 × N20 con reductora y driver DRV8833 o TB6612FNG.
- **Sensores**: VL53L0X (distancia al frente), 2–4 × TCRT5000 apuntando al suelo (anti-caída)
  y TTP223 (táctil, funciona a través de 1–2 mm de plástico).
- **Conexión con el móvil**: Web Bluetooth desde la propia web, sin app nativa.

## Borrador del protocolo BLE

Servicio tipo UART (Nordic UART Service), mensajes de texto de una línea:

| Dirección | Mensaje | Significado |
| --- | --- | --- |
| móvil → base | `M <izq> <der>` | Velocidad de cada rueda, de -100 a 100 |
| móvil → base | `S` | Parar |
| base → móvil | `D <mm>` | Distancia al obstáculo de delante |
| base → móvil | `C <bits>` | Sensores anti-caída, p. ej. `C 0100` |
| base → móvil | `T <0/1>` | Toque en la cabeza |

## Reflejos que van en el ESP32 (no en el móvil)

- Si un sensor anti-caída deja de ver mesa, frena al instante.
- Si no llega ninguna orden en 500 ms o se corta el Bluetooth, se para.
