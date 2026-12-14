/**
 * Approval gates for high-impact actions (destructive operations, deploys,
 * publishing). The engine asks here before executing; requests are persisted,
 * broadcast as notifications, and resolve when the owner decides (or time out).
 */
import type { Store, Approval } from '../db/store';
import { createLogger } from '../util/log';

const log = createLogger('approvals');

export type ApprovalDecision = 'approved' | 'rejected' | 'timeout';

export class ApprovalService {
  private waiters = new Map<string, (d: ApprovalDecision) => void>();

  emitNotification?: (n: Awaited<ReturnType<Store['notify']>>) => void;

  constructor(private store: Store, emit?: (n: Awaited<ReturnType<Store['notify']>>) => void) {
    this.emitNotification = emit;
  }

  /** Create a request and block until the user decides (default 10 min cap). */
  async request(input: {
    kind: string;
    title: string;
    detail?: string;
    runId?: string;
    taskId?: string;
    projectId?: string;
    timeoutMs?: number;
  }): Promise<ApprovalDecision> {
    const approval = await this.store.createApproval(input);
    log.info(`approval requested: ${approval.id} — ${approval.title}`);
    const notification = await this.store.notify({
      kind: 'approval',
      title: 'Approval required',
      body: approval.title,
      runId: approval.runId,
      projectId: approval.projectId
    });
    this.emitNotification?.(notification);

    const timeoutMs = input.timeoutMs ?? 10 * 60_000;
    return new Promise<ApprovalDecision>((resolve) => {
      const timer = setTimeout(async () => {
        this.waiters.delete(approval.id);
        await this.store.decideApproval(approval.id, 'rejected').catch(() => {});
        resolve('timeout');
      }, timeoutMs);
      this.waiters.set(approval.id, (d) => {
        clearTimeout(timer);
        resolve(d);
      });
    });
  }

  /** Owner decision — wakes a blocked engine thread if one is waiting. */
  async decide(id: string, decision: 'approved' | 'rejected'): Promise<Approval | undefined> {
    const approval = await this.store.getApproval(id);
    if (!approval) return undefined;
    if (approval.status !== 'pending') return approval;
    await this.store.decideApproval(id, decision);
    this.waiters.get(id)?.(decision);
    this.waiters.delete(id);
    return (await this.store.getApproval(id))!;
  }

  list(filter: { status?: Approval['status']; runId?: string } = {}): Promise<Approval[]> {
    return this.store.listApprovals(filter);
  }
}
