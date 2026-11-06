/** 提案编排失败的稳定机器可读码，跨需求与知识两个 feature 保持一致。 */
export type ProposalErrorCode =
  | 'NOT_FOUND'
  | 'STALE_VERSION'
  | 'NOT_OBSERVED'
  | 'SANDBOX_DENIED'
  | 'TOO_LARGE'
  | 'INVALID_ARGUMENT'
  | 'UNAVAILABLE'

/** 提案领域失败：携带稳定 code，由各 feature 的远程层映射到对外错误码。 */
export class ProposalError extends Error {
  constructor(readonly code: ProposalErrorCode, message: string) {
    super(message)
  }
}
