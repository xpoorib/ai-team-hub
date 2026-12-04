import { createLogger } from './util/log';

const log = createLogger('queue');

export interface RunQueue {
  enqueue(runId: string): Promise<void>;
  start(worker: (runId: string) => Promise<void>, concurrency?: number): void;
  depth(): number;
  close(): Promise<void>;
}

/** In-process queue — the default when REDIS_URL is not configured. */
export class MemoryQueue implements RunQueue {
  private items: string[] = [];
  private worker?: (runId: string) => Promise<void>;
  private running = 0;
  private stopped = false;

  constructor(private concurrency = 2) {}

  async enqueue(runId: string): Promise<void> {
    if (this.stopped) return;
    this.items.push(runId);
    this.drain();
  }

  start(worker: (runId: string) => Promise<void>): void {
    this.worker = worker;
    this.drain();
  }

  private drain(): void {
    if (this.stopped) return;
    while (this.running < this.concurrency && this.items.length && this.worker) {
      const runId = this.items.shift()!;
      this.running++;
      this.worker(runId)
        .catch((e) => log.error(`worker error: ${(e as Error).message}`))
        .finally(() => {
          this.running--;
          this.drain();
        });
    }
  }

  depth(): number {
    return this.items.length + this.running;
  }

  async close(): Promise<void> {
    this.stopped = true;
  }
}

/** BullMQ-backed queue for multi-instance deployments (REDIS_URL set). */
export class RedisQueue implements RunQueue {
  private QueueCtor: any;
  private WorkerCtor: any;
  private queue?: any;
  private worker?: any;
  private name = 'runs';

  constructor(private redisUrl: string) {}

  private async init(): Promise<void> {
    if (this.queue) return;
    const bullmq = await import('bullmq');
    this.QueueCtor = bullmq.Queue;
    this.WorkerCtor = bullmq.Worker;
    this.queue = new this.QueueCtor(this.name, { connection: { url: this.redisUrl } });
  }

  async enqueue(runId: string): Promise<void> {
    await this.init();
    await this.queue.add('run', { runId }, { jobId: runId, removeOnComplete: 200, removeOnFail: 200 });
  }

  start(worker: (runId: string) => Promise<void>): void {
    this.worker = new this.WorkerCtor(
      this.name,
      async (job: { data: { runId: string } }) => worker(job.data.runId),
      { connection: { url: this.redisUrl }, concurrency: 2 }
    );
    this.worker.on('failed', (job: any, err: Error) => log.error(`job ${job?.id} failed: ${err.message}`));
  }

  depth(): number {
    return this.items() ?? 0;
  }

  private items(): number | undefined {
    try {
      return this.queue ? undefined : 0;
    } catch {
      return 0;
    }
  }

  async close(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}

export function createQueue(redisUrl?: string): RunQueue {
  if (redisUrl) {
    try {
      log.info('using Redis (BullMQ) queue');
      return new RedisQueue(redisUrl);
    } catch (e) {
      log.warn(`Redis queue unavailable (${(e as Error).message}), falling back to in-memory queue`);
    }
  }
  log.info('using in-memory queue');
  return new MemoryQueue();
}
