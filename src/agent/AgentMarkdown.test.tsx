// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AgentMarkdown from "./AgentMarkdown";

const SAMPLE_RAG_RESPONSE = `# NOx(질소산화물) 초과 부과금 기준

질소산화물이 배출허용기준을 초과할 때 내야 하는 부과금은 **초과부과금**으로, 다음과 같이 계산됩니다. [2]

## 계산 방식

**초과부과금 = 초과배출량(kg) × 오염물질 단가 × 초과율별 부과계수 × 지역별 부과계수**

질소산화물의 경우: [2]
- **오염물질 1킬로그램당 부과금액**: 기준액 적용
- **초과율별 부과계수**: 배출허용기준을 초과한 정도에 따라 다음과 같이 적용됩니다. [2]

| 초과율 | 부과계수 |
|--------|---------|
| 20% 미만 | 1.2 |
| 400% 이상 | 5.4 |

근거:
[1] 대기환경보전법 시행령 별표 15 과태료의 부과기준 (2026-11-12 시행, 현행) · 쪽 1~5
[2] 대기환경보전법 시행령 별표 4 초과부과금 산정기준 (2026-11-12 시행, 현행) · 쪽 1~2

번호\t근거\t쪽\t내용
1\t대기환경보전법 시행령 별표 15 과태료의 부과기준\t1~5\t<!-- 쪽 1 --> ■ 대기환경보전법 시행령 [별표 15] <개정 2026. 11. 10.>
2\t대기환경보전법 시행령 별표 4 초과부과금 산정기준\t1~2\t<!-- 쪽 1 --> ■ 대기환경보전법 시행령 [별표 4] <개정 2018. 12. 31.>
`;

describe("AgentMarkdown", () => {
  it("renders headings, GFM pipe tables, TSV citation tables, and citation badges cleanly without HTML comments", () => {
    const { container } = render(<AgentMarkdown content={SAMPLE_RAG_RESPONSE} />);

    expect(screen.getByRole("heading", { level: 1, name: "NOx(질소산화물) 초과 부과금 기준" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "계산 방식" })).toBeTruthy();

    const tables = container.querySelectorAll("table");
    expect(tables.length).toBe(2);
    expect(container.textContent).toContain("400% 이상");
    expect(container.textContent).toContain("5.4");
    expect(container.textContent).toContain("<개정 2026. 11. 10.>");
    expect(container.textContent).not.toContain("<!-- 쪽 1 -->");

    const citeBadges = container.querySelectorAll("sup");
    expect(citeBadges.length).toBeGreaterThanOrEqual(5);
  });
});
