'use strict';
/**
 * Fault catalogue with ground truth. `gtPriority` is the clinical priority an
 * expert panel would be expected to assign (research default – to be
 * validated by clinicians). `silent` faults leave every container "Up" and
 * resource metrics normal – the class the v3 dashboard could not see.
 * `fixes` lists remediation actions that clear the fault.
 */
const FAULTS = [
  { id: 'mysql-deadlock', name: 'MySQL InnoDB lock contention / deadlock', root: 'mysql', gtPriority: 'P2', silent: false,
    fixes: ['kill-blocking-tx', 'restart'], description: 'Lock waits pile up; queries slow and fail; app layer degrades.' },
  { id: 'tomcat-memleak', name: 'Tomcat heap leak → OOM', root: 'tomcat', gtPriority: 'P2', silent: false,
    fixes: ['restart'], description: 'Heap grows linearly, GC thrash, eventual OutOfMemoryError and crash.' },
  { id: 'nginx-misconfig', name: 'Nginx bad upstream config (502)', root: 'nginx', gtPriority: 'P2', silent: false,
    fixes: ['config-rollback'], description: 'A config push breaks upstream routing; staff UIs/API get 502.' },
  { id: 'mosquitto-acl', name: 'Mosquitto ACL corruption (publish denied)', root: 'mosquitto', gtPriority: 'P1', silent: true,
    fixes: ['reload-config'], description: 'Broker is Up but rejects gateway publishes – BLE data silently stops.' },
  { id: 'mosquitto-crashloop', name: 'Mosquitto crash loop', root: 'mosquitto', gtPriority: 'P1', silent: false,
    fixes: ['restart'], description: 'Broker repeatedly crashes and restarts, dropping in-flight data.' },
  { id: 'engine-stall', name: 'RTLS engine consumer stall', root: 'rtls-engine', gtPriority: 'P1', silent: true,
    fixes: ['restart'], description: 'Positioning consumer thread deadlocks; container Up, CPU drops, no positions.' },
  { id: 'clickhouse-oom', name: 'ClickHouse memory limit exceeded', root: 'clickhouse', gtPriority: 'P3', silent: false,
    fixes: ['restart'], description: 'Inserts fail with MEMORY_LIMIT_EXCEEDED; history/analytics lag, real-time OK.' },
  { id: 'disk-pressure', name: 'Host disk pressure (log flood)', root: 'host', gtPriority: 'P2', silent: false,
    fixes: ['disk-cleanup'], description: 'Disk fills; database writes fail with ENOSPC.' },
  { id: 'cpu-saturation', name: 'Host CPU saturation (noisy neighbour)', root: 'host', gtPriority: 'P3', silent: false,
    fixes: [], description: 'Co-located workload starves CPU; latencies rise everywhere.' },
  { id: 'gateway-silent', name: 'NICU BLE gateway radio stall', root: 'gw-nicu', gtPriority: 'P1', silent: true,
    fixes: ['gateway-reboot'], description: 'Gateway heartbeat OK but BLE scanning stopped – NICU tags vanish.' },
  { id: 'rf-interference', name: 'Emergency-dept RF interference', root: 'gw-ed', gtPriority: 'P2', silent: true,
    fixes: [], description: 'New RF source degrades RSSI; positions still flow but are metres off.' },
];
const BY_ID = Object.fromEntries(FAULTS.map((f) => [f.id, f]));
module.exports = { FAULTS, BY_ID };
