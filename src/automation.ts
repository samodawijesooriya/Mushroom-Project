import { MqttClient } from 'mqtt';
import { Threshold, ActuatorEvent } from './db';
import { logger } from './logger';

interface DeviceState {
  latestTemp?: number;
  latestHumidity?: number;
  lastAutoFan?: 'ON' | 'OFF';
  lastAutoTap01?: 'ON' | 'OFF';
  lastAutoTap02?: 'ON' | 'OFF';
}

const deviceStateMap: Map<string, DeviceState> = new Map();
const recentAutoTriggers: Set<string> = new Set();

export function isRecentAutoTrigger(key: string): boolean {
  return recentAutoTriggers.has(key);
}

export function markAutoTrigger(key: string) {
  recentAutoTriggers.add(key);
  setTimeout(() => recentAutoTriggers.delete(key), 5000);
}

export async function evaluateThresholds(
  deviceId: string,
  mqttClient: MqttClient,
  type: 'temp' | 'humidity',
  value: number
) {
  let state = deviceStateMap.get(deviceId);
  if (!state) {
    state = {};
    deviceStateMap.set(deviceId, state);
  }

  if (type === 'temp') state.latestTemp = value;
  if (type === 'humidity') state.latestHumidity = value;

  // Load threshold from DB
  const threshold: any = await Threshold.findOne({ deviceId }).lean();
  if (!threshold) {
    // If no threshold defined, skip automation
    return;
  }

  const { tempMin, tempMax, humidityMin, humidityMax } = threshold;
  const currentTemp = state.latestTemp;
  const currentHumidity = state.latestHumidity;

  // Automation Logic:
  // 1. Fan Control:
  //    - If temp > tempMax or humidity < humidityMin -> Fan ON
  //    - If temp < tempMin -> Fan OFF
  if (currentTemp !== undefined || currentHumidity !== undefined) {
    let desiredFan: 'ON' | 'OFF' | null = null;

    if (
      (currentTemp !== undefined && currentTemp > tempMax) ||
      (currentHumidity !== undefined && currentHumidity < humidityMin)
    ) {
      desiredFan = 'ON';
    } else if (currentTemp !== undefined && currentTemp < tempMin) {
      desiredFan = 'OFF';
    }

    if (desiredFan && state.lastAutoFan !== desiredFan) {
      state.lastAutoFan = desiredFan;
      const topic = `mushroom/${deviceId}/commands/fan`;
      const key = `${deviceId}-fan-${desiredFan}`;
      markAutoTrigger(key);

      logger.info(`[Automation] Threshold breached for ${deviceId}. Turning Fan ${desiredFan}.`);
      mqttClient.publish(topic, desiredFan, { qos: 1 });

      await ActuatorEvent.create({
        deviceId,
        actuator: 'fan',
        state: desiredFan,
        source: 'auto',
        triggeredBy: 'worker-threshold-system',
        timestamp: new Date(),
      });
    }
  }

  // 2. Solenoid Tap Control (Misting):
  //    - If humidity < humidityMin -> Taps ON
  //    - If humidity > humidityMax -> Taps OFF
  if (currentHumidity !== undefined) {
    let desiredTap: 'ON' | 'OFF' | null = null;

    if (currentHumidity < humidityMin) {
      desiredTap = 'ON';
    } else if (currentHumidity > humidityMax) {
      desiredTap = 'OFF';
    }

    if (desiredTap && state.lastAutoTap01 !== desiredTap) {
      state.lastAutoTap01 = desiredTap;
      state.lastAutoTap02 = desiredTap;

      const topicTap01 = `mushroom/${deviceId}/commands/tap01`;
      const topicTap02 = `mushroom/${deviceId}/commands/tap02`;

      markAutoTrigger(`${deviceId}-tap01-${desiredTap}`);
      markAutoTrigger(`${deviceId}-tap02-${desiredTap}`);

      logger.info(`[Automation] Humidity breach for ${deviceId}. Turning Taps ${desiredTap}.`);
      mqttClient.publish(topicTap01, desiredTap, { qos: 1 });
      mqttClient.publish(topicTap02, desiredTap, { qos: 1 });

      await ActuatorEvent.create({
        deviceId,
        actuator: 'tap01',
        state: desiredTap,
        source: 'auto',
        triggeredBy: 'worker-threshold-system',
        timestamp: new Date(),
      });

      await ActuatorEvent.create({
        deviceId,
        actuator: 'tap02',
        state: desiredTap,
        source: 'auto',
        triggeredBy: 'worker-threshold-system',
        timestamp: new Date(),
      });
    }
  }
}
