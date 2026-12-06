import { describe, expect, it } from "vitest";
import {
  isSafeHref,
  preprocessRagMarkdown,
  splitInlineCitations,
} from "./ragMarkdown";

describe("preprocessRagMarkdown", () => {
  it("strips HTML comments while preserving Korean legal revision tags and GFM tables", () => {
    const input = [
      "# NOx(질소산화물) 초과 부과금 기준",
      "",
      "| 초과율 | 부과계수 |",
      "|--------|---------|",
      "| 20% 미만 | 1.2 |",
      "",
      "<!-- 쪽 1 --> ■ 대기환경보전법 시행령 [별표 15] <개정 2026. 11. 10.>",
    ].join("\n");

    const result = preprocessRagMarkdown(input);
    expect(result).not.toContain("<!-- 쪽 1 -->");
    expect(result).toContain("<개정 2026. 11. 10.>");
    expect(result).toContain("| 20% 미만 | 1.2 |");
  });

  it("converts tab-separated RAG citation tables into GFM pipe tables", () => {
    const input = [
      "법령 검색: NOx 초과 과태료 부과 기준",
      "번호\t근거\t쪽\t내용",
      "1\t대기환경보전법 시행령 별표 15\t1~5\t<!-- 쪽 1 --> ■ 과태료의 부과기준",
      "2\t대기환경보전법 시행령 별표 4\t1~2\t<!-- 쪽 1 --> ■ 초과부과금 산정기준",
    ].join("\n");

    const result = preprocessRagMarkdown(input);
    expect(result).toContain("| 번호 | 근거 | 쪽 | 내용 |");
    expect(result).toContain("| --- | --- | --- | --- |");
    expect(result).toContain("| 1 | 대기환경보전법 시행령 별표 15 | 1~5 | ■ 과태료의 부과기준 |");
    expect(result).not.toContain("<!-- 쪽 1 -->");
  });

  it("preserves fenced code blocks without modifying tabs or comments inside", () => {
    const input = "```html\n<!-- keep -->\na\tb\tc\n1\t2\t3\n```";
    expect(preprocessRagMarkdown(input)).toBe(input);
  });
});

describe("splitInlineCitations", () => {
  it("extracts [1] and [2] citation numbers cleanly", () => {
    const segs = splitInlineCitations("다음과 같이 계산됩니다. [2] 참고 [15]");
    expect(segs).toEqual([
      { type: "text", value: "다음과 같이 계산됩니다. " },
      { type: "cite", value: "2" },
      { type: "text", value: " 참고 " },
      { type: "cite", value: "15" },
    ]);
  });
});

describe("isSafeHref", () => {
  it("allows http/https/mailto/relative links and blocks javascript:", () => {
    expect(isSafeHref("https://law.go.kr")).toBe(true);
    expect(isSafeHref("mailto:test@example.com")).toBe(true);
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHref("data:text/html,foo")).toBe(false);
  });
});
