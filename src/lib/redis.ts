import IORedis from "ioredis";

// Extend the global Node namespace object execution layout context safely
interface GlobalWithRedis {
  _globalRedisInstance?: IORedis;
}

const globalRef = global as unknown as GlobalWithRedis;

/**
 * Shared Redis Connection Utility Singleton Factory.
 * Survives fast-reload execution loops without exhausting Redis TCP socket pools.
 */
export const redis =
  globalRef._globalRedisInstance ||
  new IORedis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
    // Required configuration setup parameters block for BullMQ core drivers
    maxRetriesPerRequest: null, 
    
    // Hard boundary safeguard to defend Next.js build compilation sweeps 
    // against attempting physical background server connections.
    lazyConnect: true,          
    
    // Connection stability parameters
    retryStrategy(times) {
      const delay = Math.min(times * 100, 3000);
      return delay;
    },
    reconnectOnError(err) {
      const targetError = "READONLY";
      if (err.message.includes(targetError)) {
        return true; // Force pool reconnect if encountering slave nodes
      }
      return false;
    }
  });

// Bind client reference globally to block parallel context generation sweeps in local development execution pools
if (process.env.NODE_ENV !== "production") {
  globalRef._globalRedisInstance = redis;
}
