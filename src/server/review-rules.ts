import type { ReviewResult } from "../shared/index.js";

/**
 * 评审结果必须逐条使用服务端传入的标准原文与顺序；答案不能改写标准。
 */
export function reviewCriteriaMatch(
  review: ReviewResult,
  criteria: readonly string[],
): boolean {
  return (
    review.criteria.length === criteria.length &&
    review.criteria.every(
      (item, index) => item.criterion === criteria[index],
    )
  );
}
