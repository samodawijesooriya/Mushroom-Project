# MushroomIoT Standalone Persistent Worker

This package contains the always-on background worker responsible for:
1. **MQTT Telemetry Logging**: Subscribes to sensor readings (`mushroom/+/sensors/#`), online/offline status (`mushroom/+/status`), and actuator states (`mushroom/+/actuators/state`), persisting all events into MongoDB Atlas.
2. **Autonomous Threshold Control**: Continually evaluates real-time temperature and humidity readings against per-device safety thresholds. Automatically publishes control commands to fresh air fans (`commands/fan`) and misting water solenoid taps (`commands/tap01`, `commands/tap02`) — **even when no web browser dashboard is open**.

---

## Environment Variables

Copy `.env.example` to `.env`:

```bash
MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/mushroom_db
MQTT_BROKER_URL=mqtts://broker.example.com:8883
MQTT_USERNAME=worker_service
MQTT_PASSWORD=secret
DEBUG=false
```

---

## Running Locally

```bash
npm install
npm run dev
```

To build and run in production mode:
```bash
npm run build
npm start
```

---

## Deployment Options

### 1. Railway.app (Recommended)
1. Create a new service on Railway connected to your git repository.
2. Set the **Root Directory** to `worker/`.
3. Add the environment variables (`MONGODB_URI`, `MQTT_BROKER_URL`, etc.).
4. Railway will automatically execute `npm run build` and `npm start`.

### 2. Fly.io
1. In the `worker/` directory, run `fly launch`.
2. Set secrets using `fly secrets set MONGODB_URI="..." MQTT_BROKER_URL="..."`.
3. Deploy with `fly deploy`.

### 3. Linux VPS (PM2)
```bash
cd worker
npm install
npm run build
pm2 start dist/index.js --name "mushroom-worker"
```
