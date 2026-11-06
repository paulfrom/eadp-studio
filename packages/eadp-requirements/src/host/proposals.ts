import { realpath } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ProposalError, ProposalFlow } from '@eadp/proposals'
import type { RequirementDocument } from '@eadp/contracts/files'
import type { RequirementProposal } from '@eadp/contracts/requirements'
import { RequirementFiles } from './files.ts'

const nullableVersion = { oneOf: [{ type: 'string' }, { type: 'null' }] } as const

/** 需求提案编排：工作区绑定、CONTEXT.md 特例与逐文件版本留在本 feature，共享节奏在 ProposalFlow。 */
export class RequirementProposals {
  private readonly flow = new ProposalFlow<RequirementProposal, RequirementDocument>({
    run: (proposal, action) => this.files.mutate(proposal.projectId, action),
    version: proposal => this.files.statVersion(proposal.projectId, proposal.relativePath),
    commit: proposal => this.files.write(proposal.projectId, proposal.relativePath, proposal.text, proposal.baseVersion, proposal.relativePath === 'CONTEXT.md'),
  })
  constructor(private readonly ctx: Context, private readonly files: RequirementFiles) {}

  list(projectId: string): RequirementProposal[] { return this.flow.list().filter(value => value.projectId === projectId) }
  discard(projectId: string, proposalId: string): void {
    this.owned(projectId, proposalId)
    this.flow.discard(proposalId)
  }
  async apply(projectId: string, proposalId: string, expectedVersion: string | null): Promise<RequirementDocument> {
    this.owned(projectId, proposalId)
    return this.flow.apply(proposalId, expectedVersion)
  }

  /** 提案必须属于当前项目，跨项目访问一律按不存在处理。 */
  private owned(projectId: string, proposalId: string): RequirementProposal {
    const proposal = this.flow.require(proposalId)
    if (proposal.projectId !== projectId) throw new ProposalError('NOT_FOUND', '提案不存在或不属于当前项目。')
    return proposal
  }

  /** Execution scope comes from the identity-protected Agent, never model arguments. */
  private async project(agent: Agent | undefined): Promise<string> {
    if (!agent || !['eadp-requirements', 'eadp-prototype'].includes(agent.session.header.agentPreset ?? '')) throw new ProposalError('SANDBOX_DENIED', '当前会话不能提出需求修改。')
    const cwd = agent.session.header.cwd
    const workspace = cwd ? await this.ctx.workspaceRegistry.resolveByPath(cwd) : undefined
    if (!workspace || await realpath(cwd!) !== workspace.path) throw new ProposalError('SANDBOX_DENIED', '会话没有绑定有效项目。')
    await this.files.root(workspace.id)
    return workspace.id
  }

  private async read(agent: Agent, relativePath: string, signal: AbortSignal, offset: number | undefined, length: number | undefined) {
    const start = offset ?? 0, size = length ?? 12000
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) || size < 1 || size > 24000) throw new ProposalError('INVALID_ARGUMENT', 'offset 必须为非负整数，length 必须为 1–24000 的整数。')
    const projectId = await this.project(agent)
    const context = relativePath === 'CONTEXT.md'
    const document = context && await this.files.statVersion(projectId, relativePath) === null
      ? { relativePath, text: '', version: null }
      : await this.files.read(projectId, relativePath, context)
    signal.throwIfAborted()
    this.flow.track(agent, projectId + '/' + relativePath, document.version)
    const characters = Array.from(document.text)
    const end = Math.min(start + size, characters.length)
    return { ...document, text: characters.slice(start, end).join(''), offset: start, truncated: end < characters.length, nextOffset: end < characters.length ? end : null }
  }

  private async propose(agent: Agent, relativePath: string, baseVersion: string | null, text: string, summary: string, signal: AbortSignal) {
    const projectId = await this.project(agent)
    const context = relativePath === 'CONTEXT.md'
    const proposal = await this.flow.admit(agent, projectId + '/' + relativePath, {
      projectId, relativePath, baseVersion, text, summary,
      target: context ? 'context' : 'requirement',
    }, text, async () => {
      // CONTEXT.md 特例：文件缺失时按空正文与 null 版本参与观测和提案。
      if (context && await this.files.statVersion(projectId, relativePath) === null) return { version: null, text: '' }
      const document = await this.files.read(projectId, relativePath, context)
      return { version: document.version, text: document.text }
    }, signal)
    return { proposalId: proposal.proposalId, relativePath, summary }
  }

  install(agent: Agent): void {
    if (!this.flow.claim(agent)) return
    if (!['eadp-requirements', 'eadp-prototype'].includes(agent.session.header.agentPreset ?? '')) return
    const scope = agent.ctx
    this.ctx.effect(() => scope.tools.register(defineTool({
      name: 'eadp_requirements_list', description: '列出当前本地项目需求 Markdown 文件，CONTEXT.md 是独立项目背景。', parameters: {},
      output: { schema: { type: 'object', properties: { entries: { type: 'array', required: true, items: { type: 'object', properties: { relativePath: { type: 'string', required: true }, name: { type: 'string', required: true }, type: { type: 'string', required: true } }, additionalProperties: false } } }, additionalProperties: false }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (_args, exec) => { this.flow.guard(agent, exec.agent, exec.signal); const projectId = await this.project(exec.agent); const entries = await this.files.list(projectId); if (await this.files.statVersion(projectId, 'CONTEXT.md') !== null) entries.push({ relativePath: 'CONTEXT.md', name: 'CONTEXT.md', type: 'file' }); exec.signal.throwIfAborted(); return { entries: entries.map(({ relativePath, name, type }) => ({ relativePath, name, type })) } },
    })))
    this.ctx.effect(() => scope.tools.register(defineTool({
      name: 'eadp_requirement_read', description: '读取需求或 CONTEXT.md 正文与完整文件的不透明版本；修改前必须读取。offset 从 0 开始，单位是 Unicode 字符；length 默认 12000，上限 24000，按 nextOffset 续读。不存在的 CONTEXT.md 返回空正文及 null 版本。',
      parameters: { relativePath: { type: 'string', required: true }, offset: { type: 'integer', description: '从 0 开始的 Unicode 字符位置。' }, length: { type: 'integer', description: '读取 Unicode 字符数量，默认 12000，上限 24000。' } },
      output: { schema: { type: 'object', properties: { relativePath: { type: 'string', required: true }, text: { type: 'string', required: true }, version: { ...nullableVersion, required: true }, offset: { type: 'integer', required: true }, truncated: { type: 'boolean', required: true }, nextOffset: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true } }, additionalProperties: false }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (args, exec) => { this.flow.guard(agent, exec.agent, exec.signal); return this.read(agent, args.relativePath, exec.signal, args.offset, args.length) },
    })))
    this.ctx.effect(() => scope.tools.register(defineTool({
      name: 'eadp_requirement_propose', description: '提出单文件整篇需求/项目背景修改；只生成待用户审阅的内存提案，不写文件。baseVersion必须来自本会话先前读取。',
      parameters: { relativePath: { type: 'string', required: true }, baseVersion: { ...nullableVersion, required: true }, text: { type: 'string', required: true }, summary: { type: 'string', required: true } },
      output: { schema: { type: 'object', properties: { proposalId: { type: 'string', required: true }, relativePath: { type: 'string', required: true }, summary: { type: 'string', required: true } }, additionalProperties: false }, render: (_args, value) => [{ type: 'text', text: `提案已生成，等待用户审阅：${value.summary}（${value.proposalId}）` }] },
      execute: async (args, exec) => { this.flow.guard(agent, exec.agent, exec.signal); return this.propose(agent, args.relativePath, args.baseVersion, args.text, args.summary, exec.signal) },
    })))
  }
  dispose(): void { this.flow.dispose() }
}
