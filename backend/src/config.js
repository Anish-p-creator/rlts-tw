'use strict';
require('dotenv').config();
const path = require('path');

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const bool = (k, d) => { const v = env(k, undefined); return v === undefined ? d : /^(1|true|yes|on)$/i.test(v); };
const num = (k, d) => { const v = Number(env(k, d)); return Number.isFinite(v) ? v : d; };

const config = {
  port: num('PORT', 3000),
  host: env('HOST', '0.0.0.0'),
  mode: env('MODE', 'sim'),                     // sim | live
  tickMs: num('TICK_MS', 1000),
  dataDir: path.resolve(env('DATA_DIR', path.join(__dirname, '../data'))),
  // security
  apiTokens: env('API_TOKENS', ''),             // "token:role,token2:role2" roles: viewer|operator|admin
  authDisabled: bool('AUTH_DISABLED', false),
  corsOrigins: env('CORS_ORIGINS', ''),         // comma list; empty = same-origin only
  metricsPublic: bool('METRICS_PUBLIC', false),
  redactIps: bool('REDACT_IPS', false),
  rateLimitPerMin: num('RATE_LIMIT_PER_MIN', 600),
  // live collectors
  prometheusUrl: env('PROMETHEUS_URL', 'http://localhost:9090'),
  containers: env('CONTAINERS', 'tomcat,nginx,mosquitto,mysql,clickhouse').split(',').map((s) => s.trim()).filter(Boolean),
  dockerBin: env('DOCKER_BIN', 'docker'),
  liveSignalsFile: env('LIVE_SIGNALS_FILE', path.join(__dirname, '../config/live-signals.json')),
  mqtt: {
    url: env('MQTT_URL', ''),
    username: env('MQTT_USERNAME', ''),
    password: env('MQTT_PASSWORD', ''),
    ingressTopic: env('MQTT_INGRESS_TOPIC', 'hospital/ble/+/sighting'),   // + = gateway id
    gatewayTopicIndex: num('MQTT_GATEWAY_TOPIC_INDEX', 2),
    positionsTopic: env('MQTT_POSITIONS_TOPIC', 'hospital/positions/#'),
    gatewayStatsTopic: env('MQTT_GATEWAY_STATS_TOPIC', 'hospital/gw/+/stats'),
    canaryTopic: env('MQTT_CANARY_TOPIC', 'hospital/ble/canary/sighting'),
    tagIdField: env('MQTT_TAG_ID_FIELD', 'tagId'),
  },
  referenceBeacons: env('REFERENCE_BEACONS', ''),  // "TAGID@gw-icu@x,y;TAGID2@gw-ed@x,y"
  canaryDbProbeUrl: env('CANARY_DB_PROBE_URL', ''),// e.g. http://tomcat:8080/api/v2/tags/{id}/last
  canarySecret: env('CANARY_SECRET', ''),
  canaryIntervalSec: num('CANARY_INTERVAL_SEC', 5),
  // remediation
  remediationMode: env('REMEDIATION_MODE', 'dryrun'),   // off | dryrun | approve | auto
  // sim
  simSeed: num('SIM_SEED', 42),
};

module.exports = { config };
