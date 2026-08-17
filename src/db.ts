import mongoose, { Schema } from 'mongoose';
import { logger } from './logger';

export async function connectWorkerDB(mongoUri: string) {
  try {
    await mongoose.connect(mongoUri);
    logger.info('Connected to MongoDB cluster successfully.');
  } catch (error) {
    logger.error('Failed to connect to MongoDB:', error);
    process.exit(1);
  }
}

// Schemas for worker ingestion & threshold query
const SensorReadingSchema = new Schema({
  deviceId: { type: String, required: true, index: true },
  temp: { type: Number, required: true },
  humidity: { type: Number, required: true },
  recordedAt: { type: Date, default: Date.now, index: true },
});
SensorReadingSchema.index({ deviceId: 1, recordedAt: -1 });

const DeviceStatusLogSchema = new Schema({
  deviceId: { type: String, required: true, index: true },
  status: { type: String, enum: ['online', 'offline'], required: true },
  timestamp: { type: Date, default: Date.now },
});

const ThresholdSchema = new Schema({
  deviceId: { type: String, required: true, unique: true, index: true },
  tempMin: { type: Number, required: true },
  tempMax: { type: Number, required: true },
  humidityMin: { type: Number, required: true },
  humidityMax: { type: Number, required: true },
  updatedAt: { type: Date, default: Date.now },
  updatedBy: { type: Schema.Types.ObjectId },
});

const ActuatorEventSchema = new Schema({
  deviceId: { type: String, required: true, index: true },
  actuator: { type: String, enum: ['fan', 'tap01', 'tap02', 'aux'], required: true },
  state: { type: String, enum: ['ON', 'OFF'], required: true },
  source: { type: String, enum: ['manual', 'auto'], default: 'manual' },
  triggeredBy: { type: String, default: 'system' },
  timestamp: { type: Date, default: Date.now },
});

export const SensorReading =
  mongoose.models.SensorReading || mongoose.model('SensorReading', SensorReadingSchema, 'sensor_readings');

export const DeviceStatusLog =
  mongoose.models.DeviceStatusLog || mongoose.model('DeviceStatusLog', DeviceStatusLogSchema, 'device_status_log');

export const Threshold =
  mongoose.models.Threshold || mongoose.model('Threshold', ThresholdSchema, 'thresholds');

export const ActuatorEvent =
  mongoose.models.ActuatorEvent || mongoose.model('ActuatorEvent', ActuatorEventSchema, 'actuator_events');
