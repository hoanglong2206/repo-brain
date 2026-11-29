import type { LearnedRule } from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IGraphRepository } from '../ports/graph-repository.js';

export interface ProposeLearnedRuleInput {
  prContext: string;
  reviewComment: string;
  suggestedScope: string;
}

export class ProposeLearnedRuleUseCase {
  constructor(private readonly graphRepository: IGraphRepository) {}

  async execute(input: ProposeLearnedRuleInput): Promise<Result<LearnedRule>> {
    const prContext = input.prContext.trim();
    const reviewComment = input.reviewComment.trim();
    const suggestedScope = input.suggestedScope.trim() || '**/*';

    if (!prContext || !reviewComment) {
      return err(
        domainError('INVALID_INPUT', 'prContext and reviewComment are required to propose a rule.'),
      );
    }

    try {
      const normalizedTitle = buildRuleTitle(reviewComment);
      const id = createDeterministicRuleId(prContext, reviewComment, suggestedScope);
      const rule: LearnedRule = {
        id,
        title: normalizedTitle,
        ruleText: reviewComment,
        scopeGlob: suggestedScope,
        status: 'pending',
        sourcePr: prContext,
        createdAt: new Date().toISOString(),
      };

      const saved = await this.graphRepository.insertLearnedRule(rule);
      return ok(saved);
    } catch (cause) {
      return err(
        domainError(
          'REPOSITORY_ERROR',
          cause instanceof Error ? cause.message : 'Failed to persist proposed learned rule.',
          cause,
        ),
      );
    }
  }
}

function buildRuleTitle(comment: string): string {
  const firstSentence = comment.split(/[.!?\n]/)[0]?.trim() ?? comment;
  if (firstSentence.length <= 72) return firstSentence;
  return `${firstSentence.slice(0, 69)}...`;
}

function createDeterministicRuleId(prContext: string, comment: string, scope: string): string {
  const raw = `${prContext}|${scope}|${comment}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `rule_${(hash >>> 0).toString(16)}`;
}
