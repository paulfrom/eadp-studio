import { randomUUID } from 'node:crypto'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { diffWithCap, isValidSummary, ReadTracker } from '@eadp/contracts'
import type { ProposalDiffLine } from '@eadp/contracts/requirements'
import { ProposalError } from './errors.ts'

/** 提案共享外壳：领域字段由各 feature 扩展，编排不变量由 ProposalFlow 统一执行。 */
export interface ProposalEnvelope {
  proposalId: string
  baseVersion: string | null
  baseText: string
  summary: string
  diff: ProposalDiffLine[]
  diffTruncated: boolean
  createdAt: string
  sessionId: string
}

/** 提案候选：领域字段齐全，尚未通过共享准入与登记。 */
export type ProposalCandidate<P extends ProposalEnvelope> = Omit<P, 'proposalId' | 'baseText' | 'diff' | 'diffTruncated' | 'createdAt' | 'sessionId'>

/** 窄存储 seam：编排归 ProposalFlow，版本化持久化归各 feature 的 store 绑定。 */
export interface ProposalStore<P extends ProposalEnvelope, R> {
  /** 以目标维度序列化变更（需求按项目，知识按用户包）。 */
  run(proposal: P, action: () => Promise<R>): Promise<R>
  /** 变更前重读目标的当前版本，供双版本检使用。 */
  version(proposal: P): Promise<string | null>
  /** 提交一份已通过双版本检的提案，返回应用后的读取快照。 */
  commit(proposal: P): Promise<R>
}

const PROPOSAL_LIMIT = 200
const TEXT_MAX_CHARS = 1_000_000
const TEXT_MAX_BYTES = 2 * 1024 * 1024

/** 提案编排：内存寄存、读取观测、准入校验、双版本检应用与 install 去重/执行身份核对。 */
export class ProposalFlow<P extends ProposalEnvelope, R> {
  private readonly proposals = new Map<string, P>()
  private readonly reads = new ReadTracker<string>()
  private readonly installed = new WeakSet<Agent>()
  constructor(private readonly store: ProposalStore<P, R>) {}

  list(): P[] { return [...this.proposals.values()] }
  dispose(): void { this.proposals.clear() }

  /** 提案不存在时抛 NOT_FOUND。 */
  require(proposalId: string): P {
    const proposal = this.proposals.get(proposalId)
    if (!proposal) throw new ProposalError('NOT_FOUND', '提案不存在。')
    return proposal
  }

  discard(proposalId: string): void {
    this.require(proposalId)
    this.proposals.delete(proposalId)
  }

  /** 读取工具登记观测版本；同一会话针对该版本提出提案前必须命中。 */
  track(agent: Agent, key: string, version: string | null): void { this.reads.set(agent, key, version) }

  /**
   * 共享准入：本会话须先观测基线版本（key 为 null 表示无需观测，如知识新增）；
   * 正文与摘要须过约束；目标当前版本须仍等于基线且正文不重复。
   * 通过后生成行级 diff、执行数量上限并登记提案。
   */
  async admit(agent: Agent, key: string | null, candidate: ProposalCandidate<P>, text: string, current: () => Promise<{ version: string | null; text: string }>, signal: AbortSignal): Promise<P> {
    signal.throwIfAborted()
    if (key !== null && this.reads.get(agent, key) !== candidate.baseVersion) throw new ProposalError('NOT_OBSERVED', '必须先读取目标及当前版本，再生成提案。')
    if (text.includes('\0') || text.length > TEXT_MAX_CHARS || Buffer.byteLength(text, 'utf8') > TEXT_MAX_BYTES) throw new ProposalError('TOO_LARGE', '提案正文过大或不是有效文本。')
    if (!isValidSummary(candidate.summary)) throw new ProposalError('INVALID_ARGUMENT', '提案摘要不能为空且不能超过 2000 字符。')
    const observed = await current()
    signal.throwIfAborted()
    if (observed.version !== candidate.baseVersion) throw new ProposalError('STALE_VERSION', '目标已变化，请重新读取并生成提案。')
    if (observed.text === text) throw new ProposalError('INVALID_ARGUMENT', '提案与当前正文相同。')
    if (this.proposals.size >= PROPOSAL_LIMIT) throw new ProposalError('UNAVAILABLE', '待审提案过多，请先审阅。')
    const { diff, truncated: diffTruncated } = diffWithCap(observed.text, text)
    const proposal = {
      ...candidate, proposalId: randomUUID(), baseText: observed.text, diff, diffTruncated,
      createdAt: new Date().toISOString(), sessionId: agent.session.id,
    } as unknown as P
    signal.throwIfAborted()
    this.proposals.set(proposal.proposalId, proposal)
    return proposal
  }

  /** 应用：在序列化变更内做双版本检（界面期望版本与存储当前版本都须等于提案基线），通过后提交并销案。 */
  async apply(proposalId: string, expectedVersion: string | null): Promise<R> {
    const proposal = this.require(proposalId)
    return this.store.run(proposal, async () => {
      if (expectedVersion !== proposal.baseVersion || await this.store.version(proposal) !== proposal.baseVersion)
        throw new ProposalError('STALE_VERSION', '提案基于旧版本或目标已更新，请重新读取并生成。')
      const result = await this.store.commit(proposal)
      this.proposals.delete(proposalId)
      return result
    })
  }

  /** install 去重：同一 Agent 只注册一次工具。 */
  claim(agent: Agent): boolean {
    if (this.installed.has(agent)) return false
    this.installed.add(agent)
    return true
  }

  /** 工具执行身份核对：执行者必须是注册时的同一 Agent；身份只来自受保护的会话，不接受模型参数。 */
  guard(agent: Agent, actual: Agent | undefined, signal: AbortSignal): void {
    signal.throwIfAborted()
    if (actual !== agent) throw new ProposalError('SANDBOX_DENIED', '工具会话身份不匹配。')
  }
}
