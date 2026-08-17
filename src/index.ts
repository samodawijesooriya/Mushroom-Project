import dotenv from 'dotenv';
import path from 'path';
import mqtt, { MqttClient } from 'mqtt';
import { connectWorkerDB, SensorReading, DeviceStatusLog, ActuatorEvent, Threshold } from './db';
import { evaluateThresholds, isRecentAutoTrigger } from './automation';
import { logger } from './logger';

dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config({ path: path.join(__dirname, '../../.env.local') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mushroom_db';
const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || 'mqtt://127.0.0.1:1883';
const MQTT_USERNAME = process.env.MQTT_USERNAME || '';
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || '';

async function startWorker() {
  logger.info('Starting MushroomIoT Standalone Persistent Worker...');

  // 1. Connect DB
  await connectWorkerDB(MONGODB_URI);

  // 2. Connect MQTT
  const options: mqtt.IClientOptions = {
    clientId: 'mushroom_worker_' + Math.random().toString(16).substring(2, 8),
    clean: true,
    reconnectPeriod: 3000,
  };
  if (MQTT_USERNAME) options.username = MQTT_USERNAME;
  if (MQTT_PASSWORD) options.password = MQTT_PASSWORD;

  const client: MqttClient = mqtt.connect(MQTT_BROKER_URL, options);

  client.on('connect', () => {
    logger.info(`Connected to MQTT broker at ${MQTT_BROKER_URL}`);

    const topics = [
      'mushroom/+/sensors/temp',
      'mushroom/+/sensors/humidity',
      'mushroom/+/status',
      'mushroom/+/actuators/state',
      'mushroom/+/thresholds',
    ];

    topics.forEach((t) => {
      client.subscribe(t, (err) => {
        if (err) logger.error(`Failed to subscribe to ${t}:`, err);
        else logger.info(`Subscribed to topic pattern: ${t}`);
      });
    });
  });

  client.on('reconnect', () => {
    logger.warn('MQTT client reconnecting...');
  });

  client.on('error', (err) => {
    logger.error('MQTT error:', err.message);
  });

  client.on('message', async (topic: string, message: Buffer) => {
    const payloadStr = message.toString().trim();
    logger.debug(`[MQTT Ingestion] ${topic} -> ${payloadStr}`);

    const parts = topic.split('/');
    if (parts.length < 3 || parts[0] !== 'mushroom') return;

    const deviceId = parts[1];
    const category = parts[2];

    try {
      if (category === 'sensors') {
        const subSensor = parts[3]; // 'temp' | 'humidity'
        const val = parseFloat(payloadStr);

        if (!isNaN(val)) {
          if (subSensor === 'temp') {
            await SensorReading.create({
              deviceId,
              temp: val,
              humidity: 0,
              recordedAt: new Date(),
            });
            await evaluateThresholds(deviceId, client, 'temp', val);
          } else if (subSensor === 'humidity') {
            await SensorReading.create({
              deviceId,
              temp: 0,
              humidity: val,
              recordedAt: new Date(),
            });
            await evaluateThresholds(deviceId, client, 'humidity', val);
          }
        }
      } else if (category === 'status') {
        const status = payloadStr.toLowerCase() === 'online' ? 'online' : 'offline';
        await DeviceStatusLog.create({
          deviceId,
          status,
          timestamp: new Date(),
        });
        logger.info(`Device status log recorded: ${deviceId} -> ${status}`);
      } else if (category === 'actuators' && parts[3] === 'state') {
        try {
          const stateObj = JSON.parse(payloadStr);
          const actuators = ['fan', 'tap01', 'tap02', 'aux'] as const;

          for (const act of actuators) {
            if (stateObj[act]) {
              const stateVal = stateObj[act] === 'ON' ? 'ON' : 'OFF';
              const key = `${deviceId}-${act}-${stateVal}`;
              const source = isRecentAutoTrigger(key) ? 'auto' : 'manual';

              await ActuatorEvent.create({
                deviceId,
                actuator: act,
                state: stateVal,
                source,
                triggeredBy: source === 'auto' ? 'worker-automation' : 'dashboard-user',
                timestamp: new Date(),
              });
            }
          }
        } catch (e) {
          logger.error(`Failed to parse actuators state JSON for ${deviceId}:`, payloadStr);
        }
      } else if (category === 'thresholds') {
        try {
          const thresh = JSON.parse(payloadStr);
          await Threshold.findOneAndUpdate(
            { deviceId },
            {
              tempMin: thresh.tempMin,
              tempMax: thresh.tempMax,
              humidityMin: thresh.humidityMin,
              humidityMax: thresh.humidityMax,
              updatedAt: new Date(),
            },
            { upsert: true }
          );
          logger.info(`Updated DB thresholds from MQTT message for device ${deviceId}`);
        } catch (e) {
          logger.error(`Failed to parse threshold JSON for ${deviceId}:`, payloadStr);
        }
      }
    } catch (err: any) {
      logger.error(`Error processing message for ${topic}:`, err.message);
    }
  });
}

startWorker();
